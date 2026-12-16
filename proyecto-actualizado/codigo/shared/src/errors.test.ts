import { describe, expect, it } from 'vitest';
import { errorResponseSchema } from './errors';

describe('errorResponseSchema', () => {
  it('[UX-09] accepts an error with a message and the fields to fix', () => {
    const body = { error: { code: 'VALIDATION_ERROR', message: 'Revisá los datos.', fields: { email: 'Falta.' } } };
    expect(errorResponseSchema.parse(body)).toEqual(body);
  });

  it('rejects an error without a message', () => {
    expect(errorResponseSchema.safeParse({ error: { code: 'NOT_FOUND' } }).success).toBe(false);
  });
});
