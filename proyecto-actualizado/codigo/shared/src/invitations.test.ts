import { describe, expect, it } from 'vitest';
import { registerRequestSchema } from './auth';
import {
  acceptInvitationRequestSchema,
  createInvitationRequestSchema,
  invitationTokenSchema,
  listInvitationsQuerySchema,
} from './invitations';

const token = 'a'.repeat(43);

describe('invitation schemas', () => {
  it('[F-15] [E-06] the family needs a passenger; admin and driver go without one', () => {
    const base = { name: ' Marta ', mobilePhone: '099 123 456' };
    expect(createInvitationRequestSchema.parse({ ...base, role: 'GUARDIAN', passengerId: '7' })).toEqual({
      ...base,
      name: 'Marta',
      role: 'GUARDIAN',
      passengerId: '7',
    });
    expect(createInvitationRequestSchema.safeParse({ ...base, role: 'AUTHORIZED' }).success).toBe(false);
    expect(createInvitationRequestSchema.safeParse({ ...base, role: 'DRIVER', passengerId: '7' }).success).toBe(false);
    expect(createInvitationRequestSchema.parse({ ...base, role: 'ADMIN', email: 'Laura@Sur.UY' })).toMatchObject({
      email: 'laura@sur.uy',
    });
    expect(createInvitationRequestSchema.safeParse({ ...base, role: 'SYSTEM_ADMIN' }).success).toBe(false);
    expect(createInvitationRequestSchema.safeParse({ role: 'DRIVER', name: 'Juan' }).success).toBe(false);
  });

  it('[E-08] lists by status, paged', () => {
    expect(listInvitationsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(listInvitationsQuerySchema.parse({ status: 'EXPIRED', page: '2' })).toMatchObject({
      status: 'EXPIRED',
      page: 2,
    });
    expect(listInvitationsQuerySchema.safeParse({ status: 'OTHER' }).success).toBe(false);
  });

  it('[F-01] [A-05] the token goes in the accept body and, optionally, in the registration', () => {
    expect(invitationTokenSchema.safeParse('corto').success).toBe(false);
    expect(acceptInvitationRequestSchema.parse({ token })).toEqual({ token });
    const user = {
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '099 123 456',
      email: 'ana@test.local',
      password: 'clave-segura-1',
    };
    expect(registerRequestSchema.parse({ ...user, invitationToken: token })).toMatchObject({ invitationToken: token });
    expect(registerRequestSchema.parse(user)).not.toHaveProperty('invitationToken');
  });
});
