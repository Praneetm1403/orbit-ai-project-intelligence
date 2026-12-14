/*
 * API latency benchmark (docs/benchmarks.md). Runs against a running Orbit server with the
 * demo data and the demo AI, e.g. the end-to-end setup:
 *
 *   npm run build
 *   npm run bench:api            starts nothing: point it at a server with BENCH_URL
 *
 * It signs in as the demo owner, then times each endpoint: a warm-up, then N sequential
 * requests (latency as one user sees it), then the same reads with 10 requests in flight at
 * once (how it holds up under a little load). It also builds a 500-task project through the
 * API, timing every write, and then times the risk analysis on it.
 *
 * Writes a summary to stdout, and the raw numbers to benchmarks/results/api.local.json
 * (not committed).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BENCH_URL ?? 'http://localhost:3200';
const EMAIL = 'olivia@acme.test';
const PASSWORD = process.env.SEED_PASSWORD ?? 'orbit-demo-password'; // local demo account
const SLUG = 'acme-demo';
const today = new Date().toISOString().slice(0, 10);

let cookie = '';

async function call(method: string, url: string, body?: unknown): Promise<unknown> {
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: {
      Accept: 'application/json',
      // BENCH_IDENTITY=1 asks for uncompressed responses, to measure what compression costs.
      ...(process.env.BENCH_IDENTITY ? { 'Accept-Encoding': 'identity' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0] ?? '';
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${text.slice(0, 200)}`);
  return text ? (JSON.parse(text) as unknown) : undefined;
}

async function timed(fn: () => Promise<unknown>): Promise<number> {
  const t0 = performance.now();
  await fn();
  return performance.now() - t0;
}

type Stats = { n: number; p50: number; p95: number; p99: number; max: number };

function stats(samples: number[]): Stats {
  const s = [...samples].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    n: s.length,
    p50: r(at(0.5)),
    p95: r(at(0.95)),
    p99: r(at(0.99)),
    max: r(s.at(-1) ?? NaN),
  };
}

async function sequential(n: number, fn: () => Promise<unknown>, warmup = 10): Promise<Stats> {
  for (let i = 0; i < warmup; i++) await fn();
  const samples: number[] = [];
  for (let i = 0; i < n; i++) samples.push(await timed(fn));
  return stats(samples);
}

async function concurrent(n: number, inFlight: number, fn: () => Promise<unknown>): Promise<Stats> {
  const samples: number[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: inFlight }, async () => {
      while (next < n) {
        next++;
        samples.push(await timed(fn));
      }
    }),
  );
  return stats(samples);
}

const results: Record<string, Stats> = {};
const say = (text: string) => process.stdout.write(`${text}\n`);
function record(name: string, s: Stats) {
  results[name] = s;
  say(
    `| ${name.padEnd(44)} | ${String(s.n).padStart(4)} | ${s.p50.toFixed(1).padStart(7)} | ${s.p95.toFixed(1).padStart(7)} | ${s.p99.toFixed(1).padStart(7)} | ${s.max.toFixed(1).padStart(7)} |`,
  );
}

async function main() {
  say(`Orbit API benchmark against ${BASE}, ${new Date().toISOString()}`);
  say('| Request | n | p50 ms | p95 ms | p99 ms | max ms |');
  say('| --- | ---: | ---: | ---: | ---: | ---: |');

  // Sign-in is deliberately slow: argon2id password hashing.
  record(
    'POST /auth/login (argon2id)',
    await sequential(
      20,
      () => call('POST', '/auth/login', { email: EMAIL, password: PASSWORD }),
      2,
    ),
  );

  const { projects } = (await call('GET', `/orgs/${SLUG}/projects`)) as {
    projects: { id: string; name: string }[];
  };
  const late = projects.find((p) => p.name === 'Subscription platform launch');
  if (!late) throw new Error('Demo project not found: run the seed first');
  const p = `/orgs/${SLUG}/projects/${late.id}`;

  const reads: [string, string][] = [
    ['GET /auth/me', '/auth/me'],
    ['GET /orgs/:slug/projects', `/orgs/${SLUG}/projects`],
    ['GET …/projects/:id', p],
    ['GET …/tasks (15 tasks)', `${p}/tasks`],
    ['GET …/graph', `${p}/graph`],
    ['GET …/risks (engine on read)', `${p}/risks?today=${today}`],
    ['GET …/activity?limit=20', `${p}/activity?limit=20`],
  ];
  for (const [name, url] of reads) record(name, await sequential(200, () => call('GET', url)));
  for (const [name, url] of reads.filter(([n]) => /tasks|risks/.test(n))) {
    record(`${name}, 10 in flight`, await concurrent(500, 10, () => call('GET', url)));
  }

  // AI endpoints with the demo AI: Orbit's own overhead (snapshot, validation, logging).
  record(
    'POST …/risks/explanation (demo AI)',
    await sequential(30, () => call('POST', `${p}/risks/explanation?today=${today}`), 3),
  );
  record(
    'POST …/proposals/suggest (demo AI)',
    await sequential(30, () => call('POST', `${p}/proposals/suggest?today=${today}`), 3),
  );

  // A bigger project, built through the API: 500 tasks, each waiting for the one before
  // (and every fifth also for the one five back), so the forecast has a real graph to walk.
  const created = (await call('POST', `/orgs/${SLUG}/projects`, {
    name: `Benchmark ${Date.now()}`,
    status: 'ACTIVE',
    startDate: today,
  })) as { project: { id: string } };
  const big = `/orgs/${SLUG}/projects/${created.project.id}`;
  const ids: string[] = [];
  const taskWrites: number[] = [];
  for (let i = 0; i < 500; i++) {
    taskWrites.push(
      await timed(async () => {
        const r = (await call('POST', `${big}/tasks`, {
          title: `Task ${i + 1}`,
          estimatedDays: 1 + (i % 5),
        })) as {
          task: { id: string };
        };
        ids.push(r.task.id);
      }),
    );
  }
  record('POST …/tasks', stats(taskWrites));
  const depWrites: number[] = [];
  for (let i = 1; i < ids.length; i++) {
    const before = [ids[i - 1], ...(i % 5 === 0 && i >= 5 ? [ids[i - 5]] : [])];
    for (const pred of before) {
      depWrites.push(
        await timed(() =>
          call('POST', `${big}/dependencies`, { predecessorId: pred, successorId: ids[i] }),
        ),
      );
    }
  }
  record('POST …/dependencies (with cycle check)', stats(depWrites));
  record('GET …/tasks (500 tasks)', await sequential(50, () => call('GET', `${big}/tasks`)));
  record(
    'GET …/risks (500 tasks, ~600 links)',
    await sequential(50, () => call('GET', `${big}/risks?today=${today}`)),
  );
  await call('DELETE', big);

  const environment = {
    node: process.version,
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: os.cpus()[0]?.model.trim(),
    cores: os.cpus().length,
    memoryGb: Math.round(os.totalmem() / 2 ** 30),
    target: BASE,
  };
  say(`\nEnvironment: ${JSON.stringify(environment)}`);
  const dir = path.join(import.meta.dirname, 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'api.local.json'),
    JSON.stringify({ at: new Date().toISOString(), environment, results }, null, 2),
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
