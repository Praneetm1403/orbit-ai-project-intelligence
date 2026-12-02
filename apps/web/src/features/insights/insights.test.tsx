import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Explanation, Project, Proposal, RiskFinding, Task } from '@orbit/shared';
import { ExplanationCard } from './ExplanationCard';
import { ProposalsPanel } from './ProposalsPanel';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const PROPOSAL = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

const project: Project = {
  id: PROJECT,
  name: 'Launch',
  description: null,
  status: 'ACTIVE',
  startDate: '2026-12-01',
  targetDate: '2026-12-12',
  version: 2,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  taskCounts: { total: 1, done: 0 },
};

const payments: Task = {
  id: PAY,
  projectId: PROJECT,
  title: 'Payments',
  description: null,
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  isMilestone: false,
  assignee: null,
  startDate: null,
  dueDate: '2026-12-05',
  estimatedDays: 10,
  blockedReason: null,
  completedAt: null,
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const proposal: Proposal = {
  id: PROPOSAL,
  projectId: PROJECT,
  source: 'AI',
  status: 'PENDING',
  title: 'Move the target to 15 Dec 2026',
  rationale: 'Payments can’t finish in time.',
  changes: [
    { op: 'UPDATE_PROJECT', expectedVersion: 2, set: { targetDate: '2026-12-15' } },
    { op: 'UPDATE_TASK', taskId: PAY, expectedVersion: 3, set: { dueDate: '2026-12-10' } },
  ],
  assumptions: ['Made by Orbit’s built-in advisor.'],
  analysisId: null,
  provider: 'mock',
  createdBy: { id: USER, name: 'Max' },
  decidedBy: null,
  createdAt: '2026-12-02T10:00:00.000Z',
  decidedAt: null,
  appliedAt: null,
  failureReason: null,
};

const finding: RiskFinding = {
  id: `PROJECTED_LATE:${PAY}`,
  type: 'PROJECTED_LATE',
  severity: 'CRITICAL',
  certainty: 'PROJECTED',
  taskId: PAY,
  title: '“Payments” is projected 5 days late',
  detail: 'It finishes on 10 Dec.',
  evidence: { taskIds: [PAY] },
  assumptions: [],
};

const explanation: Explanation = {
  analysisId: PROPOSAL,
  content: {
    summary: 'The launch is 3 days late because of Payments.',
    points: [{ findingId: finding.id, text: 'Payments sets the finish date.' }],
    nextSteps: ['Shorten “Payments”.'],
  },
  provider: 'fallback',
  asOf: '2026-12-02',
  createdAt: '2026-12-02T10:00:00.000Z',
  createdBy: { id: USER, name: 'Max' },
  stale: true,
};

afterEach(() => vi.unstubAllGlobals());

type Reply = { status?: number; body: unknown };

function stubFetch(routes: (url: string, method: string) => Reply) {
  const fn = vi.fn((url: string, init?: RequestInit) => {
    const r = routes(url, init?.method ?? 'GET');
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200 }));
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

describe('ProposalsPanel', () => {
  it('shows each change as now → proposed, and owners approve after confirming', async () => {
    const fetchFn = stubFetch((_url, method) =>
      method === 'POST'
        ? {
            body: {
              proposal: {
                ...proposal,
                status: 'APPLIED',
                decidedBy: { id: USER, name: 'Max' },
                decidedAt: proposal.createdAt,
                appliedAt: proposal.createdAt,
              },
            },
          }
        : { body: { proposals: [proposal] } },
    );
    wrap(<ProposalsPanel slug="acme" project={project} tasks={[payments]} canPropose canDecide />);

    const table = await screen.findByRole('table');
    const rows = within(table)
      .getAllByRole('row')
      .map((r) => r.textContent);
    expect(rows[1]).toMatch(/^ProjectTarget date.*12.*2026.*15.*2026$/); // locale-neutral
    expect(rows[2]).toMatch(/^PaymentsDue date.*5.*2026.*10.*2026$/);
    expect(screen.getByText(/Suggested by Demo AI, asked for by Max/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Approve and apply 2 changes' }));
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false); // asks first
    fireEvent.click(screen.getByRole('button', { name: 'Approve and apply' }));
    await vi.waitFor(() =>
      expect(
        fetchFn.mock.calls.some(([url]) => url.endsWith(`/proposals/${PROPOSAL}/approve`)),
      ).toBe(true),
    );
  });

  it('warns when a task changed since, and shows the stale error from the server', async () => {
    stubFetch((_url, method) =>
      method === 'POST'
        ? {
            status: 409,
            body: {
              error: {
                code: 'PROPOSAL_STALE',
                message:
                  '“Payments” was changed after this proposal was made. Nothing was changed.',
              },
            },
          }
        : { body: { proposals: [proposal] } },
    );
    wrap(
      <ProposalsPanel
        slug="acme"
        project={project}
        tasks={[{ ...payments, version: 4 }]}
        canPropose
        canDecide
      />,
    );
    expect(await screen.findByText('changed since')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve and apply 2 changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and apply' }));
    expect(
      await screen.findByText(/“Payments” was changed after this proposal was made/),
    ).toBeInTheDocument();
  });

  it('tells members that only an owner can decide', async () => {
    stubFetch(() => ({ body: { proposals: [proposal] } }));
    wrap(
      <ProposalsPanel
        slug="acme"
        project={project}
        tasks={[payments]}
        canPropose
        canDecide={false}
      />,
    );
    expect(
      await screen.findByText('Only a workspace owner can approve or reject this.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
  });
});

describe('ExplanationCard', () => {
  it('labels who wrote it, warns when stale, and ties points to findings', async () => {
    stubFetch(() => ({ body: { explanation } }));
    wrap(
      <ExplanationCard
        slug="acme"
        projectId={PROJECT}
        findings={[finding]}
        canExplain
        canPropose
        onProposalCreated={() => undefined}
      />,
    );
    expect(
      await screen.findByText('The launch is 3 days late because of Payments.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Built-in summary')).toBeInTheDocument();
    expect(screen.getByText(/The AI wasn’t available/)).toBeInTheDocument();
    expect(screen.getByText(/The project has changed since this was written/)).toBeInTheDocument();
    expect(screen.getByText('“Payments” is projected 5 days late')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Explain again/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Suggest a fix' })).toBeEnabled();
  });

  it('offers to explain when there is no explanation yet, and hides actions from viewers', async () => {
    stubFetch(() => ({ body: { explanation: null } }));
    wrap(
      <ExplanationCard
        slug="acme"
        projectId={PROJECT}
        findings={[finding]}
        canExplain={false}
        canPropose={false}
        onProposalCreated={() => undefined}
      />,
    );
    expect(await screen.findByText(/An explanation of the findings below/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
