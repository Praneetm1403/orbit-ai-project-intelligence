import type { RiskFinding } from '@orbit/shared';
import { Alert, Badge, Button, Spinner } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDate } from '../projects/labels';
import { useExplain, useExplanation, useSuggestProposal } from './queries';

export const providerLabel: Record<string, string> = {
  gemini: 'Gemini',
  mock: 'Demo AI',
  fallback: 'Built-in summary',
};

function Sparkle() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 text-accent-2" aria-hidden="true">
      <path
        d="M8 1.5l1.6 4.2 4.4.3-3.4 2.8 1.1 4.3L8 10.7l-3.7 2.4 1.1-4.3L2 6l4.4-.3z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * The AI's plain-language reading of the engine's findings, above them in the risk panel.
 * It's clearly labelled (which provider wrote it, and when), says when the project has
 * changed since, and cites only findings the engine produced.
 */
export function ExplanationCard({
  slug,
  projectId,
  findings,
  canExplain,
  canPropose,
  onProposalCreated,
}: {
  slug: string;
  projectId: string;
  findings: RiskFinding[];
  canExplain: boolean;
  canPropose: boolean;
  onProposalCreated: () => void;
}) {
  const explanation = useExplanation(slug, projectId);
  const explain = useExplain(slug, projectId);
  const suggest = useSuggestProposal(slug, projectId);
  const byId = new Map(findings.map((f) => [f.id, f]));
  const actionable = findings.some((f) => f.type === 'PROJECTED_LATE' || f.type === 'OVERDUE');

  const actions = (
    <div className="flex flex-wrap gap-2">
      {canExplain ? (
        <Button
          variant={explanation.data ? 'secondary' : 'primary'}
          onClick={() => explain.mutate()}
          disabled={explain.isPending}
        >
          <Sparkle />
          {explain.isPending
            ? 'Explaining…'
            : explanation.data
              ? 'Explain again'
              : 'Explain these risks'}
        </Button>
      ) : null}
      {canPropose && actionable ? (
        <Button
          variant="secondary"
          onClick={() => suggest.mutate(undefined, { onSuccess: onProposalCreated })}
          disabled={suggest.isPending}
        >
          {suggest.isPending ? 'Working out a fix…' : 'Suggest a fix'}
        </Button>
      ) : null}
    </div>
  );

  if (explanation.isPending) return <Spinner label="Loading the explanation" />;
  const e = explanation.data;

  return (
    <section aria-label="Explanation" className="glass animate-rise rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            In plain words
            {e ? <Badge tone="accent">{providerLabel[e.provider] ?? e.provider}</Badge> : null}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {e
              ? `${e.createdBy ? `Asked for by ${e.createdBy.name}` : 'Written'} on ${formatDate(e.asOf)}. It explains the findings below; it can’t change anything.`
              : 'An explanation of the findings below and what to look at first. It can’t change anything.'}
          </p>
        </div>
        {actions}
      </div>

      {explain.isError ? (
        <div className="mt-4">
          <Alert>{errorMessage(explain.error)}</Alert>
        </div>
      ) : null}
      {suggest.isError ? (
        <div className="mt-4">
          <Alert>{errorMessage(suggest.error)}</Alert>
        </div>
      ) : null}
      {explanation.isError ? (
        <div className="mt-4">
          <Alert>{errorMessage(explanation.error)}</Alert>
        </div>
      ) : null}

      {e ? (
        <div className="mt-5" aria-live="polite">
          {e.stale ? (
            <p className="mb-4 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-sm text-warn">
              The project has changed since this was written, so it may be out of date.
              {canExplain ? ' Explain again to refresh it.' : ''}
            </p>
          ) : null}
          {e.provider === 'fallback' ? (
            <p className="mb-4 text-xs text-muted">
              The AI wasn’t available, so this is Orbit’s built-in summary of the same findings.
            </p>
          ) : null}
          <p className="text-base leading-relaxed">{e.content.summary}</p>
          {e.content.points.length > 0 ? (
            <ul className="mt-5 space-y-3">
              {e.content.points.map((p) => {
                const finding = byId.get(p.findingId);
                return (
                  <li key={p.findingId} className="border-l-2 border-accent/40 pl-4">
                    {finding ? <p className="text-sm font-medium">{finding.title}</p> : null}
                    <p className="text-sm leading-relaxed text-muted">{p.text}</p>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {e.content.nextSteps.length > 0 ? (
            <div className="mt-5 rounded-xl border border-accent/20 bg-accent/5 p-4">
              <p className="text-xs font-semibold tracking-wide text-accent uppercase">
                What to look at first
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                {e.content.nextSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
