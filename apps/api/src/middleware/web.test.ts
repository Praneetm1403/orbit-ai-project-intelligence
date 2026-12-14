import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Db } from '../lib/db';
import { testConfig, testLogger } from '../test/helpers';

/** A tiny stand-in for apps/web/dist. */
let webDir: string;
beforeAll(() => {
  webDir = mkdtempSync(path.join(tmpdir(), 'orbit-web-'));
  mkdirSync(path.join(webDir, 'assets'));
  writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>Orbit</title>');
  writeFileSync(path.join(webDir, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(path.join(webDir, 'assets', 'vendor-def456.js'), 'const x = 1; '.repeat(500));
  writeFileSync(path.join(webDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
});
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

const fakeDb = { $queryRaw: () => Promise.resolve([{ ok: 1 }]) } as unknown as Db;
const app = (production = true) =>
  createApp({
    config: testConfig({ nodeEnv: production ? 'production' : 'test' }),
    db: fakeDb,
    logger: testLogger,
    webDir,
  });

describe('serving the web app (production)', () => {
  it('serves index.html for deep links, never cached', async () => {
    const res = await request(app()).get('/w/acme/projects/123').set('Accept', 'text/html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Orbit</title>');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('caches hashed assets forever', async () => {
    const res = await request(app()).get('/assets/index-abc123.js');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('compresses code files for browsers that accept gzip', async () => {
    const res = await request(app()).get('/assets/vendor-def456.js').set('Accept-Encoding', 'gzip');
    expect(res.status).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  it('answers a missing asset with 404, not index.html', async () => {
    const res = await request(app()).get('/assets/index-old.js');
    expect(res.status).toBe(404);
    expect(res.text).not.toContain('<title>');
  });

  it('serves other public files', async () => {
    const res = await request(app()).get('/favicon.svg');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
  });

  it('leaves /api alone: unknown API routes are JSON 404s', async () => {
    const res = await request(app()).get('/api/nope').set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('refuses to start without a build', () => {
    expect(() =>
      createApp({
        config: testConfig(),
        db: fakeDb,
        logger: testLogger,
        webDir: path.join(webDir, 'missing'),
      }),
    ).toThrow(/web build was not found/);
  });
});

describe('security headers', () => {
  it('sends a strict Content Security Policy and anti-framing headers', async () => {
    const res = await request(app()).get('/').set('Accept', 'text/html');
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sends HSTS in production only', async () => {
    const prod = await request(app(true)).get('/api/health/live');
    expect(prod.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    const dev = await request(app(false)).get('/api/health/live');
    expect(dev.headers['strict-transport-security']).toBeUndefined();
    expect(dev.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
  });
});
