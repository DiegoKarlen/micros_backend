import { z } from 'zod';
import { idSchema } from './companies';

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
      .min(1)
      .max(500, 'El texto puede tener hasta 500 letras.'),
    driverPermission: feeDriverPermissionSchema,
  })
  .meta({ id: 'UpdateFeeSettingsRequest' });

export const feeSettingsSchema = updateFeeSettingsRequestSchema.meta({ id: 'FeeSettings' });

/** Al día, por vencer o vencida (C-03, RN-62). */
export const feeStatusSchema = z.enum(['UP_TO_DATE', 'DUE_SOON', 'OVERDUE'], { error: 'Elegí un estado.' });

const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .describe('AAAA-MM');
const personSchema = z.object({ id: z.string(), firstName: z.string(), lastName: z.string() });

/** Un mes pagado (C-04, C-10): quién lo registró y, si se deshizo, cuándo. */
export const feePaymentSchema = z
  .object({
    id: z.string(),
    month: monthSchema,
    paidOn: z.iso.date(),
    note: z.string().nullable(),
    recordedBy: personSchema,
    createdAt: z.iso.datetime(),
    undoneAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'FeePayment' });

/**
 * La cuota de una familia (C-09, C-10). Sin chicos activos no debe nada: `status`, `owedSince` y `next`
 * son nulos.
 */
export const familyFeeSchema = z
  .object({
    family: z.object({ id: z.string(), name: z.string() }),
    passengers: z.array(z.object({ id: z.string(), firstName: z.string(), lastName: z.string() })),
    /** El que vale: el propio de la familia o, si no tiene, el de la empresa (C-02). */
    dueDay: z.number().int(),
    /** El propio de la familia; null si usa el de la empresa (C-02). */
    customDueDay: z.number().int().nullable(),
    status: feeStatusSchema.nullable(),
    /** El mes más viejo vencido sin pagar (C-05). */
    owedSince: monthSchema.nullable(),
    /** El mes que marca «Registrar pago» y cuándo vence (C-04, C-09). */
    next: z.object({ month: monthSchema, dueDate: z.iso.date() }).nullable(),
    /** Los pagos, del más nuevo al más viejo, también los deshechos (C-10). */
    payments: z.array(feePaymentSchema),
  })
  .meta({ id: 'FamilyFee' });

/** Una familia del listado de cuotas (C-05): lo mismo que su cuota, sin los pagos. */
export const familyFeeItemSchema = familyFeeSchema.omit({ payments: true }).meta({ id: 'FamilyFeeItem' });

/** GET /fees/families y su Excel (C-05): por estado y por recorrido. */
export const feeFamiliesQuerySchema = z
  .object({ status: feeStatusSchema.optional(), routeId: idSchema.optional() })
  .meta({ id: 'FeeFamiliesQuery' });

/**
 * El listado de cuotas (C-05) con el resumen del mes (C-11): cuántas familias hay en cada estado, con el
 * filtro de recorrido pero sin el de estado, así cada número dice cuántas muestra al tocarlo.
 */
export const feeFamiliesResponseSchema = z
  .object({
    month: monthSchema,
    summary: z.object({ upToDate: z.number().int(), dueSoon: z.number().int(), overdue: z.number().int() }),
    families: z.array(familyFeeItemSchema),
  })
  .meta({ id: 'FeeFamiliesResponse' });

/** El día de vencimiento propio de una familia; null vuelve al de la empresa (C-02). */
export const updateFamilyFeeRequestSchema = z
  .object({ dueDay: dueDaySchema.nullable() })
  .meta({ id: 'UpdateFamilyFeeRequest' });

/** Registra el mes más viejo sin pagar, con la fecha de hoy y una nota opcional (C-04). */
export const recordFeePaymentRequestSchema = z
  .object({
    note: z
      .string({ error: 'Escribí la nota.' })
      .trim()
      .max(255, 'La nota puede tener hasta 255 letras.')
      .transform((note) => note || null)
      .optional(),
  })
  .meta({ id: 'RecordFeePaymentRequest' });

export type FeeDriverPermission = z.infer<typeof feeDriverPermissionSchema>;
export type UpdateFeeSettingsRequest = z.infer<typeof updateFeeSettingsRequestSchema>;
export type FeeSettings = z.infer<typeof feeSettingsSchema>;
export type FeeStatus = z.infer<typeof feeStatusSchema>;
export type FamilyFeeItem = z.infer<typeof familyFeeItemSchema>;
export type FeeFamiliesQuery = z.infer<typeof feeFamiliesQuerySchema>;
export type FeeFamiliesResponse = z.infer<typeof feeFamiliesResponseSchema>;
export type FeePayment = z.infer<typeof feePaymentSchema>;
export type FamilyFee = z.infer<typeof familyFeeSchema>;
export type UpdateFamilyFeeRequest = z.infer<typeof updateFamilyFeeRequestSchema>;
export type RecordFeePaymentRequest = z.infer<typeof recordFeePaymentRequestSchema>;
