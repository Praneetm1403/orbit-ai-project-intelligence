import type { ReactNode } from 'react';
import { Logo, OrbitSystem } from '../../components/Logo';

/**
 * Sign-in and sign-up pages. On wide screens: the illustration and pitch on the left, the form
 * in a glass card on the right. On phones: logo, then the card.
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
      <section className="hidden lg:block" aria-hidden="true">
        <Logo size="lg" />
        <h2 className="mt-10 max-w-md text-5xl leading-[1.05] font-semibold tracking-tight">
          See every project&rsquo;s <span className="text-nebula">trajectory</span>.
        </h2>
        <p className="mt-5 max-w-md text-lg text-muted">
          Tasks, dependencies and risks in one view, so you know what will slip before it does.
        </p>
        <OrbitSystem className="mt-6 -ml-8 w-[420px] max-w-full opacity-90" />
      </section>

      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 lg:hidden">
          <Logo />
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
