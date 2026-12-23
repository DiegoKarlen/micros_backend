import { describe, expect, it } from 'vitest';
import { updateFeeSettingsRequestSchema } from './fees';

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
