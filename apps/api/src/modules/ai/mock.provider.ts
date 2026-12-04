import { demoExplanation, demoProposal } from '../insights/demo-advisor';
import { evidenceFromPrompt } from '../insights/evidence';
import { demoPlan } from './demo-planner';
import type { GenerateJsonRequest, GenerateJsonResult, LlmProvider } from './provider';

/** A scripted reply for tests: text to return, or an error to throw. */
export type MockStep = string | Error;

/**
 * A provider with no network and no key. Used by every automated test (PRD: "Automated
 * tests use the mock provider only") and as a demo when no real provider is configured.
 *
 * Tests can script replies, e.g. `["not json", validPlanJson]` to exercise a retry; once the
 * script runs out it answers with the built-in template. `calls` records each request so a
 * test can check what was sent.
 */
export function createMockProvider(script: MockStep[] = []): LlmProvider & {
  calls: GenerateJsonRequest[];
} {
  const queue = [...script];
  const calls: GenerateJsonRequest[] = [];
  return {
    name: 'mock',
    model: 'orbit-demo-planner',
    calls,
    generateJson(req): Promise<GenerateJsonResult> {
      calls.push(req);
      const step = queue.shift();
      if (step instanceof Error) return Promise.reject(step);
      if (step !== undefined) return Promise.resolve({ text: step });
      if (req.schemaName === 'plan') {
        return Promise.resolve({ text: JSON.stringify(demoPlan(briefFrom(req.user))) });
      }
      // Explanations and proposals: Orbit's built-in advisor, from the same evidence a model gets.
      const evidence = evidenceFromPrompt(req.user);
      if (evidence && req.schemaName === 'explanation') {
        return Promise.resolve({ text: JSON.stringify(demoExplanation(evidence)) });
      }
      if (evidence && req.schemaName === 'proposal') {
        return Promise.resolve({ text: JSON.stringify(demoProposal(evidence) ?? {}) });
      }
      return Promise.resolve({ text: '{}' });
    },
  };
}

function briefFrom(prompt: string): string {
  const match = /<brief>\s*([\s\S]*?)\s*<\/brief>/.exec(prompt);
  return match?.[1] ?? prompt;
}

export { demoPlan };
