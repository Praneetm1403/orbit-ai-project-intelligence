import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Route, Routes } from 'react-router';
import { OrbitSystem } from './components/Logo';
import { Spinner } from './components/ui';
import { HomeRedirect, RedirectIfAuthed, RequireAuth } from './features/auth/guards';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { LandingPage } from './features/landing/LandingPage';
import { ProjectsPage } from './features/projects/ProjectsPage';
import { SystemStatus } from './features/system/SystemStatus';
import { WorkspaceLayout } from './features/workspaces/WorkspaceLayout';

/*
 * Pages loaded on first visit rather than up front, keeping the first download (which every
 * visitor to the landing page pays for) under the bundle-size budget.
 */
const ProjectPage = lazy(() =>
  import('./features/projects/ProjectPage').then((m) => ({ default: m.ProjectPage })),
);
const MembersPage = lazy(() =>
  import('./features/workspaces/MembersPage').then((m) => ({ default: m.MembersPage })),
);
const PlannerPage = lazy(() =>
  import('./features/planner/PlannerPage').then((m) => ({ default: m.PlannerPage })),
);
const PlanReviewPage = lazy(() =>
  import('./features/planner/PlanReviewPage').then((m) => ({ default: m.PlanReviewPage })),
);
const OnboardingPage = lazy(() =>
  import('./features/workspaces/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);

function Loading({ label, children }: { label: string; children: ReactNode }) {
  return <Suspense fallback={<Spinner label={label} />}>{children}</Suspense>;
}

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
      <Route path="/" element={<HomeRedirect signedOut={<LandingPage />} />} />
      <Route path="/welcome" element={<LandingPage />} />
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
            <Loading label="Loading">
              <OnboardingPage />
            </Loading>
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
            <Loading label="Loading project">
              <ProjectPage />
            </Loading>
          }
        />
        <Route
          path="plan"
          element={
            <Loading label="Loading the planner">
              <PlannerPage />
            </Loading>
          }
        />
        <Route
          path="plan/:draftId"
          element={
            <Loading label="Loading the plan">
              <PlanReviewPage />
            </Loading>
          }
        />
        <Route
          path="members"
          element={
            <Loading label="Loading members">
              <MembersPage />
            </Loading>
          }
        />
      </Route>
      <Route path="/status" element={<StatusPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
