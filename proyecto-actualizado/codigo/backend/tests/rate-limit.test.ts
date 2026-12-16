import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { createRateLimiter, createRateLimiters } from '../src/middleware/rate-limit';
import { testApp, testConfig } from './helpers/app';

describe('rate limiter', () => {
  it('[A-11] answers 429 TOO_MANY_REQUESTS with the doc 8 format after the limit', async () => {
    const app = express();
    app.use(createRateLimiter({ windowMs: 60_000, max: 2 }));
    app.get('/login', (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).get('/login').expect(200);
    const second = await request(app).get('/login').expect(200);
    expect(second.headers.ratelimit).toBeDefined();
    const third = await request(app).get('/login');

    expect(third.status).toBe(429);
    expect(third.body).toEqual({ error: { code: 'TOO_MANY_REQUESTS', message: messages.tooManyRequests } });
  });

  it('builds a general and a strict limiter from the configuration', () => {
    const limiters = createRateLimiters(testConfig());
    expect(typeof limiters.general).toBe('function');
    expect(typeof limiters.strict).toBe('function');
  });

  it('applies the general limiter to the whole API', async () => {
    const config = testConfig({ RATE_LIMIT_MAX: '1' });
    const app = testApp({ config });

    await request(app).get('/api/v1/health').expect(200);
    await request(app).get('/api/v1/health').expect(429);
  });
});
