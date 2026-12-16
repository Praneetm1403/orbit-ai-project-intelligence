# Deployment

Orbit runs as **one Render web service** that serves both `/api` and the React app from one
origin (no CORS, first-party cookies), with **Neon** free Postgres. Both are free tiers.
Nothing in this setup needs a card: if either service asks for one, stop. We don't add one.

The demo deploy uses **`AI_PROVIDER=mock`**: every AI feature works through Orbit's built-in
demo AI, with no key and no cost. No AI key is ever configured on the server.

## How a release works

```
push to main → CI (lint, types, unit + integration tests, build) passes
  → Render builds: npm ci --include=dev && npm run build
  → Render starts: prisma migrate deploy (applies new migrations, if any) → node dist/server.js
  → health check GET /api/health/ready (database reachable) → traffic moves to the new version
```

All of this is in [`render.yaml`](../render.yaml) (a Render "Blueprint"). `autoDeployTrigger:
checksPass` means Render deploys `main` only after CI passes.

- **Static files:** hashed files under `/assets` are cached for a year (a release changes their
  names); `index.html` is never cached, so a release takes effect on the next page load. Deep
  links (`/w/acme/projects/…`) get `index.html` and React Router shows the page.
- **Migrations on start:** free Render instances have no pre-deploy step, so `start:prod` runs
  `prisma migrate deploy` first. It only applies committed migrations, and does nothing when
  there are none. The old version keeps serving until the new one passes its health check, so
  a migration must not break the running version (add columns before using them; drop them a
  release later).
- **Open tabs after a release:** an old page may ask for code files that no longer exist. The
  app's error screen recognises this and offers "Reload".

## Environment

| Variable             | Value                            | Where                                           |
| -------------------- | -------------------------------- | ----------------------------------------------- |
| `NODE_ENV`           | `production`                     | `render.yaml`                                   |
| `AI_PROVIDER`        | `mock`                           | `render.yaml`                                   |
| `NODE_VERSION`       | `22`                             | `render.yaml`                                   |
| `LOG_LEVEL`          | `info`                           | `render.yaml`                                   |
| `SHOW_DEMO_ACCOUNTS` | `true` (public demo only)        | `render.yaml`                                   |
| `DATABASE_URL`       | Neon's **direct** (unpooled) URL | Render dashboard only (secret, never committed) |

Production turns on: `Secure` cookies, HSTS, `upgrade-insecure-requests`, and serving the web
build (`apps/web/dist`, or `WEB_DIST_DIR` if set).

## Free-tier limits (accepted)

- **Render free** sleeps after about 15 minutes without traffic; the next visit waits roughly a
  minute while it wakes. Before a demo, open the site a minute early (risk R7 in `plan.md`).
- **Neon free** suspends the database when idle and wakes it in about a second. Storage and
  compute hours are capped; the demo uses a tiny fraction.
- One instance only, so the in-memory rate limits are exact.

## Run the production build locally

```powershell
npm run build
$env:NODE_ENV='production'; $env:PORT='3100'; node --env-file=apps/api/.env apps/api/dist/server.js
```

Then open http://localhost:3100. This is how M8 checked the Content Security Policy against
every screen (the Vite dev server doesn't send it).

## First-time setup

Done once, by the project owner, with the steps given during M8. In short:

1. Neon: create a free project (region: Singapore) and copy its **direct** connection string.
2. Render: New → Blueprint → this repository. Paste the connection string as `DATABASE_URL`.
3. After the first deploy: load the demo data with `npm run db:seed -- --allow-production`
   from your machine, with `DATABASE_URL` pointing at Neon for that one command.
