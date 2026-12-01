import { ProviderError, type GenerateJsonResult } from './provider';

/** What a parser says about one reply: the typed value, or the problems to fix. */
export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: string[] };

export type AttemptOutcome<T> =
  | { status: 'SUCCEEDED'; value: T; attempts: number; inputTokens: number; outputTokens: number }
  | {
      status: 'INVALID_OUTPUT';
      issues: string[];
      attempts: number;
      inputTokens: number;
      outputTokens: number;
    }
  | {
      status: 'TIMEOUT' | 'FAILED';
      errorCode: string;
      attempts: number;
      inputTokens: number;
      outputTokens: number;
    };

/**
 * YOUR M6 ASSIGNMENT (make it `async` when you write it). Asks the model, checks the answer, and asks again (telling it what was
 * wrong) if the answer is invalid. Every AI call in Orbit goes through this loop.
 *
 * - `opts.call(feedback)` makes one request. Pass `null` on the first attempt; on a retry,
 *   pass the `issues` from the previous reply, so the model can correct itself.
 * - `opts.parse(text)` does JSON.parse + schema + semantic checks. It never throws; it returns
 *   `{ ok: true, value }` or `{ ok: false, issues }`.
 * - `opts.maxAttempts` defaults to 3: one try plus at most 2 retries (docs/architecture.md §8).
 *
 * Steps:
 *   1. `maxAttempts = opts.maxAttempts ?? 3`. Keep running totals `inputTokens` and
 *      `outputTokens` (start at 0), and `feedback: string[] | null = null`.
 *   2. Loop `attempt` from 1 to `maxAttempts`:
 *        a. `reply = await opts.call(feedback)` inside try/catch. If it throws, STOP (don't
 *           retry). Return `{ status, errorCode, attempts: attempt, inputTokens, outputTokens }`
 *           where `errorCode` is `err.code` if `err instanceof ProviderError`, else 'UNKNOWN',
 *           and `status` is 'TIMEOUT' if that code is 'TIMEOUT', else 'FAILED'.
 *        b. Add `reply.usage?.inputTokens ?? 0` and `reply.usage?.outputTokens ?? 0` to the
 *           totals. (Every attempt costs, even a failed one.)
 *        c. `parsed = opts.parse(reply.text)`. If `parsed.ok`, return
 *           `{ status: 'SUCCEEDED', value: parsed.value, attempts: attempt, inputTokens, outputTokens }`.
 *        d. Otherwise set `feedback = parsed.issues` and go round again.
 *   3. After the loop (every attempt was invalid), return
 *      `{ status: 'INVALID_OUTPUT', issues: feedback ?? [], attempts: maxAttempts, inputTokens, outputTokens }`.
 *
 * Why only invalid output is retried: retrying a timeout makes the user wait another 30 s
 * for probably the same result, and retrying a quota error burns quota.
 *
 * Tests: `npx vitest run src/modules/ai` in apps/api (the `generateWithRetries` block).
 */
export async function generateWithRetries<T>(opts: {
  call: (feedback: string[] | null) => Promise<GenerateJsonResult>;
  parse: (text: string) => ParseResult<T>;
  maxAttempts?: number;
}): Promise<AttemptOutcome<T>> {

  // Step 1: Initialize variables
  const maxAttempts = opts.maxAttempts ?? 3;

  let inputTokens = 0;
  let outputTokens = 0;

  let feedback: string[] | null = null;

  // Step 2: Attempt generation and validation
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {

    let reply: GenerateJsonResult;

    // Step 3: Make the AI call
    try {
      reply = await opts.call(feedback);

    } catch (err) {

      // Identify the error
      const errorCode =
        err instanceof ProviderError ? err.code : 'UNKNOWN';

      const status =
        errorCode === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED';

      return {
        status,
        errorCode,
        attempts: attempt,
        inputTokens,
        outputTokens,
      };
    }

    // Step 4: Track token usage
    inputTokens += reply.usage?.inputTokens ?? 0;
    outputTokens += reply.usage?.outputTokens ?? 0;

    // Step 5: Parse and validate the response
    const parsed = opts.parse(reply.text);

    // Step 6: Return if valid
    if (parsed.ok) {
      return {
        status: 'SUCCEEDED',
        value: parsed.value,
        attempts: attempt,
        inputTokens,
        outputTokens,
      };
    }

    // Step 7: Save validation issues for the next attempt
    feedback = parsed.issues;
  }

  // Step 8: All attempts produced invalid output
  return {
    status: 'INVALID_OUTPUT',
    issues: feedback ?? [],
    attempts: maxAttempts,
    inputTokens,
    outputTokens,
  };
}
