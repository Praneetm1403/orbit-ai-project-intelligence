import { useId } from 'react';

/**
 * Orbit's mark: a planet with a tilted ring and a small moon on it. The back half of the ring
 * is drawn before the planet and the front half after, so the ring wraps around it.
 */
export function LogoMark({ className = 'size-7' }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-accent)" />
          <stop offset="1" stopColor="var(--color-accent-2)" />
        </linearGradient>
      </defs>
      <g transform="rotate(-20 16 16)" fill="none" strokeWidth="1.6" strokeLinecap="round">
        <path d="M3 16 A13 5 0 0 1 29 16" stroke="var(--color-muted)" opacity="0.55" />
        <circle cx="16" cy="16" r="7" fill={`url(#${id}-p)`} stroke="none" />
        <path d="M3 16 A13 5 0 0 0 29 16" stroke="var(--color-ink)" opacity="0.85" />
        <circle cx="24.4" cy="12.2" r="1.8" fill="var(--color-ink)" stroke="none" />
      </g>
    </svg>
  );
}

/** Mark + wordmark, used in the header and on the sign-in pages. */
export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark className={size === 'lg' ? 'size-9' : 'size-7'} />
      <span
        className={`font-display font-semibold tracking-tight ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}
      >
        Orbit
      </span>
    </span>
  );
}

/**
 * The sign-in illustration: a project (the sun) with tasks circling it on three orbits.
 * Each orbit is a group rotated by CSS at its own speed; reduced-motion users see it still.
 */
export function OrbitSystem({ className = '' }: { className?: string }) {
  const id = useId();
  const orbits = [
    { r: 70, dur: '18s', dots: [0, 180], size: 5, tone: 'var(--color-accent)' },
    { r: 118, dur: '32s', dots: [60, 200, 300], size: 6, tone: 'var(--color-accent-2)' },
    { r: 166, dur: '54s', dots: [120, 330], size: 4.5, tone: 'var(--color-ok)' },
  ];
  return (
    <svg viewBox="-200 -200 400 400" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-sun`}>
          <stop offset="0" stopColor="var(--color-accent-2)" />
          <stop offset="0.55" stopColor="var(--color-accent)" />
          <stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="52" fill={`url(#${id}-sun)`} opacity="0.35" />
      <circle r="26" fill={`url(#${id}-sun)`} />
      {orbits.map((o) => (
        <g key={o.r}>
          <circle
            r={o.r}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth="1"
            strokeDasharray={o.r === 118 ? '2 6' : undefined}
          />
          <g
            className="origin-center animate-[orbit_20s_linear_infinite]"
            style={{ animationDuration: o.dur }}
          >
            {o.dots.map((deg) => {
              const a = (deg * Math.PI) / 180;
              return (
                <g key={deg}>
                  <circle
                    cx={Math.cos(a) * o.r}
                    cy={Math.sin(a) * o.r}
                    r={o.size * 2.4}
                    fill={o.tone}
                    opacity="0.15"
                  />
                  <circle cx={Math.cos(a) * o.r} cy={Math.sin(a) * o.r} r={o.size} fill={o.tone} />
                </g>
              );
            })}
          </g>
        </g>
      ))}
    </svg>
  );
}
