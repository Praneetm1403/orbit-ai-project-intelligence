/*
 * Real-AI latency (docs/benchmarks.md): a few spaced-out calls through Orbit's own endpoints,
 * against a LOCAL server running with AI_PROVIDER=gemini (a free-tier key in apps/api/.env).
 * Never run this against the deployed demo, which uses the demo AI.
 *
 *   BENCH_URL=http://localhost:3400 npm run bench:ai
 *
 * Reports end-to-end time as the user waits for it, and who answered: an explanation falls
 * back to Orbit's built-in summary when Gemini fails, so "fallback" counts as a Gemini failure.
 */
const BASE = process.env.BENCH_URL ?? 'http://localhost:3400';
const SLUG = 'acme-demo';
const GAP_MS = 5000; // stay far below the free tier's per-minute limit
const say = (text: string) => process.stdout.write(`${text}\n`);
let cookie = '';

async function call(
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0] ?? '';
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : undefined };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  await call('POST', '/auth/login', {
    email: 'olivia@acme.test',
    password: process.env.SEED_PASSWORD ?? 'orbit-demo-password', // local demo account
  });
  const ai = (await call('GET', `/orgs/${SLUG}/ai`)).json as { ai: { provider: string } };
  if (ai.ai.provider !== 'gemini')
    throw new Error(`This server's AI is "${ai.ai.provider}", not gemini`);
  const { projects } = (await call('GET', `/orgs/${SLUG}/projects`)).json as {
    projects: { id: string; name: string }[];
  };
  const late = projects.find((p) => p.name === 'Subscription platform launch');
  if (!late) throw new Error('Demo project not found: run the seed first');
  const p = `/orgs/${SLUG}/projects/${late.id}`;

  const runs: { kind: string; ms: number; outcome: string }[] = [];
  const run = async (kind: string, n: number, fn: () => Promise<string>) => {
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      const outcome = await fn();
      runs.push({ kind, ms: Math.round(performance.now() - t0), outcome });
      say(`${kind} #${i + 1}: ${outcome} in ${runs.at(-1)?.ms} ms`);
      await sleep(GAP_MS);
    }
  };

  await run('explanation', 10, async () => {
    const r = await call('POST', `${p}/risks/explanation?today=${today}`);
    const provider = (r.json as { explanation?: { provider: string } }).explanation?.provider;
    return provider === 'gemini' ? 'ok' : `fallback (${provider ?? r.status})`;
  });
  await run('suggestion', 5, async () => {
    const r = await call('POST', `${p}/proposals/suggest?today=${today}`);
    return r.status === 201
      ? 'ok'
      : `error ${r.status} ${(r.json as { error?: { code: string } }).error?.code ?? ''}`;
  });
  const briefs = [
    'Launch a mobile app for booking fitness classes: accounts, class schedule, payments, push reminders, app store release.',
    'Redesign the company website: content audit, new design system, CMS migration, SEO checks, launch.',
    'Move the office to a new building: lease, floor plan, IT network, furniture, moving day, handover.',
  ];
  let b = 0;
  await run('plan', briefs.length, async () => {
    const r = await call('POST', `/orgs/${SLUG}/plans`, { brief: briefs[b++] });
    const draft = (r.json as { draft?: { id: string; plan?: { tasks: unknown[] } } }).draft;
    if (draft) await call('POST', `/orgs/${SLUG}/plans/${draft.id}/discard`);
    return r.status === 201 ? `ok, ${draft?.plan?.tasks.length ?? '?'} tasks` : `error ${r.status}`;
  });

  say('\n| Request (Gemini, free tier) | Calls | Succeeded | Median ms | Max ms |');
  say('| --- | ---: | ---: | ---: | ---: |');
  for (const kind of ['explanation', 'suggestion', 'plan']) {
    const all = runs.filter((r) => r.kind === kind);
    const ok = all
      .filter((r) => r.outcome.startsWith('ok'))
      .map((r) => r.ms)
      .sort((x, y) => x - y);
    const med = ok[Math.floor(ok.length / 2)];
    say(`| ${kind} | ${all.length} | ${ok.length} | ${med ?? '–'} | ${ok.at(-1) ?? '–'} |`);
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
