import { describe, expect, it } from 'vitest';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  updateMeRequestSchema,
} from './account';

describe('account schemas', () => {
  it('[A-09] accepts a partial change and asks for at least one field', () => {
    expect(updateMeRequestSchema.parse({ phone: ' 099 123 456 ' })).toEqual({ phone: '099 123 456' });
    expect(updateMeRequestSchema.safeParse({}).success).toBe(false);
    expect(updateMeRequestSchema.safeParse({ lastName: '' }).success).toBe(false);
  });

  it('[A-09] the current password is optional (accounts that only use Google have none)', () => {
    expect(changePasswordRequestSchema.parse({ newPassword: 'clave-nueva' })).toEqual({ newPassword: 'clave-nueva' });
    expect(deleteAccountRequestSchema.parse({})).toEqual({});
  });

  it('[A-02] describes my companies and roles', () => {
    const me = {
      id: '1',
      email: 'a@b.c',
      firstName: 'A',
      lastName: 'B',
      phone: '099',
      isSystemAdmin: false,
      hasPassword: true,
      activeCompanyId: '2',
      companies: [
        { id: '2', name: 'Transporte', status: 'ACTIVE', roles: ['ADMIN', 'GUARDIAN'], timeZone: 'America/Montevideo' },
      ],
    };
    expect(meResponseSchema.parse(me)).toEqual(me);
    expect(meResponseSchema.safeParse({ ...me, companies: [{ ...me.companies[0], roles: ['OWNER'] }] }).success).toBe(
      false,
    );
  });
});
