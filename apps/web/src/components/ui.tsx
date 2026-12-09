import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

/**
 * A deliberately small set of UI primitives. Every screen builds from these, which keeps
 * spacing, focus rings and colors consistent without pulling in a component library.
 * Colors come from the tokens in index.css; see docs/design.md.
 */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-linear-to-r from-accent to-accent-2 text-accent-ink shadow-sm hover:glow hover:brightness-110 active:brightness-95',
  secondary:
    'border border-border bg-surface/70 text-ink hover:border-accent/50 hover:bg-surface-2',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
  ghost: 'text-muted hover:bg-surface-2 hover:text-ink',
};

/** Button styling, also for links that look like buttons (a <button> inside an <a> is invalid). */
export function buttonClass(variant: ButtonVariant = 'primary', className = ''): string {
  return `inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-[background-color,border-color,box-shadow,filter,color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50 ${variants[variant]} ${className}`;
}

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}

/** Shared look for text inputs, selects and text areas (also used by inline controls). */
export const inputClass =
  'block w-full rounded-lg border border-border bg-surface-2/70 px-3 py-2 text-sm text-ink outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-muted/70 hover:border-muted/40 focus:border-accent focus:ring-4 focus:ring-accent/15';

const controlClass = (error?: string) =>
  `mt-1.5 ${inputClass} ${error ? 'border-danger hover:border-danger' : ''}`;

const labelClass = 'block text-sm font-medium text-ink/90';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | undefined;
  hint?: string;
};

/** Label + input + hint/error, wired with ids so screen readers announce errors. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, className = '', ...props },
  ref,
) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={controlClass(error)}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

/** A translucent panel: the main container for content on every page. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass rounded-2xl p-6 shadow-sm ${className}`}>{children}</div>;
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="animate-rise rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger"
    >
      {children}
    </div>
  );
}

/** A small moon circling its planet: the loading indicator. */
export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2.5 text-sm text-muted">
      <span aria-hidden className="relative size-5">
        <span className="absolute inset-0 rounded-full border border-border" />
        <span className="absolute inset-0 animate-orbit">
          <span className="absolute -top-[3px] left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" />
        </span>
        <span className="absolute inset-[6px] rounded-full bg-linear-to-br from-accent to-accent-2 opacity-80" />
      </span>
      {label}…
    </div>
  );
}

export function RoleBadge({ role }: { role: string }) {
  return (
    <Badge tone={role === 'OWNER' ? 'accent' : 'neutral'}>
      {role.charAt(0) + role.slice(1).toLowerCase()}
    </Badge>
  );
}

function FieldShell({
  id,
  label,
  error,
  children,
  className = '',
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  error,
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string | undefined }) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={error} className={className}>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={controlClass(error)}
        {...props}
      >
        {children}
      </select>
    </FieldShell>
  );
}

export function TextAreaField({
  label,
  error,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string | undefined }) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} error={error} className={className}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={controlClass(error)}
        rows={4}
        {...props}
      />
    </FieldShell>
  );
}

export type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger';

const tones: Record<Tone, string> = {
  neutral: 'border-border bg-surface-2/60 text-muted',
  accent: 'border-accent/25 bg-accent/10 text-accent',
  ok: 'border-ok/25 bg-ok/10 text-ok',
  warn: 'border-warn/25 bg-warn/10 text-warn',
  danger: 'border-danger/25 bg-danger/10 text-danger',
};

const dotTones: Record<Tone, string> = {
  neutral: 'bg-muted/60',
  accent: 'bg-accent shadow-[0_0_6px_var(--color-accent)]',
  ok: 'bg-ok shadow-[0_0_6px_var(--color-ok)]',
  warn: 'bg-warn shadow-[0_0_6px_var(--color-warn)]',
  danger: 'bg-danger shadow-[0_0_6px_var(--color-danger)]',
};

/** A small glowing "star" in a status color. */
export function StatusDot({ tone, className = '' }: { tone: Tone; className?: string }) {
  return (
    <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${dotTones[tone]} ${className}`} />
  );
}

/** Small colored label with a status dot, e.g. a status or priority. */
export function Badge({
  children,
  tone = 'neutral',
  dot = true,
}: {
  children: ReactNode;
  tone?: Tone;
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone]}`}
    >
      {dot ? <StatusDot tone={tone} /> : null}
      {children}
    </span>
  );
}

/** Page title block: optional line above, title, subtitle, and actions on the right. */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-2 text-sm text-muted">{eyebrow}</div> : null}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle ? <div className="mt-1.5 text-sm text-muted">{subtitle}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Initials in a gradient circle (Orbit doesn't store profile photos). */
export function Avatar({
  name,
  className = 'size-8 text-xs',
}: {
  name: string;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-linear-to-br from-accent to-accent-2 font-semibold text-accent-ink ${className}`}
    >
      {initials || '?'}
    </span>
  );
}

/** Circular progress, drawn as an orbit that fills up. */
export function ProgressRing({
  value,
  size = 44,
  label,
}: {
  value: number;
  size?: number;
  label: string;
}) {
  const r = 18;
  const c = 2 * Math.PI * r;
  const pct = Math.round(Math.max(0, Math.min(100, value)));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--color-border)" strokeWidth="3" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="var(--color-ok)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="text-[11px] font-semibold tabular-nums">{pct}%</span>
    </span>
  );
}

/** A friendly empty state with a small orbit illustration. */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="glass flex animate-rise flex-col items-center rounded-2xl border-dashed px-6 py-12 text-center">
      <svg viewBox="0 0 80 80" className="size-16" aria-hidden="true">
        <circle
          cx="40"
          cy="40"
          r="30"
          fill="none"
          stroke="var(--color-border)"
          strokeDasharray="3 5"
        />
        <circle cx="40" cy="40" r="10" fill="var(--color-accent)" opacity="0.85" />
        <circle cx="70" cy="40" r="3.5" fill="var(--color-accent-2)" />
      </svg>
      <h2 className="mt-4 text-lg font-semibold">{title}</h2>
      {children ? <div className="mt-1 max-w-sm text-sm text-muted">{children}</div> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Segmented control used for the project view tabs. */
const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
const panelId = (prefix: string) => `${prefix}-panel`;

/** The element showing the selected tab's content. `idPrefix` must match its `Tabs`. */
export function TabPanel({
  idPrefix,
  value,
  children,
}: {
  idPrefix: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={panelId(idPrefix)}
      aria-labelledby={tabId(idPrefix, value)}
      className="space-y-6"
    >
      {children}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  idPrefix,
}: {
  label: string;
  items: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  /** Links the tabs to their `TabPanel`. */
  idPrefix: string;
}) {
  // One Tab stop for the whole list; the arrow keys (and Home/End) pick a tab, which is
  // shown straight away (WAI-ARIA "tabs with automatic activation").
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((item) => item.id === value);
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % items.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : null;
    const target = next === null ? undefined : items[next];
    if (!target) return;
    e.preventDefault();
    onChange(target.id);
    e.currentTarget
      .querySelector<HTMLElement>(`#${CSS.escape(tabId(idPrefix, target.id))}`)
      ?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="glass inline-flex max-w-full gap-1 overflow-x-auto rounded-xl p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => (
        <button
          key={item.id}
          id={tabId(idPrefix, item.id)}
          role="tab"
          type="button"
          aria-selected={value === item.id}
          aria-controls={panelId(idPrefix)}
          tabIndex={value === item.id ? 0 : -1}
          onClick={() => onChange(item.id)}
          className={`rounded-lg px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-accent ${
            value === item.id
              ? 'bg-accent/15 text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--color-accent)_35%,transparent)]'
              : 'text-muted hover:text-ink'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
