import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Link, Route, Routes } from 'react-router';
import { ErrorBoundary, isStaleBuildError } from './ErrorBoundary';

function Broken({ error }: { error: Error }): never {
  throw error;
}

afterEach(() => vi.restoreAllMocks());

const renderAt = (error: Error) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // React logs caught errors
  return render(
    <MemoryRouter initialEntries={['/broken']}>
      <ErrorBoundary>
        <Routes>
          <Route path="/broken" element={<Broken error={error} />} />
          <Route path="/fine" element={<p>All good</p>} />
        </Routes>
      </ErrorBoundary>
      <Link to="/fine">Elsewhere</Link>
    </MemoryRouter>,
  );
};

describe('ErrorBoundary', () => {
  it('shows a way out instead of a blank page', () => {
    renderAt(new Error('boom'));
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to home' })).toHaveAttribute('href', '/');
    expect(screen.queryByText('boom')).not.toBeInTheDocument(); // no internals shown
  });

  it('says a new version is out when old code files are gone after a release', () => {
    renderAt(new TypeError('Failed to fetch dynamically imported module: /assets/x.js'));
    expect(screen.getByRole('heading', { name: 'Orbit has been updated' })).toBeInTheDocument();
  });

  it('resets when the user navigates elsewhere', () => {
    renderAt(new Error('boom'));
    fireEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    expect(screen.getByText('All good')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recognises stale-build errors from each browser', () => {
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleBuildError(new Error('error loading dynamically imported module'))).toBe(true);
    expect(isStaleBuildError(new Error('x is undefined'))).toBe(false);
    expect(isStaleBuildError('nope')).toBe(false);
  });
});
