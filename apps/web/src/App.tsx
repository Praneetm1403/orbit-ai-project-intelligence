import { Link, Route, Routes } from 'react-router';
import { HomeRedirect, RedirectIfAuthed, RequireAuth } from './features/auth/guards';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { SystemStatus } from './features/system/SystemStatus';
import { MembersPage } from './features/workspaces/MembersPage';
import { OnboardingPage } from './features/workspaces/OnboardingPage';
import { WorkspaceHome } from './features/workspaces/WorkspaceHome';
import { WorkspaceLayout } from './features/workspaces/WorkspaceLayout';

function NotFoundPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-accent underline">
        Back to home
      </Link>
    </main>
  );
}

function StatusPage() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <SystemStatus />
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route
        path="/login"
        element={
          <RedirectIfAuthed>
            <LoginPage />
          </RedirectIfAuthed>
        }
      />
      <Route
        path="/register"
        element={
          <RedirectIfAuthed>
            <RegisterPage />
          </RedirectIfAuthed>
        }
      />
      <Route
        path="/onboarding"
        element={
          <RequireAuth>
            <OnboardingPage />
          </RequireAuth>
        }
      />
      <Route
        path="/w/:slug"
        element={
          <RequireAuth>
            <WorkspaceLayout />
          </RequireAuth>
        }
      >
        <Route index element={<WorkspaceHome />} />
        <Route path="members" element={<MembersPage />} />
      </Route>
      <Route path="/status" element={<StatusPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
