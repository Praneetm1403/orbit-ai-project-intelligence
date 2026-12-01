import type { z } from 'zod';
import type { AiRequestKind } from '@prisma/client';
import type { AiStatus } from '@orbit/shared';
import type { AiConfig } from '../../config/env';
import type { WorkspaceContext } from '../../lib/context';
import type { Db } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { createGeminiProvider } from './gemini.provider';
import { createMockProvider } from './mock.provider';
import type { LlmProvider } from './provider';
import { generateWithRetries, type ParseResult } from './retry';

/** The provider the config asks for; null when AI is off. Only this module knows about SDKs. */
export function providerFromConfig(ai: AiConfig): LlmProvider | null {
  if (ai.provider === 'gemini') return createGeminiProvider(ai.gemini);
  if (ai.provider === 'mock') return createMockProvider();
  return null;
}

/**
 * Builds a parser: JSON.parse, then the Zod schema (shape), then `semantic` (meaning).
 * Each problem becomes a short sentence, sent back to the model on a retry.
 */
export function jsonParser<T>(
  schema: z.ZodType<T>,
  semantic: (value: T) => string[] = () => [],
): (text: string) => ParseResult<T> {
  return (text) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, issues: ['The reply was not valid JSON.'] };
    }
    const result = schema.safeParse(json);
    if (!result.success) {
      return {
        ok: false,
        issues: result.error.issues
          .slice(0, 10)
          .map((i) => `${i.path.join('.') || 'reply'}: ${i.message}`),
      };
    }
    const problems = semantic(result.data);
    return problems.length > 0
      ? { ok: false, issues: problems.slice(0, 10) }
      : { ok: true, value: result.data };
  };
}

const unavailable = (message: string) => new AppError(503, 'AI_UNAVAILABLE', message);

/**
 * Every AI call goes through `run` (docs/architecture.md §8):
 *   off? → rate limit → call with timeout → validate → retry invalid output (max 2) → log.
 * The log row (`ai_requests`) records how the call went but never the prompt or the reply.
 */
export function createAiService(
  db: Db,
  config: AiConfig,
  provider: LlmProvider | null = providerFromConfig(config),
) {
  return {
    status(): AiStatus {
      return {
        enabled: provider !== null,
        provider: config.provider,
        isDemo: provider?.name === 'mock',
      };
    },

    async run<T>(
      ctx: WorkspaceContext,
      req: {
        kind: AiRequestKind;
        system: string;
        user: string;
        schemaName: string;
        jsonSchema: Record<string, unknown>;
        parse: (text: string) => ParseResult<T>;
      },
    ): Promise<{ value: T; aiRequestId: string; provider: string }> {
      if (!provider) throw unavailable('AI features are turned off on this server.');

      // Counted from the log, so the limit is shared by every server instance. Two requests
      // racing at the limit can both pass; for a cost guard that's acceptable.
      const recent = await db.aiRequest.count({
        where: {
          organizationId: ctx.organizationId,
          createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        },
      });
      if (recent >= config.ratePerHour) {
        throw new AppError(
          429,
          'RATE_LIMITED',
          `This workspace has used its ${config.ratePerHour} AI requests for this hour. Try again later.`,
        );
      }

      const started = Date.now();
      const outcome = await generateWithRetries({
        parse: req.parse,
        call: (feedback) =>
          provider.generateJson({
            system: req.system,
            user: feedback ? withFeedback(req.user, feedback) : req.user,
            schemaName: req.schemaName,
            jsonSchema: req.jsonSchema,
            timeoutMs: config.timeoutMs,
          }),
      });

      const log = await db.aiRequest.create({
        data: {
          organizationId: ctx.organizationId,
          userId: ctx.userId,
          kind: req.kind,
          provider: provider.name,
          model: provider.model,
          status: outcome.status,
          attempts: outcome.attempts,
          latencyMs: Date.now() - started,
          inputTokens: outcome.inputTokens || null,
          outputTokens: outcome.outputTokens || null,
          errorCode: 'errorCode' in outcome ? outcome.errorCode : null,
        },
        select: { id: true },
      });

      switch (outcome.status) {
        case 'SUCCEEDED':
          return { value: outcome.value, aiRequestId: log.id, provider: provider.name };
        case 'INVALID_OUTPUT':
          throw new AppError(
            502,
            'AI_INVALID_OUTPUT',
            `The AI's answer didn't pass Orbit's checks after ${outcome.attempts} tries. Nothing was saved. Try again, or rephrase the brief.`,
          );
        case 'TIMEOUT':
          throw unavailable('The AI took too long to answer. Nothing was saved. Try again.');
        default:
          throw unavailable(
            outcome.errorCode === 'RATE_LIMITED'
              ? 'The AI provider’s quota is used up for now. Try again later.'
              : 'The AI provider is unavailable right now. Nothing was saved. Try again.',
          );
      }
    },
  };
}

function withFeedback(prompt: string, issues: string[]): string {
  return `${prompt}

Your previous reply was rejected for these reasons:
${issues.map((i) => `- ${i}`).join('\n')}
Reply again with the complete, corrected JSON.`;
}

export type AiService = ReturnType<typeof createAiService>;
