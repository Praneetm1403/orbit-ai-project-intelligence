import { useEffect, useState } from 'react';

/**
 * The landing page's "product in five seconds": a small dependency graph in which one task
 * slips and the delay ripples down the critical path, ending in a risk finding. It loops.
 * Purely decorative (aria-hidden); the same story is told in text beside it.
 */

type State = 'todo' | 'progress' | 'done' | 'late' | 'risk';

const W = 124;
const H = 46;

const NODES = {
  auth: { x: 12, y: 36, title: 'Auth API' },
  cms: { x: 12, y: 196, title: 'Content CMS' },
  pay: { x: 152, y: 36, title: 'Payments' },
  mkt: { x: 152, y: 196, title: 'Marketing site' },
  test: { x: 292, y: 116, title: 'Release testing' },
  launch: { x: 432, y: 116, title: 'Launch ◆' },
} as const;
type NodeId = keyof typeof NODES;

const EDGES: [NodeId, NodeId][] = [
  ['auth', 'pay'],
  ['cms', 'pay'],
  ['cms', 'mkt'],
  ['pay', 'test'],
  ['mkt', 'test'],
  ['test', 'launch'],
];

/** Steps of the story; the last two hold the final frame before it starts again. */
const STEPS = 8;
const STEP_MS = 1400;

function stateOf(id: NodeId, step: number): State {
  switch (id) {
    case 'cms':
      return 'done';
    case 'mkt':
      return 'progress';
    case 'auth':
      return step >= 2 ? 'late' : step >= 1 ? 'progress' : 'todo';
    case 'pay':
      return step >= 3 ? 'risk' : 'todo';
    case 'test':
      return step >= 4 ? 'risk' : 'todo';
    case 'launch':
      return step >= 5 ? 'risk' : 'todo';
  }
}

/** Edges on the slipping path light up as the delay reaches them. */
function isHot(from: NodeId, to: NodeId, step: number): boolean {
  return (
    (from === 'auth' && to === 'pay' && step >= 3) ||
    (from === 'pay' && to === 'test' && step >= 4) ||
    (from === 'test' && to === 'launch' && step >= 5)
  );
}

const COLOR: Record<State, string> = {
  todo: 'var(--color-border)',
  progress: 'var(--color-accent)',
  done: 'var(--color-ok)',
  late: 'var(--color-danger)',
  risk: 'var(--color-warn)',
};
const LABEL: Record<State, string> = {
  todo: 'To do',
  progress: 'In progress',
  done: 'Done',
  late: 'Delayed +3d',
  risk: 'Projected late',
};

function usePrefersReducedMotion(): boolean {
  const [reduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  return reduced;
}

export function HeroDemo() {
  const reduced = usePrefersReducedMotion();
  // One ever-increasing tick: the step within the story, and which loop we're on (used as a
  // key so the draw-in animation replays each time the story restarts).
  const [tick, setTick] = useState(reduced ? 6 : 0);
  const step = tick % STEPS;
  const cycle = Math.floor(tick / STEPS);

  useEffect(() => {
    if (reduced) return;
    const timer = setInterval(() => setTick((t) => t + 1), STEP_MS);
    return () => clearInterval(timer);
  }, [reduced]);

  const showRisk = step >= 5;

  return (
    <div
      aria-hidden="true"
      className="glass relative rounded-2xl p-3 shadow-2xl shadow-black/30 sm:p-4"
    >
      {/* Window chrome */}
      <div className="flex items-center gap-2 px-1 pb-3">
        <span className="size-2.5 rounded-full bg-danger/70" />
        <span className="size-2.5 rounded-full bg-warn/70" />
        <span className="size-2.5 rounded-full bg-ok/70" />
        <span className="ml-3 truncate text-xs text-muted">
          Subscription platform launch · Graph
        </span>
      </div>

      <div className="rounded-xl border border-border bg-canvas/60 p-2">
        <svg key={cycle} viewBox="0 0 568 278" className="block w-full">
          <defs>
            <marker
              id="hd-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 0 L10 5 L0 10 z" fill="var(--color-muted)" />
            </marker>
            <marker
              id="hd-arrow-hot"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M0 0 L10 5 L0 10 z" fill="var(--color-danger)" />
            </marker>
          </defs>

          {EDGES.map(([from, to], i) => {
            const a = NODES[from];
            const b = NODES[to];
            const x1 = a.x + W;
            const y1 = a.y + H / 2;
            const x2 = b.x - 2;
            const y2 = b.y + H / 2;
            const hot = isHot(from, to, step);
            return (
              <path
                key={`${from}-${to}`}
                d={`M${x1} ${y1} C${x1 + 36} ${y1}, ${x2 - 36} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={hot ? 'var(--color-danger)' : 'var(--color-muted)'}
                strokeOpacity={hot ? 0.95 : 0.5}
                strokeWidth={hot ? 2.2 : 1.4}
                markerEnd={`url(#${hot ? 'hd-arrow-hot' : 'hd-arrow'})`}
                className="landing-draw transition-[stroke,stroke-width,stroke-opacity] duration-500"
                style={{ animationDelay: `${300 + i * 90}ms` }}
              />
            );
          })}

          {(Object.keys(NODES) as NodeId[]).map((id, i) => {
            const n = NODES[id];
            const state = stateOf(id, step);
            const color = COLOR[state];
            return (
              <g
                key={id}
                transform={`translate(${n.x} ${n.y})`}
                className="landing-pop"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <rect
                  width={W}
                  height={H}
                  rx={12}
                  fill="var(--color-surface)"
                  stroke={state === 'todo' ? 'var(--color-border)' : color}
                  strokeWidth={1.5}
                  className="transition-[stroke] duration-500"
                />
                {state === 'late' || state === 'risk' ? (
                  <rect
                    width={W}
                    height={H}
                    rx={12}
                    fill="none"
                    stroke={color}
                    strokeWidth={6}
                    strokeOpacity={0.18}
                  />
                ) : null}
                <text x={12} y={20} fontSize={14} fontWeight={600} fill="var(--color-ink)">
                  {n.title}
                </text>
                <circle
                  cx={15}
                  cy={33}
                  r={3.5}
                  fill={state === 'todo' ? 'var(--color-muted)' : color}
                />
                {state === 'late' ? (
                  <circle
                    cx={15}
                    cy={33}
                    r={3.5}
                    fill="none"
                    stroke={color}
                    className="animate-ping"
                    style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  />
                ) : null}
                <text
                  x={24}
                  y={37}
                  fontSize={11.5}
                  fill={state === 'todo' ? 'var(--color-muted)' : color}
                  className="transition-[fill] duration-500"
                >
                  {LABEL[state]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* The finding. Always rendered so the card's height never jumps. */}
      <div
        className={`mt-3 rounded-xl border border-warn/30 bg-warn/10 p-3.5 transition-[opacity,transform] duration-500 ${
          showRisk ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
        }`}
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-warn">
          <span className="size-2 rounded-full bg-warn shadow-[0_0_8px_var(--color-warn)]" />
          Launch projected 3 days late
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span>Why:</span>
          {['Auth API +3d', 'Payments', 'Release testing', 'Launch'].map((label, i) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              {i > 0 ? <span className="text-muted/60">→</span> : null}
              <span className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-ink">
                {label}
              </span>
            </span>
          ))}
          <span className="ml-auto hidden sm:inline">Certainty: high</span>
        </div>
      </div>
    </div>
  );
}
