import { describe, expect, it } from 'vitest';
import { adminCompanyListQuerySchema } from './companies';

describe('admin company list (P-03)', () => {
  it('[P-03] filters by status and by membership, both optional', () => {
    expect(adminCompanyListQuerySchema.parse({})).toEqual({});
    expect(adminCompanyListQuerySchema.parse({ status: 'TRIAL', membership: 'OVERDUE' })).toEqual({
      status: 'TRIAL',
      membership: 'OVERDUE',
    });
    expect(adminCompanyListQuerySchema.safeParse({ status: 'trial' }).error?.issues.map((one) => one.message)).toEqual([
      'Elegí un estado de empresa.',
    ]);
    expect(
      adminCompanyListQuerySchema.safeParse({ membership: 'LATE' }).error?.issues.map((one) => one.message),
    ).toEqual(['Elegí al día o vencida.']);
  });
});
