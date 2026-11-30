import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router';
import { OrbitSystem } from './components/Logo';
import { Spinner } from './components/ui';
import { HomeRedirect, RedirectIfAuthed, RequireAuth } from './features/auth/guards';
import { LoginPage } from './features/auth/LoginPage';
import { ProjectsPage } from './features/projects/ProjectsPage';

/** Loaded when a project is first opened, keeping the first download small. */
const ProjectPage = lazy(() =>
  import('./features/projects/ProjectPage').then((m) => ({ default: m.ProjectPage })),
);
import { RegisterPage } from './features/auth/RegisterPage';
import { SystemStatus } from './features/system/SystemStatus';
import { MembersPage } from './features/workspaces/MembersPage';
import { OnboardingPage } from './features/workspaces/OnboardingPage';
import { WorkspaceLayout } from './features/workspaces/WorkspaceLayout';

function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-4 text-center">
      <OrbitSystem className="w-56 opacity-80" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Lost in space</h1>
      <p className="mt-2 text-muted">This page drifted out of orbit, or never existed.</p>
      <Link to="/" className="mt-6 font-medium text-accent hover:underline">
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
        <Route index element={<ProjectsPage />} />
        <Route
          path="projects/:projectId"
          element={
            <Suspense fallback={<Spinner label="Loading project" />}>
              <ProjectPage />
            </Suspense>
          }
        />
        <Route path="members" element={<MembersPage />} />
      </Route>
      <Route path="/status" element={<StatusPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
