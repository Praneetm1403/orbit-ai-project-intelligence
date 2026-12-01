import type { Plan } from '@orbit/shared';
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
      return Promise.resolve({ text: '{}' });
    },
  };
}

function briefFrom(prompt: string): string {
  const match = /<brief>\s*([\s\S]*?)\s*<\/brief>/.exec(prompt);
  return match?.[1] ?? prompt;
}

/** "Build a mobile app for ordering coffee ahead. It should…" → "Build a mobile app for ordering coffee ahead" */
function nameFrom(brief: string): string {
  const firstSentence = brief.split(/[.!?\n]/)[0]?.trim() ?? '';
  const words = firstSentence.split(/\s+/).filter(Boolean).slice(0, 8).join(' ');
  const name = words.length > 0 ? words : 'New project';
  return (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 120);
}

/**
 * A deterministic, general-purpose plan. It is honest about being a template: the first
 * assumption says so, and the UI marks the provider as a demo.
 */
export function demoPlan(brief: string): Plan {
  return {
    projectName: nameFrom(brief),
    description: brief.length > 300 ? `${brief.slice(0, 297)}...` : brief,
    tasks: [
      t('t1', 'Kickoff and scope', 2, 'HIGH', 'Agree goals, scope and what "done" means.'),
      t(
        't2',
        'Requirements and success criteria',
        3,
        'HIGH',
        'List must-haves and how success is measured.',
      ),
      t('t3', 'Design', 4, 'MEDIUM', 'Flows, screens or architecture, reviewed before building.'),
      t('t4', 'Build the core features', 8, 'HIGH', 'The must-have functionality.'),
      t('t5', 'Integrations', 5, 'MEDIUM', 'Connect the outside services the project depends on.'),
      t('t6', 'Content and documentation', 3, 'LOW', 'Copy, help text and handover notes.'),
      t('t7', 'Testing and fixes', 4, 'HIGH', 'End-to-end checks and the fixes they lead to.'),
      {
        key: 't8',
        title: 'Launch',
        description: 'Ready for users.',
        estimatedDays: 0,
        isMilestone: true,
        priority: 'HIGH',
      },
    ],
    dependencies: [
      { before: 't1', after: 't2' },
      { before: 't2', after: 't3' },
      { before: 't2', after: 't6' },
      { before: 't3', after: 't4' },
      { before: 't3', after: 't5' },
      { before: 't4', after: 't7' },
      { before: 't5', after: 't7' },
      { before: 't6', after: 't8' },
      { before: 't7', after: 't8' },
    ],
    assumptions: [
      'Made by Orbit’s demo planner: a general template, not tailored to your brief. Connect a real AI provider for a tailored plan.',
      'Estimates are calendar days of focused work per task.',
    ],
  };
}

function t(
  key: string,
  title: string,
  estimatedDays: number,
  priority: Plan['tasks'][number]['priority'],
  description: string,
): Plan['tasks'][number] {
  return { key, title, description, estimatedDays, isMilestone: false, priority };
}
