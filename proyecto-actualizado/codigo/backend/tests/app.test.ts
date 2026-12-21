import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorResponseSchema, healthResponseSchema } from '@micros/shared';
import { messages } from '../src/lib/errors';
import { fakeServices, memoryLogger, testApp, testConfig } from './helpers/app';

describe('GET /api/v1/health', () => {
  it('[RNF-16] answers 200 when the API and the database are up', async () => {
    const response = await request(testApp()).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(response.body)).toEqual({ status: 'ok', database: 'up' });
  });

  it('[RNF-16] answers 503 when the database is down', async () => {
    const services = fakeServices({ health: { check: async () => ({ status: 'degraded', database: 'down' }) } });
    const response = await request(testApp({ services })).get('/api/v1/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'degraded', database: 'down' });
  });
});

describe('app', () => {
  it('[UX-09] answers an unknown route under /api/v1 with 404 in the doc 8 format', async () => {
    const response = await request(testApp()).get('/api/v1/nothing');

    expect(response.status).toBe(404);
    expect(errorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'NOT_FOUND', message: messages.notFound },
    });
  });

  it('[RNF-11] sends the security headers and hides the framework', async () => {
    const response = await request(testApp()).get('/api/v1/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['content-security-policy']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('gives every response a request id, and keeps a valid one sent by the client', async () => {
    const generated = await request(testApp()).get('/api/v1/health');
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const kept = await request(testApp()).get('/api/v1/health').set('x-request-id', 'proxy-1234abcd');
    expect(kept.headers['x-request-id']).toBe('proxy-1234abcd');

    const replaced = await request(testApp()).get('/api/v1/health').set('x-request-id', 'bad id <script>');
    expect(replaced.headers['x-request-id']).not.toBe('bad id <script>');
  });

  it('[RNF-10] logs each request without the query, the body or personal data', async () => {
    const { logger, lines } = memoryLogger();
    await request(testApp({ logger }))
      .post('/api/v1/health?email=ana@test.local')
      .send({ email: 'ana@test.local', password: 'secreto' });

    const line = lines.find((entry) => entry.msg === 'request');
    expect(line).toMatchObject({ method: 'POST', path: '/api/v1/health', status: 404 });
    expect(line?.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(lines)).not.toMatch(/ana@test|secreto/);
  });

  it('[RNF-10] redacts personal data logged by hand', () => {
    const { logger, lines } = memoryLogger();
    logger.info({ user: { email: 'ana@test.local', phone: '099', password: 'x', id: 4 } }, 'manual');

    expect(lines[0]?.user).toEqual({ email: '[redacted]', phone: '[redacted]', password: '[redacted]', id: 4 });
  });

  it('[RNF-11] accepts any origin in development', async () => {
    const config = testConfig({ NODE_ENV: 'development' });
    const response = await request(testApp({ config })).get('/api/v1/health').set('Origin', 'http://elsewhere.test');

    expect(response.headers['access-control-allow-origin']).toBe('http://elsewhere.test');
  });

  it('[RNF-11] outside development, accepts only the frontend origin', async () => {
    const config = testConfig({ FRONTEND_URL: 'https://panel.micros.test' });
    const app = testApp({ config });

    const allowed = await request(app).get('/api/v1/health').set('Origin', 'https://panel.micros.test');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://panel.micros.test');

    const other = await request(app).get('/api/v1/health').set('Origin', 'https://evil.test');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves the OpenAPI document outside production', async () => {
    const app = testApp();
    const json = await request(app).get('/api/v1/docs/openapi.json');

    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe('3.1.0');
    expect(json.body.paths['/health'].get.responses['200'].content['application/json'].schema).toEqual({
      $ref: '#/components/schemas/HealthResponse',
    });
    expect(json.body.components.schemas.ErrorResponse).toBeDefined();

    const page = await request(app).get('/api/v1/docs/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('swagger-ui');
  });

  it('does not serve the documentation in production', async () => {
    const config = testConfig({
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://micros.test',
      SMTP_HOST: 'smtp.test',
      OSRM_URL: 'https://osrm.test',
    });
    const response = await request(testApp({ config })).get('/api/v1/docs/openapi.json');

    expect(response.status).toBe(404);
  });
});
