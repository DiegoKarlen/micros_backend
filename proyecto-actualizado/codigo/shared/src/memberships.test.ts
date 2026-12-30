import { describe, expect, it } from 'vitest';
import { adminMembershipListQuerySchema, recordMembershipPaymentRequestSchema } from './memberships';

const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message);

describe('memberships (P-07, P-18)', () => {
  it('[P-07] the filters are a month AAAA-MM and a status', () => {
    expect(adminMembershipListQuerySchema.parse({})).toEqual({});
    for (const month of ['2027-01', '2027-12']) {
      expect(adminMembershipListQuerySchema.parse({ month, status: 'PAID' })).toEqual({ month, status: 'PAID' });
    }
    for (const month of ['2027-00', '2027-13', '2027-1', '2027-01-01', 'x2027-01']) {
      expect(issues(adminMembershipListQuerySchema.safeParse({ month }))).toEqual([
        'Elegí un mes, por ejemplo 2027-01.',
      ]);
    }
    expect(issues(adminMembershipListQuerySchema.safeParse({ status: 'paid' }))).toEqual([
      'Elegí en curso, sin pagar o pagado.',
    ]);
  });

  it('[P-18] a payment may bring its day and a reference of up to 120 letters', () => {
    expect(recordMembershipPaymentRequestSchema.parse({})).toEqual({});
    expect(
      recordMembershipPaymentRequestSchema.parse({ paidOn: '2026-12-16', reference: ` ${'x'.repeat(120)} ` }),
    ).toEqual({
      paidOn: '2026-12-16',
      reference: 'x'.repeat(120),
    });
    expect(
      issues(recordMembershipPaymentRequestSchema.safeParse({ paidOn: '16/12/2026', reference: 'x'.repeat(121) })),
    ).toEqual(['Elegí una fecha.', 'La referencia puede tener hasta 120 letras.']);
  });
});
