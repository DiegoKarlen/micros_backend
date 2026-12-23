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
});
