import { z } from 'zod';

/** Qué puede hacer el conductor con las mensualidades (C-12, RN-64). */
export const feeDriverPermissionSchema = z.enum(['NONE', 'VIEW', 'VIEW_AND_RECORD'], {
  error: 'Elegí qué puede hacer el conductor con las cuotas.',
});

/** Del 1 al 28: así el día existe en todos los meses. */
const dueDaySchema = z
  .number({ error: 'Elegí el día de vencimiento.' })
  .int('Elegí un día del 1 al 28.')
  .min(1, 'Elegí un día del 1 al 28.')
  .max(28, 'Elegí un día del 1 al 28.');

/** Configuración del módulo de mensualidades de la empresa (C-01, C-02, C-06, C-07, C-12). */
export const updateFeeSettingsRequestSchema = z
  .object({
    /** Prendido o apagado (C-01). Apagado, los datos quedan. */
    enabled: z.boolean({ error: 'Elegí si el módulo está prendido.' }),
    dueDay: dueDaySchema,
    /** Cuántos días antes del vencimiento sale el primer recordatorio; 0, ninguno antes (C-06). */
    reminderDaysBefore: z
      .number({ error: 'Elegí cuántos días antes avisar.' })
      .int('Elegí de 0 a 15 días.')
      .min(0, 'Elegí de 0 a 15 días.')
      .max(15, 'Elegí de 0 a 15 días.'),
    remindOnDueDay: z.boolean({ error: 'Elegí si se avisa el día del vencimiento.' }),
    /** Cada cuántos días se repite mientras siga vencida; 0, no se repite (C-06). */
    repeatEveryDays: z
      .number({ error: 'Elegí cada cuántos días repetir.' })
      .int('Elegí de 0 a 30 días.')
      .min(0, 'Elegí de 0 a 30 días.')
      .max(30, 'Elegí de 0 a 30 días.'),
    /** A qué hora salen, en la zona de la empresa (C-06). */
    reminderTime: z
      .string({ error: 'Elegí la hora.' })
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escribí la hora así: 09:00.'),
    reminderText: z
      .string({ error: 'Escribí el texto del recordatorio.' })
      .trim()
      .min(1, 'Escribí el texto del recordatorio.')
      .max(500, 'El texto puede tener hasta 500 letras.'),
    driverPermission: feeDriverPermissionSchema,
  })
  .meta({ id: 'UpdateFeeSettingsRequest' });

export const feeSettingsSchema = updateFeeSettingsRequestSchema.meta({ id: 'FeeSettings' });

export type FeeDriverPermission = z.infer<typeof feeDriverPermissionSchema>;
export type UpdateFeeSettingsRequest = z.infer<typeof updateFeeSettingsRequestSchema>;
export type FeeSettings = z.infer<typeof feeSettingsSchema>;
