import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { can, PLAN_LIMITS } from '@orbit/shared';
import { Alert, Badge, Button, Card, inputClass, PageHeader, Spinner } from '../../components/ui';
import { ApiError, errorMessage } from '../../lib/api';
import { useWorkspace, useWorkspaceSlug } from '../workspaces/useWorkspace';
import { useAiStatus, useGeneratePlan } from './queries';

const EXAMPLES = [
  {
    label: 'Mobile app launch',
    brief:
      'Launch a mobile app that lets customers of our three cafés order and pay ahead, then pick up at the counter. We need iOS and Android, a simple staff screen for incoming orders, and card payments. Launch before the spring menu.',
  },
  {
    label: 'Website redesign',
    brief:
      'Redesign our company website: new brand look, rewritten copy for the 12 main pages, a blog moved from WordPress, and a contact form that goes to our CRM. Keep existing URLs working.',
  },
  {
    label: 'Office move',
    brief:
      'Move our 40-person team to a new office across town over one weekend: furniture, network and Wi-Fi, desk plan, movers, and telling clients the new address.',
  },
];

/** Shown while waiting: what the planner is doing, in general terms (not real progress). */
const WAITING = [
  'Reading your brief',
  'Breaking the work into tasks',
  'Working out what waits for what',
  'Checking the plan holds together',
];

function useCycle(active: boolean, length: number, ms = 1800): number {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return;
    setI(0);
    const id = setInterval(() => setI((n) => (n + 1) % length), ms);
    return () => clearInterval(id);
  }, [active, length, ms]);
  return i;
}

/** Step 1 of the planner: describe the project. Step 2 is the review (PlanReviewPage). */
export function PlannerPage() {
  const slug = useWorkspaceSlug();
  const navigate = useNavigate();
  const { data: workspace } = useWorkspace();
  const ai = useAiStatus(slug);
  const generate = useGeneratePlan(slug);
  const [brief, setBrief] = useState('');
  const step = useCycle(generate.isPending, WAITING.length);
  const id = useId();

  if (!workspace || ai.isPending) return <Spinner label="Loading" />;
  if (!can(workspace.role, 'plan.generate')) {
    return (
      <Alert>Planning needs member access. You have read-only access to this workspace.</Alert>
    );
  }

  const length = brief.trim().length;
  const tooShort = length < PLAN_LIMITS.briefMin;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (tooShort || generate.isPending) return;
    generate.mutate(brief.trim(), {
      onSuccess: (draft) => void navigate(`/w/${slug}/plan/${draft.id}`),
    });
  }

  const retryable =
    generate.error instanceof ApiError &&
    ['AI_UNAVAILABLE', 'AI_INVALID_OUTPUT', 'NETWORK_ERROR'].includes(generate.error.code);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow={
          <Link to={`/w/${slug}`} className="hover:text-ink">
            ← Projects
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            Plan with <span className="text-nebula">AI</span>
            {ai.data?.isDemo ? <Badge tone="warn">Demo planner</Badge> : null}
          </span>
        }
        subtitle="Describe the project in a few sentences. You'll get a draft plan to review and edit. Nothing is created until you accept it."
      />

      {ai.data && !ai.data.enabled ? (
        <div className="mt-8">
          <Alert>
            AI planning is turned off on this server. You can still create projects and tasks
            yourself.
          </Alert>
        </div>
      ) : (
        <Card className="mt-8">
          {generate.isPending ? (
            <div className="flex flex-col items-center py-10 text-center" aria-live="polite">
              <div aria-hidden className="relative size-24">
                <span className="absolute inset-0 rounded-full border border-dashed border-border" />
                <span className="absolute inset-0 animate-orbit">
                  <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-accent-2 shadow-[0_0_10px_var(--color-accent-2)]" />
                </span>
                <span className="absolute inset-4 rounded-full border border-border/70" />
                <span
                  className="absolute inset-4 animate-orbit"
                  style={{ animationDuration: '2.4s', animationDirection: 'reverse' }}
                >
                  <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" />
                </span>
                <span className="absolute inset-9 rounded-full bg-linear-to-br from-accent to-accent-2 opacity-90 glow" />
              </div>
              <p key={step} className="mt-6 animate-rise text-base font-medium">
                {WAITING[step]}…
              </p>
              <p className="mt-1 text-sm text-muted">This usually takes a few seconds.</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <label htmlFor={id} className="block text-sm font-medium text-ink/90">
                Project brief
              </label>
              <textarea
                id={id}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={7}
                maxLength={PLAN_LIMITS.briefMax}
                placeholder="What are you building, for whom, and by when? Mention anything that must happen before something else."
                className={`mt-1.5 resize-y ${inputClass}`}
                aria-describedby={`${id}-hint`}
              />
              <div
                id={`${id}-hint`}
                className="mt-1.5 flex justify-between gap-3 text-xs text-muted"
              >
                <span>
                  {tooShort
                    ? `At least ${PLAN_LIMITS.briefMin} characters.`
                    : 'Avoid personal or confidential details: the brief is sent to the AI provider.'}
                </span>
                <span className="tabular-nums">
                  {length}/{PLAN_LIMITS.briefMax}
                </span>
              </div>

              <div className="mt-5">
                <p className="text-xs font-medium tracking-wide text-muted uppercase">
                  Or start from an example
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => setBrief(ex.brief)}
                      className="rounded-full border border-border bg-surface-2/60 px-3 py-1 text-sm text-muted transition-colors hover:border-accent/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              {generate.isError ? (
                <div className="mt-5">
                  <Alert>
                    {errorMessage(generate.error)}
                    {retryable ? ' Your brief is still here.' : ''}
                  </Alert>
                </div>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
                {ai.data?.isDemo ? (
                  <p className="mr-auto text-xs text-muted">
                    No AI provider is connected, so the demo planner builds the plan from keywords
                    in your brief.
                  </p>
                ) : null}
                <Button type="submit" disabled={tooShort}>
                  {generate.isError && retryable ? 'Try again' : 'Generate plan'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
