/*
 * Page-load benchmark (docs/benchmarks.md): a real Chromium, cold cache, against a running
 * production build (same setup as benchmarks/api.ts). Each page is loaded 5 times on the
 * machine's own connection and 5 times on a throttled connection (150 ms latency,
 * 1.6 Mbit/s down: roughly a slow 4G phone), and the median is reported.
 *
 *   npm run bench:pages
 */
import { chromium, type Page } from '@playwright/test';

const BASE = process.env.BENCH_URL ?? 'http://localhost:3200';
const RUNS = 5;
const say = (text: string) => process.stdout.write(`${text}\n`);

type Metrics = { ttfb: number; dcl: number; load: number; lcp: number; kb: number };

async function measure(page: Page, url: string, ready: () => Promise<unknown>): Promise<Metrics> {
  await page.goto(url, { waitUntil: 'load' });
  await ready();
  await page.waitForTimeout(300); // let the last paint be recorded
  return page.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const lcp = await new Promise<number>((resolve) => {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        resolve(entries.at(-1)?.startTime ?? NaN);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      setTimeout(() => resolve(NaN), 1000);
    });
    const bytes = performance
      .getEntriesByType('resource')
      .reduce((sum, r) => sum + (r as PerformanceResourceTiming).transferSize, nav.transferSize);
    return {
      ttfb: nav.responseStart,
      dcl: nav.domContentLoadedEventEnd,
      load: nav.loadEventEnd,
      lcp,
      kb: bytes / 1024,
    };
  });
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? NaN;
};

async function main() {
  const browser = await chromium.launch();
  say(`Orbit page-load benchmark against ${BASE}, ${new Date().toISOString()}, median of ${RUNS}`);
  say('| Page | Network | TTFB ms | DOM ready ms | Load ms | LCP ms | Transferred kB |');
  say('| --- | --- | ---: | ---: | ---: | ---: | ---: |');

  for (const throttled of [false, true]) {
    const pages: [string, string, (p: Page) => Promise<unknown>, boolean][] = [
      [
        'Landing page',
        '/welcome',
        (p) => p.getByRole('heading', { level: 1 }).first().waitFor(),
        false,
      ],
      ['Sign-in', '/login', (p) => p.getByLabel('Email').waitFor(), false],
      [
        'Project (signed in)',
        '', // filled in after sign-in
        (p) => p.getByRole('tab', { name: 'Board' }).waitFor(),
        true,
      ],
    ];
    for (const [name, path, ready, signedIn] of pages) {
      const runs: Metrics[] = [];
      for (let i = 0; i < RUNS; i++) {
        const context = await browser.newContext(); // fresh cache and cookies every run
        const page = await context.newPage();
        let url = `${BASE}${path}`;
        if (signedIn) {
          await page.goto(`${BASE}/login`);
          await page.getByLabel('Email').fill('olivia@acme.test');
          await page
            .getByLabel('Password')
            .fill(process.env.SEED_PASSWORD ?? 'orbit-demo-password');
          await page.getByRole('button', { name: 'Sign in' }).click();
          await page
            .getByRole('link', { name: /Subscription platform launch/ })
            .first()
            .click();
          await page.getByRole('tab', { name: 'Board' }).waitFor();
          url = page.url(); // then a fresh load of it: signed in, but with the cache disabled
        }
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        if (throttled) {
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 150,
            downloadThroughput: (1.6 * 1024 * 1024) / 8,
            uploadThroughput: (750 * 1024) / 8,
          });
        }
        runs.push(await measure(page, url, () => ready(page)));
        await context.close();
      }
      const m = (k: keyof Metrics) => median(runs.map((r) => r[k])).toFixed(0);
      say(
        `| ${name} | ${throttled ? 'throttled (150 ms, 1.6 Mbit/s)' : 'local'} | ${m('ttfb')} | ${m('dcl')} | ${m('load')} | ${m('lcp')} | ${m('kb')} |`,
      );
    }
  }
  await browser.close();
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
