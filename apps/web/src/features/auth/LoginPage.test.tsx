import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { LoginPage } from './LoginPage';
import { RequireAuth } from './guards';

function renderAt(path: string, ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/private" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('LoginPage', () => {
  it('validates fields before calling the API', async () => {
    const fetchFn = mockFetch(200, {});
    renderAt('/login', null);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('shows the server’s message for invalid credentials', async () => {
    mockFetch(401, {
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    renderAt('/login', null);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'whatever' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
});

describe('RequireAuth', () => {
  it('redirects signed-out users to the sign-in page', async () => {
    mockFetch(401, { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } });
    renderAt(
      '/private',
      <RequireAuth>
        <p>secret page</p>
      </RequireAuth>,
    );
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('secret page')).not.toBeInTheDocument();
    // It remembers the page, so signing in can return there.
    expect(screen.getByText('Sign in to pick up where you left off.')).toBeInTheDocument();
  });
});
