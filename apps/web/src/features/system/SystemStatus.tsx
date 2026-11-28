import { useQuery } from '@tanstack/react-query';
import { readinessResponseSchema, type ReadinessResponse } from '@orbit/shared';
import { ApiError, apiFetch } from '../../lib/api';

async function fetchReadiness(): Promise<ReadinessResponse> {
  try {
    return readinessResponseSchema.parse(await apiFetch('/health/ready'));
  } catch (err) {
    // 503 from /ready still has a valid readiness body; surface it as "unavailable".
    if (err instanceof ApiError && err.status === 503) {
      return { status: 'unavailable', checks: { database: 'unavailable' } };
    }
    throw err;
  }
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <li className="flex items-center justify-between py-3">
      <span>{label}</span>
      <span
        className={`inline-flex items-center gap-2 text-sm font-medium ${ok ? 'text-ok' : 'text-danger'}`}
      >
        <span aria-hidden className={`size-2 rounded-full ${ok ? 'bg-ok' : 'bg-danger'}`} />
        {ok ? 'Operational' : 'Unavailable'}
      </span>
    </li>
  );
}

/**
 * Development status card: proves the browser → API → database path works.
 * Replaced by the sign-in flow in M2.
 */
export function SystemStatus() {
  const { data, error, isPending, refetch, isFetching } = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: fetchReadiness,
    retry: false,
  });

  return (
    <section
      aria-labelledby="status-heading"
      className="rounded-xl border border-border bg-surface p-6 shadow-sm"
    >
      <div className="flex items-center justify-between">
        <h2 id="status-heading" className="text-base font-semibold">
          System status
        </h2>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-canvas focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
        >
          {isFetching ? 'Checking…' : 'Check again'}
        </button>
      </div>

      {isPending ? (
        <p className="mt-4 text-sm text-muted">Checking services…</p>
      ) : error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error instanceof ApiError ? error.message : 'Something went wrong.'}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          <StatusRow label="API server" ok />
          <StatusRow label="Database" ok={data.checks.database === 'ok'} />
        </ul>
      )}
    </section>
  );
}
