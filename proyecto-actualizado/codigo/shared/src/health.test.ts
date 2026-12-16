import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './health';

describe('healthResponseSchema', () => {
  it('accepts a healthy and a degraded response', () => {
    expect(healthResponseSchema.parse({ status: 'ok', database: 'up' })).toEqual({ status: 'ok', database: 'up' });
    expect(healthResponseSchema.safeParse({ status: 'degraded', database: 'down' }).success).toBe(true);
  });

  it('rejects an unknown status', () => {
    expect(healthResponseSchema.safeParse({ status: 'down', database: 'up' }).success).toBe(false);
  });
});
