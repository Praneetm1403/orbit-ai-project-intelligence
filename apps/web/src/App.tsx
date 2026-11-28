import { Route, Routes } from 'react-router';
import { SystemStatus } from './features/system/SystemStatus';

function HomePage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <header className="mb-8">
        <p className="text-sm font-medium text-accent">Orbit</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Project intelligence workspace
        </h1>
        <p className="mt-2 text-muted">
          Foundation build. Sign-in and workspaces arrive in the next milestone.
        </p>
      </header>
      <SystemStatus />
    </main>
  );
}

function NotFoundPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <a href="/" className="mt-4 inline-block text-accent underline">
        Back to home
      </a>
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
