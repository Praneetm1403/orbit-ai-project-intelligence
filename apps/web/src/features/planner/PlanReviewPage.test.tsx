import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { PlanDraft } from '@orbit/shared';
import { PlanReviewPage } from './PlanReviewPage';

const DRAFT_ID = '44444444-4444-4444-8444-444444444444';
const PROJECT_ID = '55555555-5555-4555-8555-555555555555';

const draft: PlanDraft = {
  id: DRAFT_ID,
  brief: 'Launch a coffee ordering app for our cafés.',
  status: 'DRAFT',
  projectId: null,
  provider: 'gemini',
  createdAt: '2026-12-01T10:00:00.000Z',
  acceptedAt: null,
  plan: {
    projectName: 'Coffee app',
    description: null,
    assumptions: ['One developer per task.'],
    tasks: [
      {
        key: 't1',
        title: 'Design',
        description: null,
        estimatedDays: 3,
        isMilestone: false,
        priority: 'HIGH',
      },
      {
        key: 't2',
        title: 'Build',
        description: null,
        estimatedDays: 5,
        isMilestone: false,
        priority: 'HIGH',
      },
      {
        key: 't3',
        title: 'Launch',
        description: null,
        estimatedDays: 0,
        isMilestone: true,
        priority: 'HIGH',
      },
    ],
    dependencies: [
      { before: 't1', after: 't2' },
      { before: 't2', after: 't3' },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

function renderPage() {
  const fetchFn = vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith('/accept')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            project: {
              id: PROJECT_ID,
              name: 'Coffee app',
              description: null,
              status: 'ACTIVE',
              startDate: null,
              targetDate: null,
              version: 1,
              createdAt: '2026-12-01T10:00:00.000Z',
              updatedAt: '2026-12-01T10:00:00.000Z',
              taskCounts: { total: 3, done: 0 },
            },
          }),
          { status: 201 },
        ),
      );
    }
    void init;
    return Promise.resolve(new Response(JSON.stringify({ draft })));
  });
  vi.stubGlobal('fetch', fetchFn);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/w/acme/plan/${DRAFT_ID}`]}>
        <Routes>
          <Route path="/w/:slug/plan/:draftId" element={<PlanReviewPage />} />
          <Route path="/w/:slug/projects/:projectId" element={<p>Project page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { fetchFn };
}

const setStart = (date: string) =>
  fireEvent.change(screen.getByLabelText('Start'), { target: { value: date } });

describe('PlanReviewPage', () => {
  it('forecasts the plan as it is edited, with the critical path', async () => {
    renderPage();
    await screen.findByDisplayValue('Coffee app');
    setStart('2026-12-07');
    // From 7 Dec: Design 7–9, Build 10–14, Launch on the 15th: 9 calendar days.
    expect(screen.getByText('9 calendar days')).toBeInTheDocument();
    const path = screen.getByText(/Critical path: a day lost/).parentElement!;
    expect(
      within(path)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Design', '→Build', '→Launch']);

    fireEvent.change(screen.getAllByRole('spinbutton')[1]!, { target: { value: '10' } });
    expect(screen.getByText('14 calendar days')).toBeInTheDocument();

    // No estimate: the forecast says so instead of guessing.
    fireEvent.change(screen.getAllByRole('spinbutton')[1]!, { target: { value: '' } });
    expect(screen.getByText(/Can’t forecast the finish yet/)).toBeInTheDocument();
  });

  it('refuses a loop, naming it, and disables accept until it is fixed', async () => {
    renderPage();
    await screen.findByDisplayValue('Coffee app');
    // Make Design wait for Launch: Design → Build → Launch → Design.
    fireEvent.change(screen.getByLabelText('Make task 1 wait for another task'), {
      target: { value: 't3' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'These tasks wait for each other in a loop, so none could ever start: Design → Build → Launch → Design',
    );
    expect(screen.getByRole('button', { name: 'Accept and create project' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Stop waiting for Launch' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept and create project' })).toBeEnabled();
  });

  it('accepts the edited plan with its dates and opens the new project', async () => {
    const { fetchFn } = renderPage();
    await screen.findByDisplayValue('Coffee app');
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Café app' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove task 2' }));
    setStart('2026-12-07');
    fireEvent.change(screen.getByLabelText('Target (optional)'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Accept and create project' }));

    expect(await screen.findByText('Project page')).toBeInTheDocument();
    const call = fetchFn.mock.calls.find(([url]) => url.endsWith('/accept'))!;
    const body = JSON.parse(call[1]?.body as string) as {
      plan: { projectName: string; tasks: unknown[]; dependencies: unknown[] };
      startDate: string;
      targetDate: string;
    };
    expect(body.plan.projectName).toBe('Café app');
    expect(body.plan.tasks).toHaveLength(2);
    expect(body.plan.dependencies).toEqual([]); // links to the removed task went with it
    expect(body).toMatchObject({ startDate: '2026-12-07', targetDate: '2026-12-31' });
  });

  it('shows what the planner assumed', async () => {
    renderPage();
    expect(await screen.findByText('One developer per task.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('What the planner assumed')).toBeInTheDocument());
  });
});
