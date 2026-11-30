import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { RisksResponse, Task } from '@orbit/shared';
import { RisksPanel } from './RisksPanel';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const PAY = '22222222-2222-4222-8222-222222222222';
const LAUNCH = '33333333-3333-4333-8333-333333333333';

const task = (id: string, title: string, isMilestone = false): Task => ({
  id,
  projectId: PROJECT,
  title,
  description: null,
  status: 'TODO',
  priority: 'MEDIUM',
  isMilestone,
  assignee: null,
  startDate: null,
  dueDate: null,
  estimatedDays: 3,
  blockedReason: null,
  completedAt: null,
  version: 1,
  createdAt: '2026-11-28T10:00:00.000Z',
  updatedAt: '2026-11-28T10:00:00.000Z',
});

const response: RisksResponse = {
  summary: {
    engineVersion: '1.0.0',
    asOf: '2026-12-01',
    counts: { CRITICAL: 1, HIGH: 0, MEDIUM: 0, LOW: 0 },
    projectedFinish: '2026-12-15',
    targetDate: '2026-12-12',
    targetSlackDays: -3,
    criticalPath: [PAY, LAUNCH],
    unknownForecasts: 0,
    assumptions: ['Calendar days: weekends and holidays aren’t skipped.'],
  },
  findings: [
    {
      id: `PROJECTED_LATE:${LAUNCH}`,
      type: 'PROJECTED_LATE',
      severity: 'CRITICAL',
      certainty: 'PROJECTED',
      taskId: LAUNCH,
      title: '“Launch” is projected 3 days late',
      detail: 'It can happen on 15 Dec 2026 at the earliest.',
      evidence: { taskIds: [LAUNCH, PAY], path: [PAY, LAUNCH], slackDays: -3 },
      assumptions: ['“Payments” has no estimate; its length is taken from its dates.'],
    },
  ],
  schedule: [],
};

afterEach(() => vi.unstubAllGlobals());

function renderPanel(onOpenTask = vi.fn()) {
  const fetchFn = vi.fn((url: string) =>
    Promise.resolve(new Response(JSON.stringify(url.includes('/risks') ? response : {}))),
  );
  vi.stubGlobal('fetch', fetchFn);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RisksPanel
        slug="acme"
        projectId={PROJECT}
        tasks={[task(PAY, 'Payments'), task(LAUNCH, 'Launch', true)]}
        onOpenTask={onOpenTask}
      />
    </QueryClientProvider>,
  );
  return { onOpenTask, fetchFn };
}

describe('RisksPanel', () => {
  it('shows the forecast against the target, the critical path and the findings', async () => {
    const { fetchFn } = renderPanel();
    // Date format follows the browser's locale, so match around it.
    expect(await screen.findByText(/^Target .*2026: 3 days late$/)).toBeInTheDocument();
    expect(screen.getByText('“Launch” is projected 3 days late')).toBeInTheDocument();
    expect(screen.getByText('Forecast')).toBeInTheDocument(); // certainty, in plain words
    // Sends the user's local date, so "overdue" matches their calendar.
    expect(String(fetchFn.mock.calls[0]?.[0])).toMatch(/\/risks\?today=\d{4}-\d{2}-\d{2}$/);
  });

  it('opens the task from a finding and from the critical path', async () => {
    const { onOpenTask } = renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Open task' }));
    expect(onOpenTask).toHaveBeenLastCalledWith(LAUNCH);
    fireEvent.click(screen.getAllByRole('button', { name: 'Payments' })[0]!);
    expect(onOpenTask).toHaveBeenLastCalledWith(PAY);
  });

  it('reveals a finding’s assumptions on request', async () => {
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Assumptions (1)' }));
    expect(screen.getByText(/its length is taken from its dates/)).toBeInTheDocument();
  });
});
