import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { apiErrorBodySchema, readinessResponseSchema } from '@orbit/shared';
import { createApp } from './app';
import type { Db } from './lib/db';
import { testConfig, testLogger } from './test/helpers';

/**
 * Unit tests for the HTTP shell: no real database. The database is replaced by a tiny fake
 * that only implements what the health check calls. The cast is confined to tests.
 */
function fakeDb(behavior: 'up' | 'down'): Db {
  const fake = {
    $queryRaw: () =>
      behavior === 'up'
        ? Promise.resolve([{ '?column?': 1 }])
        : Promise.reject(new Error('ECONNREFUSED')),
  };
  return fake as unknown as Db;
}

const appWith = (db: 'up' | 'down') =>
  createApp({ config: testConfig(), db: fakeDb(db), logger: testLogger });

describe('health endpoints', () => {
  it('GET /api/health/live is 200 even when the database is down', async () => {
    const res = await request(appWith('down')).get('/api/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready is 200 when the database responds', async () => {
    const res = await request(appWith('up')).get('/api/health/ready');
    expect(res.status).toBe(200);
    expect(readinessResponseSchema.parse(res.body)).toEqual({
      status: 'ok',
      checks: { database: 'ok' },
    });
  });

  it('GET /api/health/ready is 503 when the database is unreachable', async () => {
    const res = await request(appWith('down')).get('/api/health/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unavailable', checks: { database: 'unavailable' } });
  });
});

describe('error format', () => {
  it('returns ROUTE_NOT_FOUND in the standard error shape for unknown API routes', async () => {
    const res = await request(appWith('up')).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    const body = apiErrorBodySchema.parse(res.body);
    expect(body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns INVALID_JSON for a malformed request body', async () => {
    const res = await request(appWith('up'))
      .post('/api/health/live')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');
    expect(res.status).toBe(400);
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('INVALID_JSON');
  });

  it('returns PAYLOAD_TOO_LARGE for bodies over the limit', async () => {
    const res = await request(appWith('up'))
      .post('/api/health/live')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(200 * 1024) }));
    expect(res.status).toBe(413);
    expect(apiErrorBodySchema.parse(res.body).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('does not advertise Express in response headers', async () => {
    const res = await request(appWith('up')).get('/api/health/live');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('request ids', () => {
  it('generates a request id when none is supplied', async () => {
    const res = await request(appWith('up')).get('/api/health/live');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a safe incoming X-Request-Id', async () => {
    const res = await request(appWith('up'))
      .get('/api/health/live')
      .set('X-Request-Id', 'trace-abc-12345');
    expect(res.headers['x-request-id']).toBe('trace-abc-12345');
  });

  it('replaces an unsafe incoming X-Request-Id', async () => {
    const res = await request(appWith('up'))
      .get('/api/health/live')
      .set('X-Request-Id', 'bad id with spaces <script>');
    expect(res.headers['x-request-id']).not.toContain(' ');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
