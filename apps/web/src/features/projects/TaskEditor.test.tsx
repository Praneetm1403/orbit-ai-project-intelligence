import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { Task } from '@orbit/shared';
import { TaskEditor } from './TaskEditor';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK = '22222222-2222-4222-8222-222222222222';

const task = (overrides: Partial<Task> = {}): Task => ({
  id: TASK,
  projectId: PROJECT,
  title: 'Payments API',
  description: null,
  status: 'TODO',
  priority: 'MEDIUM',
  isMilestone: false,
  assignee: null,
  startDate: null,
  dueDate: null,
  estimatedDays: 3,
  blockedReason: null,
  completedAt: null,
  version: 1,
  createdAt: '2026-11-28T10:00:00.000Z',
  updatedAt: '2026-11-28T10:00:00.000Z',
  ...overrides,
});

type Handler = (init?: RequestInit) => { status: number; body: unknown };

/** Routes fetch calls by "METHOD path" and records request bodies. */
function mockApi(routes: Record<string, Handler>) {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      const handler = routes[key];
      if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body));
      const { status, body } = handler
        ? handler(init)
        : { status: 404, body: { error: { code: 'ROUTE_NOT_FOUND', message: key } } };
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    }),
  );
  return bodies;
}

function renderEditor(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/w/acme']}>
        <Routes>
          <Route
            path="/w/:slug"
            element={
              <TaskEditor
                slug="acme"
                projectId={PROJECT}
                task={task()}
                canWrite
                onClose={onClose}
              />
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onClose;
}

const taskUrl = `/api/orgs/acme/projects/${PROJECT}/tasks/${TASK}`;
const members = { status: 200, body: { members: [] } };

afterEach(() => vi.unstubAllGlobals());

describe('TaskEditor', () => {
  it('sends the version it was opened with', async () => {
    const bodies = mockApi({
      'GET /api/orgs/acme/members': () => members,
      [`PATCH ${taskUrl}`]: () => ({ status: 200, body: { task: task({ version: 2 }) } }),
    });
    const onClose = renderEditor();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Payments API v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodies[0]).toMatchObject({ version: 1, title: 'Payments API v2', estimatedDays: 3 });
  });

  it('on a version conflict, offers to load the latest version and then saves with it', async () => {
    let patches = 0;
    const bodies = mockApi({
      'GET /api/orgs/acme/members': () => members,
      [`GET ${taskUrl}`]: () => ({
        status: 200,
        body: { task: task({ title: 'Renamed by Max', version: 2 }) },
      }),
      [`PATCH ${taskUrl}`]: () =>
        ++patches === 1
          ? {
              status: 409,
              body: { error: { code: 'VERSION_CONFLICT', message: 'Changed by someone else.' } },
            }
          : { status: 200, body: { task: task({ version: 3 }) } },
    });
    const onClose = renderEditor();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Changed by someone else.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Load latest version' }));
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue('Renamed by Max'));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodies.map((b) => (b as { version: number }).version)).toEqual([1, 2]);
  });

  it('validates with the shared schema before sending', async () => {
    const bodies = mockApi({ 'GET /api/orgs/acme/members': () => members });
    renderEditor();
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Due date cannot be before the start date')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });
});
