import { describe, expect, it } from 'vitest';
import {
  forgotPasswordRequestSchema,
  loginRequestSchema,
  PASSWORD_MIN_LENGTH,
  registerRequestSchema,
  resetPasswordRequestSchema,
} from './auth';

const valid = {
  firstName: ' Ana ',
  lastName: 'Pérez',
  phone: '+598 99 123 456',
  email: ' ANA@Test.Local ',
  password: 'clave-segura',
};

describe('auth schemas', () => {
  it('[RN-74] normalizes the email and trims the names', () => {
    expect(registerRequestSchema.parse(valid)).toMatchObject({ firstName: 'Ana', email: 'ana@test.local' });
    expect(loginRequestSchema.parse({ email: 'X@Y.COM', password: 'a' }).email).toBe('x@y.com');
    expect(forgotPasswordRequestSchema.parse({ email: 'x@y.com' })).toEqual({ email: 'x@y.com' });
  });

  it('[UX-09] explains in simple words what to fix', () => {
    const result = registerRequestSchema.safeParse({ ...valid, lastName: '', phone: 'abc', email: 'x', password: 'a' });
    expect(result.success).toBe(false);
    const messages = result.error!.issues.map((issue) => issue.message);
    expect(messages).toContain('Escribí tu apellido.');
    expect(messages).toContain(`La contraseña tiene que tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  });

  it('rejects fields that are too long', () => {
    expect(registerRequestSchema.safeParse({ ...valid, firstName: 'a'.repeat(81) }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ ...valid, email: `${'a'.repeat(190)}@x.com` }).success).toBe(false);
    expect(resetPasswordRequestSchema.safeParse({ token: 't', password: 'a'.repeat(201) }).success).toBe(false);
  });
});
