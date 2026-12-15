import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@micros/shared';
import { createApp } from '../src/app';

describe('GET /health', () => {
  it('responds 200 with { status: "ok" }', async () => {
    const response = await request(createApp()).get('/health');

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(response.body)).toEqual({ status: 'ok' });
  });
});
