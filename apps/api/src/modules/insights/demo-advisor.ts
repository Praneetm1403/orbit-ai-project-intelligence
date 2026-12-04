import { formatDay, toDay } from '@orbit/risk-engine';
import {
  EXPLANATION_LIMITS,
  type ExplanationContent,
  type ProposalContent,
  type RequestedChange,
} from '@orbit/shared';
import type { PromptEvidence } from './evidence';

/*
 * Orbit's built-in advisor: deterministic explanations and proposals made from the risk
 * engine's evidence, with no AI model. Used by the demo provider, and as the fallback
 * explanation when a real provider fails. Everything it says comes from the evidence: it
 * restates the engine's findings and turns the forecast into concrete date changes. It never
 * invents an estimate or a fact.
 */

const date = (iso: string) => formatDay(toDay(iso));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function titles(ev: PromptEvidence) {
  return new Map(ev.tasks.map((t) => [t.id, t.title]));
}

/** A short "why it matters / what to do" line for each kind of finding. */
function adviceFor(f: PromptEvidence['findings'][number], ev: PromptEvidence): string {
  const task = ev.tasks.find((t) => t.id === f.taskId);
  const critical = task?.onCriticalPath === true;
  switch (f.type) {
    case 'PROJECTED_LATE':
      return critical
        ? 'It’s on the critical path, so every day it slips moves the whole project.'
        : 'It isn’t on the critical path, so it can slip a little without moving the finish.';
    case 'OVERDUE':
      return 'Agree a new date, or mark it done if it is.';
    case 'BLOCKED':
      // The engine's detail already gives the reason; say what to do about it.
      return task?.blockedReason
        ? 'Whoever can clear that reason is the fastest way to get it moving.'
        : 'Find out what it’s waiting for and who can unblock it.';
    case 'DOWNSTREAM_IMPACT':
      return 'Fixing this one task helps everything after it.';
    case 'DUE_SOON':
      return 'Check it’s on track today, while there’s still time to react.';
    case 'MISSING_SCHEDULE_DATA':
      return 'A rough estimate is better than none: until it has one, Orbit can’t forecast what follows.';
    default:
      return '';
  }
}

export function demoExplanation(ev: PromptEvidence): ExplanationContent {
  const name = titles(ev);
  const { forecast } = ev;
  const serious = ev.findings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');

  const sentences: string[] = [];
  if (forecast.projectedFinish === null) {
    sentences.push(
      forecast.unknownForecasts > 0
        ? `Orbit can’t forecast the finish yet: ${plural(forecast.unknownForecasts, 'task')} ${forecast.unknownForecasts === 1 ? 'has' : 'have'} no estimate or wait${forecast.unknownForecasts === 1 ? 's' : ''} on one.`
        : 'There’s nothing left to forecast.',
    );
  } else if (forecast.targetSlackDays !== null && ev.project.targetDate) {
    const slack = forecast.targetSlackDays;
    sentences.push(
      slack < 0
        ? `“${ev.project.name}” is forecast to finish on ${date(forecast.projectedFinish)}, ${plural(-slack, 'day')} after its ${date(ev.project.targetDate)} target.`
        : `“${ev.project.name}” is forecast to finish on ${date(forecast.projectedFinish)}, ${slack === 0 ? 'exactly on' : `${plural(slack, 'day')} before`} its target.`,
    );
  } else {
    sentences.push(
      `“${ev.project.name}” is forecast to finish on ${date(forecast.projectedFinish)}. It has no target date to compare with.`,
    );
  }
  if (forecast.criticalPath.length > 0) {
    const path = forecast.criticalPath.map((id) => name.get(id) ?? 'a task');
    sentences.push(`The finish is set by ${path.join(' → ')}.`);
  }
  sentences.push(
    serious.length > 0
      ? `${plural(serious.length, 'risk')} need${serious.length === 1 ? 's' : ''} attention now.`
      : 'Nothing needs urgent attention.',
  );

  // Every CRITICAL finding first (the engine already sorts by severity), then the rest.
  const chosen = ev.findings.slice(0, EXPLANATION_LIMITS.pointsMax);
  const points = chosen.map((f) => ({
    findingId: f.id,
    text: [f.detail, adviceFor(f, ev)].filter(Boolean).join(' '),
  }));

  const steps: string[] = [];
  const firstOpenCritical = forecast.criticalPath
    .map((id) => ev.tasks.find((t) => t.id === id))
    .find((t) => t && t.status !== 'DONE' && !t.isMilestone);
  if (
    forecast.targetSlackDays !== null &&
    forecast.targetSlackDays < 0 &&
    forecast.projectedFinish
  ) {
    if (firstOpenCritical) {
      steps.push(
        `Shorten “${firstOpenCritical.title}”: split it, add help, or cut scope. It’s the first unfinished task on the critical path.`,
      );
    }
    steps.push(
      `Or, if the date can move, set the target to ${date(forecast.projectedFinish)} so the plan matches the forecast.`,
    );
  }
  for (const f of ev.findings) {
    if (steps.length >= EXPLANATION_LIMITS.nextStepsMax) break;
    const title = name.get(f.taskId) ?? 'this task';
    if (f.type === 'BLOCKED') steps.push(`Unblock “${title}”.`);
    else if (f.type === 'OVERDUE') steps.push(`Give “${title}” a new due date, or mark it done.`);
    else if (f.type === 'MISSING_SCHEDULE_DATA') steps.push(`Estimate “${title}”.`);
  }

  // Kept inside the schema's limits, so the built-in explanation always validates.
  return {
    summary: sentences.join(' ').slice(0, 800),
    points: points.map((p) => ({ ...p, text: p.text.slice(0, 500) })),
    nextSteps: steps.slice(0, EXPLANATION_LIMITS.nextStepsMax).map((s) => s.slice(0, 300)),
  };
}

/**
 * A corrective proposal from the forecast. If the project is late, it moves the target to the
 * forecast finish and re-dates the late tasks to their own forecasts: the plan then matches
 * reality, and the rationale names the alternative (shorten the critical path). Without
 * lateness, it re-dates overdue tasks. Returns null when there's nothing to correct.
 */
export function demoProposal(ev: PromptEvidence): ProposalContent | null {
  const byId = new Map(ev.tasks.map((t) => [t.id, t]));
  const name = titles(ev);
  const today = ev.today;

  const lateTaskIds = ev.findings
    .filter((f) => f.type === 'PROJECTED_LATE' || f.type === 'OVERDUE')
    .map((f) => f.taskId);
  const redates: RequestedChange[] = [];
  for (const id of [...new Set(lateTaskIds)]) {
    const t = byId.get(id);
    if (!t || t.status === 'DONE') continue;
    // The forecast finish, or today for overdue work that can't be forecast.
    const newDue = t.projectedFinish ?? today;
    if (t.dueDate !== null && newDue <= t.dueDate) continue;
    if (t.startDate !== null && newDue < t.startDate) continue;
    redates.push({ op: 'UPDATE_TASK', taskId: id, set: { dueDate: newDue } });
    if (redates.length >= 10) break;
  }

  const { forecast } = ev;
  const late =
    forecast.projectedFinish !== null &&
    forecast.targetSlackDays !== null &&
    forecast.targetSlackDays < 0;
  const changes: RequestedChange[] = [
    ...(late
      ? [{ op: 'UPDATE_PROJECT' as const, set: { targetDate: forecast.projectedFinish } }]
      : []),
    ...redates,
  ];
  if (changes.length === 0) return null;

  const path = forecast.criticalPath.map((id) => name.get(id) ?? 'a task').join(' → ');
  const firstOpenCritical = forecast.criticalPath
    .map((id) => byId.get(id))
    .find((t) => t && t.status !== 'DONE' && !t.isMilestone);
  const redatedNames = redates
    .map((c) => (c.op === 'UPDATE_TASK' ? `“${name.get(c.taskId) ?? 'a task'}”` : ''))
    .filter(Boolean);

  const rationale = late
    ? [
        `The critical path (${path}) can’t finish before ${date(forecast.projectedFinish ?? today)}, ${plural(-(forecast.targetSlackDays ?? 0), 'day')} after the target.`,
        redatedNames.length > 0
          ? `This moves the target to the forecast and gives ${redatedNames.join(', ')} due dates ${redatedNames.length === 1 ? 'it can' : 'they can'} actually meet, so the plan matches reality and the remaining warnings mean something.`
          : 'This moves the target to the forecast, so the plan matches reality.',
        firstOpenCritical
          ? `If the date can’t move, reject this and shorten “${firstOpenCritical.title}” instead.`
          : '',
      ]
        .filter(Boolean)
        .join(' ')
    : `${redatedNames.join(', ')} ${redatedNames.length === 1 ? 'has a due date it can’t meet' : 'have due dates they can’t meet'}. This moves ${redatedNames.length === 1 ? 'it' : 'them'} to the forecast finish, so the plan matches reality.`;

  return {
    title: late
      ? `Move the target to ${date(forecast.projectedFinish ?? today)} and re-date ${plural(redates.length, 'late task')}`
      : `Re-date ${plural(redates.length, 'late task')} to ${redates.length === 1 ? 'its' : 'their'} forecast`,
    rationale,
    changes,
    assumptions: [
      'Made by Orbit’s built-in advisor (no AI model) from the risk engine’s forecast.',
      'Dates come from the forecast: calendar days, and tasks start as soon as what they wait for is done.',
    ],
  };
}
