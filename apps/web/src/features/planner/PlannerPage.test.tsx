import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { PlannerPage } from './PlannerPage';

afterEach(() => vi.unstubAllGlobals());

function renderPage(ai: { enabled: boolean; provider: string; isDemo: boolean }, planStatus = 201) {
  const fetchFn = vi.fn((url: string) => {
    if (url.endsWith('/ai')) return Promise.resolve(new Response(JSON.stringify({ ai })));
    if (url.endsWith('/plans')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            error: { code: 'AI_UNAVAILABLE', message: 'The AI took too long to answer.' },
          }),
          { status: planStatus },
        ),
      );
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          workspace: {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Acme',
            slug: 'acme',
            role: 'MEMBER',
            createdAt: '2026-11-28T10:00:00.000Z',
          },
        }),
      ),
    );
  });
  vi.stubGlobal('fetch', fetchFn);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/w/acme/plan']}>
        <Routes>
          <Route path="/w/:slug/plan" element={<PlannerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { fetchFn };
}

describe('PlannerPage', () => {
  it('fills a brief from an example and keeps it after a failed attempt', async () => {
    const { fetchFn } = renderPage({ enabled: true, provider: 'gemini', isDemo: false }, 503);
    const generate = await screen.findByRole('button', { name: 'Generate plan' });
    expect(generate).toBeDisabled(); // brief too short

    fireEvent.click(screen.getByRole('button', { name: 'Office move' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Project brief').value).toContain(
      '40-person team',
    );
    fireEvent.click(generate);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The AI took too long to answer. Your brief is still here.',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Project brief').value).toContain(
      '40-person team',
    );
    const post = fetchFn.mock.calls.find(([url]) => url.endsWith('/plans'));
    expect(post).toBeDefined();
  });

  it('says when the demo planner is in use', async () => {
    renderPage({ enabled: true, provider: 'mock', isDemo: true });
    expect(await screen.findByText('Demo planner')).toBeInTheDocument();
  });

  it('explains when AI is switched off', async () => {
    renderPage({ enabled: false, provider: 'off', isDemo: false });
    expect(await screen.findByText(/AI planning is turned off/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate plan' })).not.toBeInTheDocument();
  });
});
