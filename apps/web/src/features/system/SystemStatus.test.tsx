import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SystemStatus } from './SystemStatus';

function renderWithClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SystemStatus />
    </QueryClientProvider>,
  );
}

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SystemStatus', () => {
  it('shows both services operational when the API is ready', async () => {
    mockFetch(200, { status: 'ok', checks: { database: 'ok' } });
    renderWithClient();
    expect(await screen.findByText('Database')).toBeInTheDocument();
    expect(screen.getAllByText('Operational')).toHaveLength(2);
  });

  it('shows the database as unavailable on a 503', async () => {
    mockFetch(503, { status: 'unavailable', checks: { database: 'unavailable' } });
    renderWithClient();
    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
  });

  it('shows a helpful message when the server cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderWithClient();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the Orbit server.');
  });
});
