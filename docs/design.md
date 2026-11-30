# Design system

Orbit's look is "deep space": the app is a sky, projects are planets, tasks orbit them. The
theme follows the OS: **deep space** in dark mode, **dawn sky** in light mode. The goal is calm and
spacious, with motion that helps rather than decorates.

## Principles

1. **One brand color.** Nebula violet (`accent`), with starlight blue (`accent-2`) used only in
   gradients. Status colors (`ok`, `warn`, `danger`) are reserved for meaning.
2. **Space, not boxes.** Content sits on translucent "glass" panels (`.glass`) over the sky, with
   generous padding and one consistent radius family (`rounded-lg` controls, `rounded-xl` cards
   inside panels, `rounded-2xl` panels).
3. **Quiet motion.** Content rises in (`animate-rise`, 320 ms), dialogs pop (`animate-pop`),
   cards lift slightly on hover. Everything turns off under `prefers-reduced-motion`.
4. **Readable first.** Body text is Inter; headings are Space Grotesk. Text colors are `ink`
   (strong) and `muted` (quiet); both meet contrast on every surface.

## Tokens (`apps/web/src/index.css`)

| Token            | Use                                 | Dark      | Light     |
| ---------------- | ----------------------------------- | --------- | --------- |
| `canvas`         | Page background (the sky)           | `#05070f` | `#f4f5fb` |
| `surface`        | Panels, cards, dialogs              | `#0c1022` | `#ffffff` |
| `surface-2`      | Inputs, raised areas inside a panel | `#12172e` | `#f1f2f9` |
| `border`         | Hairlines                           | `#1e2544` | `#e1e3ef` |
| `ink`            | Main text                           | `#e9ebf8` | `#141731` |
| `muted`          | Secondary text                      | `#8f95b8` | `#5d6286` |
| `accent`         | Brand, focus, active state          | `#9d8cff` | `#5b4bea` |
| `accent-2`       | Gradient partner only               | `#6aa6ff` | `#3d7bf2` |
| `ok/warn/danger` | Done / at risk / blocked, errors    |           |           |

Components use these names (`bg-surface`, `text-muted`, …), never raw colors, so a palette change
is one edit.

## Building blocks (`apps/web/src/components`)

- `ui.tsx`: `Button`, `Field`, `SelectField`, `TextAreaField`, `inputClass`, `Card`, `Badge`
  (with a status dot), `StatusDot`, `PageHeader`, `Avatar` (initials), `ProgressRing`,
  `EmptyState`, `Tabs`, `Spinner` (a moon orbiting a planet), `Alert`.
- `Logo.tsx`: `LogoMark`/`Logo` (planet with a ring and a moon) and `OrbitSystem`, the
  animated illustration on the sign-in and 404 pages.
- `Modal.tsx`, `ConfirmDialog.tsx`: native `<dialog>`, blurred backdrop.

## The sky

`body::before` paints two soft nebula glows; in dark mode `body::after` adds a starfield made of
radial gradients, each layer repeating at a different size so no grid shows. No images, so
nothing extra to download.

## Graph view

Task nodes are surfaces with a status-colored border (in-progress and blocked ones glow). The
canvas re-fits whenever it's resized. The mouse wheel scrolls the page rather than zooming the
graph; zoom with pinch or the +/- buttons.

## Landing page (`apps/web/src/features/landing`)

Signed-out visitors at `/` see the landing page; signed-in users go straight to their workspace.
It's also at `/welcome` for everyone (the sign-in pages' logo links there).

1. **Hero:** the promise ("Know what will slip before it does"), sign-up and "how it works"
   buttons, and `HeroDemo`: a small graph in which _Auth API_ slips and the delay ripples along
   the critical path to the launch, ending in a risk card that shows why. It loops every ~11 s
   and shows the final frame without motion under `prefers-reduced-motion`.
2. **Horizon:** a glowing curve, like a planet's edge, marking the start of the story.
3. **Principles, Features, How it works, AI you can check, final call to action, footer.**
   Sections fade up as they scroll into view (`Reveal`, an `IntersectionObserver`).

The copy describes the finished MVP from `docs/prd.md`, including the risk engine (M5), the AI
planner and explanations (M6) and proposals (M7). Every claim must be true by the time the site
is deployed (M8).
