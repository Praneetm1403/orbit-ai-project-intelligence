import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo, OrbitSystem } from '../../components/Logo';

const homeLink =
  'inline-flex rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent';

/**
 * Sign-in and sign-up pages. On wide screens: the illustration and pitch on the left, the form
 * in a glass card on the right. On phones: logo, then the card. The logo leads back to the
 * landing page.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-4 py-10 lg:grid-cols-[1.1fr_1fr] lg:px-8">
      <section className="hidden lg:block">
        <Link to="/welcome" aria-label="Orbit home" className={homeLink}>
          <Logo size="lg" />
        </Link>
        <p className="mt-10 max-w-md font-display text-5xl leading-[1.05] font-semibold tracking-tight">
          See every project&rsquo;s <span className="text-nebula">trajectory</span>.
        </p>
        <p className="mt-5 max-w-md text-lg text-muted">
          Tasks, dependencies and risks in one view, so you know what will slip before it does.
        </p>
        <OrbitSystem className="mt-6 -ml-8 w-[420px] max-w-full opacity-90" />
      </section>

      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex items-center justify-between lg:hidden">
          <Link to="/welcome" aria-label="Orbit home" className={homeLink}>
            <Logo />
          </Link>
          <Link to="/welcome" className="text-sm text-muted hover:text-ink">
            ← About Orbit
          </Link>
        </div>
        <div className="glass animate-pop rounded-2xl p-7 shadow-xl shadow-black/10 sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-muted">{subtitle}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </main>
  );
}
