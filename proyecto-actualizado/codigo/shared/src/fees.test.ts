import { describe, expect, it } from 'vitest';
import {
  familyFeeItemSchema,
  familyFeeSchema,
  feeFamiliesQuerySchema,
  feeFamiliesResponseSchema,
  feeStatusSchema,
  recordFeePaymentRequestSchema,
  updateFamilyFeeRequestSchema,
  updateFeeSettingsRequestSchema,
} from './fees';

const valid = {
  enabled: true,
  dueDay: 10,
  reminderDaysBefore: 3,
  remindOnDueDay: true,
  repeatEveryDays: 3,
  reminderTime: '09:00',
  reminderText: ' Vence la cuota. ',
  driverPermission: 'VIEW_AND_RECORD',
};

describe('fee settings (C-01)', () => {
  it('[C-02] [C-07] trims the text and takes a due day from 1 to 28', () => {
    expect(updateFeeSettingsRequestSchema.parse(valid)).toEqual({ ...valid, reminderText: 'Vence la cuota.' });
    expect(updateFeeSettingsRequestSchema.safeParse({ ...valid, dueDay: 28 }).success).toBe(true);
    expect(updateFeeSettingsRequestSchema.safeParse({ ...valid, dueDay: 29 }).success).toBe(false);
  });

  it('[C-01] every field is required, with a message for each', () => {
    const result = updateFeeSettingsRequestSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(Object.fromEntries(result.error!.issues.map((issue) => [issue.path[0], issue.message]))).toEqual({
      enabled: 'Elegí si el módulo está prendido.',
      dueDay: 'Elegí el día de vencimiento.',
      reminderDaysBefore: 'Elegí cuántos días antes avisar.',
      remindOnDueDay: 'Elegí si se avisa el día del vencimiento.',
      repeatEveryDays: 'Elegí cada cuántos días repetir.',
      reminderTime: 'Elegí la hora.',
      reminderText: 'Escribí el texto del recordatorio.',
      driverPermission: 'Elegí qué puede hacer el conductor con las cuotas.',
    });
  });

  it('[C-02] [C-06] [C-07] says what is wrong in each field out of its limits', () => {
    const messageOf = (body: object) => {
      const result = updateFeeSettingsRequestSchema.safeParse({ ...valid, ...body });
      return result.error?.issues.map((issue) => issue.message);
    };
    const day = 'Elegí un día del 1 al 28.';
    expect([messageOf({ dueDay: 0 }), messageOf({ dueDay: 29 }), messageOf({ dueDay: 1.5 })]).toEqual([
      [day],
      [day],
      [day],
    ]);
    const before = 'Elegí de 0 a 15 días.';
    expect([
      messageOf({ reminderDaysBefore: -1 }),
      messageOf({ reminderDaysBefore: 16 }),
      messageOf({ reminderDaysBefore: 1.5 }),
    ]).toEqual([[before], [before], [before]]);
    const repeat = 'Elegí de 0 a 30 días.';
    expect([
      messageOf({ repeatEveryDays: -1 }),
      messageOf({ repeatEveryDays: 31 }),
      messageOf({ repeatEveryDays: 1.5 }),
    ]).toEqual([[repeat], [repeat], [repeat]]);
    expect(messageOf({ reminderTime: '9:00' })).toEqual(['Escribí la hora así: 09:00.']);
    expect(messageOf({ reminderText: '  ' })).toEqual(['Escribí el texto del recordatorio.']);
    expect(messageOf({ reminderText: 'x'.repeat(501) })).toEqual(['El texto puede tener hasta 500 letras.']);
    expect(messageOf({ reminderDaysBefore: 0, repeatEveryDays: 0, reminderText: 'x'.repeat(500) })).toBeUndefined();
  });
});

describe('cuota de una familia (C-02, C-03, C-04, C-10)', () => {
  const fee = {
    family: { id: '1', name: 'López' },
    passengers: [{ id: '2', firstName: 'Ana', lastName: 'López' }],
    dueDay: 10,
    customDueDay: null,
    status: 'OVERDUE',
    owedSince: '2026-11',
    next: { month: '2026-11', dueDate: '2026-11-10' },
    payments: [
      {
        id: '3',
        month: '2026-10',
        paidOn: '2026-10-05',
        note: null,
        recordedBy: { id: '4', firstName: 'Marta', lastName: 'Gómez' },
        createdAt: '2026-10-05T12:00:00.000Z',
        undoneAt: null,
      },
    ],
  };

  it('[C-03] [C-10] reads a family fee and only valid months', () => {
    expect(familyFeeSchema.parse(fee)).toEqual(fee);
    for (const month of ['2026-1', '2026-00', '2026-13', '26-11', '2026-11x']) {
      expect(familyFeeSchema.safeParse({ ...fee, owedSince: month }).success).toBe(false);
    }
    expect(familyFeeSchema.safeParse({ ...fee, owedSince: '2026-12' }).success).toBe(true);
    expect(feeStatusSchema.safeParse('LATE').error?.issues.map((issue) => issue.message)).toEqual(['Elegí un estado.']);
  });

  it('[C-02] a due day of its own from 1 to 28, or null for the company one', () => {
    expect(updateFamilyFeeRequestSchema.parse({ dueDay: 28 })).toEqual({ dueDay: 28 });
    expect(updateFamilyFeeRequestSchema.parse({ dueDay: null })).toEqual({ dueDay: null });
    expect(updateFamilyFeeRequestSchema.safeParse({ dueDay: 29 }).error?.issues.map((issue) => issue.message)).toEqual([
      'Elegí un día del 1 al 28.',
    ]);
  });

  it('[C-04] the note of a payment is trimmed, empty is none, and up to 255 letters', () => {
    expect(recordFeePaymentRequestSchema.parse({})).toEqual({});
    expect(recordFeePaymentRequestSchema.parse({ note: '  Efectivo ' })).toEqual({ note: 'Efectivo' });
    expect(recordFeePaymentRequestSchema.parse({ note: '   ' })).toEqual({ note: null });
    expect(recordFeePaymentRequestSchema.parse({ note: 'x'.repeat(255) })).toEqual({ note: 'x'.repeat(255) });
    const messageOf = (note: unknown) =>
      recordFeePaymentRequestSchema.safeParse({ note }).error?.issues.map((issue) => issue.message);
    expect(messageOf('x'.repeat(256))).toEqual(['La nota puede tener hasta 255 letras.']);
    expect(messageOf(5)).toEqual(['Escribí la nota.']);
  });
});

describe('listado de cuotas (C-05, C-11)', () => {
  it('[C-05] filters by status and route, both optional', () => {
    expect(feeFamiliesQuerySchema.parse({})).toEqual({});
    expect(feeFamiliesQuerySchema.parse({ status: 'OVERDUE', routeId: '7' })).toEqual({
      status: 'OVERDUE',
      routeId: '7',
    });
    expect(feeFamiliesQuerySchema.safeParse({ routeId: '0' }).error?.issues.map((issue) => issue.message)).toEqual([
      'El id no es válido.',
    ]);
  });

  it('[C-05] [C-11] a list item is a family fee without its payments, under the summary of the month', () => {
    const item = {
      family: { id: '1', name: 'López' },
      passengers: [],
      dueDay: 10,
      customDueDay: null,
      status: null,
      owedSince: null,
      next: null,
    };
    expect(familyFeeItemSchema.parse({ ...item, payments: [] })).toEqual(item);
    const list = { month: '2026-12', summary: { upToDate: 1, dueSoon: 0, overdue: 2 }, families: [item] };
    expect(feeFamiliesResponseSchema.parse(list)).toEqual(list);
    expect(feeFamiliesResponseSchema.safeParse({ ...list, month: '2026-13' }).success).toBe(false);
  });
});
