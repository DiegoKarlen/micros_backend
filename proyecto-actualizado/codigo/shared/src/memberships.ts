import { z } from 'zod';

/** Pagado o no: en curso (todavía no pagado), sin pagar (terminó sin pago) o pagado (P-07, RN-12). */
export const membershipStatusSchema = z.enum(['IN_PROGRESS', 'UNPAID', 'PAID'], {
  error: 'Elegí en curso, sin pagar o pagado.',
});

/** Un mes (período) de membresía de una empresa, con su pago si lo tiene (P-07, P-18). */
export const membershipMonthSchema = z
  .object({
    id: z.string(),
    company: z.object({ id: z.string(), name: z.string() }),
    /** AAAA-MM-DD: del vencimiento al día anterior al siguiente (D-42). */
    startsOn: z.string(),
    endsOn: z.string(),
    /** Se paga por adelantado: vence el primer día (D-42). */
    dueOn: z.string(),
    peakPassengers: z.number().int(),
    priceTier: z.object({
      id: z.string(),
      minPassengers: z.number().int(),
      maxPassengers: z.number().int().nullable(),
    }),
    /** En dólares, con dos decimales. */
    amountUsd: z.string(),
    status: membershipStatusSchema,
    payment: z
      .object({
        method: z.enum(['MANUAL', 'ONLINE']),
        paidOn: z.string(),
        reference: z.string().nullable(),
        recordedBy: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
      })
      .nullable(),
  })
  .meta({ id: 'MembershipMonth' });

export const membershipMonthListSchema = z
  .object({ data: z.array(membershipMonthSchema) })
  .meta({ id: 'MembershipMonthList' });

/** Filtros del administrador del sistema: el mes en que empieza (AAAA-MM) y el estado (P-07). */
export const adminMembershipListQuerySchema = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Elegí un mes, por ejemplo 2027-01.')
      .optional(),
    status: membershipStatusSchema.optional(),
  })
  .meta({ id: 'AdminMembershipListQuery' });

/** El pago de un mes, registrado a mano (P-18): el día en que se pagó (hoy si no viene) y una referencia. */
export const recordMembershipPaymentRequestSchema = z
  .object({
    paidOn: z.iso.date('Elegí una fecha.').optional(),
    reference: z.string().trim().max(120, 'La referencia puede tener hasta 120 letras.').optional(),
  })
  .meta({ id: 'RecordMembershipPaymentRequest' });

export type MembershipStatus = z.infer<typeof membershipStatusSchema>;
export type MembershipMonth = z.infer<typeof membershipMonthSchema>;
export type MembershipMonthList = z.infer<typeof membershipMonthListSchema>;
export type AdminMembershipListQuery = z.infer<typeof adminMembershipListQuerySchema>;
export type RecordMembershipPaymentRequest = z.infer<typeof recordMembershipPaymentRequestSchema>;
