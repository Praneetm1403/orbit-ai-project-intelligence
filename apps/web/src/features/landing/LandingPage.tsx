import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo, OrbitSystem } from '../../components/Logo';
import { useMe } from '../auth/session';
import { HeroDemo } from './HeroDemo';

/**
 * The public front page: what Orbit is, shown before anyone is asked to sign up.
 * Signed-out visitors see it at "/"; it's also at "/welcome" for everyone.
 */

const primaryCta =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-linear-to-r from-accent to-accent-2 px-5 py-3 text-sm font-semibold text-accent-ink shadow-lg shadow-accent/20 transition-[filter,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:glow hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const secondaryCta =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface/60 px-5 py-3 text-sm font-semibold text-ink backdrop-blur transition-colors duration-200 hover:border-accent/50 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

/** Fades and lifts its children into view the first time they scroll on screen. */
function Reveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`transition-[opacity,transform] duration-700 ease-out ${shown ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function Nav() {
  const me = useMe();
  const signedIn = Boolean(me.data);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-30 transition-[background-color,border-color,backdrop-filter] duration-300 ${
        scrolled ? 'glass border-x-0 border-t-0' : 'border-b border-transparent'
      }`}
    >
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3.5 sm:px-6"
      >
        <Link
          to="/welcome"
          aria-label="Orbit home"
          className="rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Logo />
        </Link>
        <div className="hidden items-center gap-1 text-sm md:flex">
          {[
            ['#features', 'Features'],
            ['#how', 'How it works'],
            ['#trust', 'AI you can check'],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-lg px-3 py-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {signedIn ? (
            <Link to="/" className={`${primaryCta} px-4 py-2`}>
              Open Orbit
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition-colors hover:text-ink"
              >
                Sign in
              </Link>
              <Link to="/register" className={`${primaryCta} px-4 py-2`}>
                Get started
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-20 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:pt-20 lg:pb-28">
      <div className="animate-rise">
        <span className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
          <span className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" />
          Project intelligence for small teams
        </span>
        <h1 className="mt-6 text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl lg:text-6xl">
          Know what will slip <span className="text-nebula">before it does.</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
          Orbit maps how your tasks depend on each other, traces how one delay ripples to your
          launch date, and tells you why, with evidence you can check.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <Link to="/register" className={primaryCta}>
            Get started free <span aria-hidden>→</span>
          </Link>
          <a href="#how" className={secondaryCta}>
            See how it works
          </a>
        </div>
        <p className="mt-6 text-sm text-muted">
          No credit card. Bring your team with an invite code.
        </p>
      </div>

      <div className="relative animate-pop [animation-delay:150ms]">
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-10 -z-10 rounded-full bg-accent/20 blur-3xl"
        />
        <HeroDemo />
      </div>
    </section>
  );
}

/** A curved, glowing horizon line, like the edge of a planet seen from orbit. */
function Horizon() {
  return (
    <div aria-hidden className="pointer-events-none relative h-24 overflow-hidden sm:h-32">
      <div className="absolute top-8 left-1/2 h-[900px] w-[1800px] -translate-x-1/2 rounded-[50%] border-t border-accent/40 bg-linear-to-b from-accent/10 to-transparent shadow-[0_-20px_80px_-10px_var(--color-accent)]" />
    </div>
  );
}

function Principles() {
  const items = [
    'Deterministic risk engine',
    'AI explains, people decide',
    'Every change approved and logged',
    'Works with AI switched off',
  ];
  return (
    <section aria-label="Principles" className="mx-auto max-w-6xl px-4 sm:px-6">
      <Reveal>
        <ul className="flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm text-muted">
          {items.map((t) => (
            <li key={t} className="inline-flex items-center gap-2">
              <span aria-hidden className="text-accent">
                ✦
              </span>
              {t}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <span className="inline-flex size-11 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent">
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={d} />
      </svg>
    </span>
  );
}

const FEATURES: { title: string; body: string; icon: string }[] = [
  {
    title: 'A living dependency graph',
    body: 'Link tasks that wait on each other. Orbit refuses loops, names the loop when you try, and draws the whole plan left to right.',
    icon: 'M5 6h4v4H5zM15 14h4v4h-4zM9 8h3a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2M15 6h4v4h-4M12 8h3',
  },
  {
    title: 'Risks with evidence',
    body: 'A deterministic engine flags blocked, overdue and projected-late work, and shows the path that causes it and how certain it is.',
    icon: 'M12 3l9 16H3zM12 10v4M12 17h.01',
  },
  {
    title: 'The critical path',
    body: 'See the one chain of tasks that sets your launch date, so you know where a day of delay really costs a day.',
    icon: 'M3 17l5-5 4 4 8-8M15 8h5v5',
  },
  {
    title: 'Plans from a brief',
    body: 'Paste a launch brief and get a draft of tasks, estimates and dependencies to edit before anything is created.',
    icon: 'M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5',
  },
  {
    title: 'Proposals people approve',
    body: 'Suggested fixes arrive as exact field changes with their reasons. Nothing applies until an owner approves it.',
    icon: 'M9 12l2 2 4-4M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z',
  },
  {
    title: 'A complete history',
    body: 'Every change is written to an activity log in the same transaction, so the story of a project is never missing a page.',
    icon: 'M12 8v4l3 2M3 12a9 9 0 1 0 3-6.7M3 4v4h4',
  },
];

function Features() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-24 sm:px-6">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="text-sm font-semibold tracking-widest text-accent uppercase">Features</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          Everything that affects your launch date, in one place
        </h2>
        <p className="mt-4 text-muted">
          Task trackers store facts. Orbit works out what those facts mean for your deadline.
        </p>
      </Reveal>
      <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} delay={(i % 3) * 90}>
            <article className="glass group h-full rounded-2xl p-6 transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-1 hover:border-accent/40 hover:shadow-[0_20px_40px_-24px_var(--color-accent)]">
              <Icon d={f.icon} />
              <h3 className="mt-5 text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Plan',
    body: 'Create a project, or draft one from a brief. Add tasks and link what waits on what.',
  },
  {
    title: 'Track',
    body: 'Move work across the board. Dates, estimates and owners stay in one place.',
  },
  { title: 'Understand', body: 'When something slips, Orbit shows what moves with it and why.' },
  {
    title: 'Respond',
    body: 'Review a proposed fix, approve it, and see it recorded in the history.',
  },
];

function HowItWorks() {
  return (
    <section id="how" className="relative scroll-mt-24 py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-2xl">
          <p className="text-sm font-semibold tracking-widest text-accent uppercase">
            How it works
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            From plan to launch, without surprises
          </h2>
        </Reveal>
        <ol className="relative mt-14 grid gap-8 md:grid-cols-4 md:gap-6">
          {/* The orbit line joining the steps (desktop). */}
          <span
            aria-hidden
            className="absolute top-5 right-[12%] left-[12%] hidden h-px bg-linear-to-r from-accent/0 via-accent/50 to-accent-2/0 md:block"
          />
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative">
              <Reveal delay={i * 120}>
                <span className="relative z-10 inline-flex size-10 items-center justify-center rounded-full border border-accent/40 bg-canvas font-display text-sm font-semibold text-accent shadow-[0_0_20px_-4px_var(--color-accent)]">
                  {i + 1}
                </span>
                <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function ProposalMock() {
  const changes = [
    { task: 'Release testing', field: 'Start date', from: '12 Dec', to: '9 Dec' },
    { task: 'Payments', field: 'Priority', from: 'Medium', to: 'Urgent' },
    { task: 'Marketing site', field: 'Due date', from: '10 Dec', to: '14 Dec' },
  ];
  return (
    <div aria-hidden="true" className="glass rounded-2xl p-5 shadow-2xl shadow-black/30 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs text-muted">Proposal · waiting for an owner</p>
          <p className="mt-1 font-display text-lg font-semibold">Recover the launch date</p>
        </div>
        <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent">
          3 changes
        </span>
      </div>
      <ul className="mt-5 space-y-2.5">
        {changes.map((c, i) => (
          <li
            key={c.task}
            className="landing-slide flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-surface-2/60 px-3.5 py-2.5 text-sm"
            style={{ animationDelay: `${i * 180}ms` }}
          >
            <span className="font-medium">{c.task}</span>
            <span className="text-muted">{c.field}</span>
            <span className="ml-auto inline-flex items-center gap-2 text-xs">
              <span className="rounded-md bg-danger/10 px-1.5 py-0.5 text-danger line-through decoration-danger/50">
                {c.from}
              </span>
              <span className="text-muted">→</span>
              <span className="rounded-md bg-ok/10 px-1.5 py-0.5 text-ok">{c.to}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-relaxed text-muted">
        Evidence: Auth API is 3 days late on the critical path. Certainty: high. Assumes the current
        estimates hold.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <span className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted">
          Reject
        </span>
        <span className="rounded-lg bg-linear-to-r from-accent to-accent-2 px-4 py-2 text-sm font-semibold text-accent-ink">
          Approve
        </span>
      </div>
    </div>
  );
}

function Trust() {
  const points = [
    'The risk engine is plain, tested code: the same inputs always give the same findings.',
    'AI explains those findings in plain language. It never invents its own.',
    'Suggested changes are structured data the server checks before anyone sees them.',
    'An owner approves every change, and a stale proposal can never be applied twice.',
  ];
  return (
    <section id="trust" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-24 sm:px-6">
      <div className="grid items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <p className="text-sm font-semibold tracking-widest text-accent uppercase">
            AI you can check
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
            Explains, suggests, and waits for you
          </h2>
          <ul className="mt-8 space-y-4">
            {points.map((p) => (
              <li key={p} className="flex gap-3 text-muted">
                <span
                  aria-hidden
                  className="mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-ok/15 text-xs text-ok"
                >
                  ✓
                </span>
                <span className="leading-relaxed">{p}</span>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={150}>
          <ProposalMock />
        </Reveal>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <Reveal>
        <div className="glass relative overflow-hidden rounded-3xl px-6 py-16 text-center sm:px-12">
          <OrbitSystem className="pointer-events-none absolute top-1/2 left-1/2 -z-0 w-[640px] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-25" />
          <div className="relative">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-5xl">
              Bring your next launch <span className="text-nebula">into orbit.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-muted">
              Create a workspace in under a minute, invite your team, and see your plan as a graph.
            </p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Link to="/register" className={primaryCta}>
                Create your workspace <span aria-hidden>→</span>
              </Link>
              <Link to="/login" className={secondaryCta}>
                I already have an account
              </Link>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-8 text-sm text-muted sm:px-6">
        <Logo />
        <span>© {new Date().getFullYear()} Orbit</span>
        <nav aria-label="Footer" className="ml-auto flex gap-5">
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <Link to="/status" className="hover:text-ink">
            System status
          </Link>
          <Link to="/login" className="hover:text-ink">
            Sign in
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function LandingPage() {
  useEffect(() => {
    document.title = 'Orbit · Know what will slip before it does';
    return () => {
      document.title = 'Orbit';
    };
  }, []);

  return (
    <div className="overflow-x-clip">
      <Nav />
      <main>
        <Hero />
        <Horizon />
        <Principles />
        <Features />
        <HowItWorks />
        <Trust />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
