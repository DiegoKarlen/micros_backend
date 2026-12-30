import { z } from 'zod';
import { emailSchema, phoneSchema } from './auth';
import { companyStatusSchema, idSchema } from './companies';
import { pageSchema, pageSizeSchema } from './members';

/** Rol al que se invita (A-03, RN-03). GUARDIAN y AUTHORIZED son familia de un pasajero. */
export const invitationRoleSchema = z.enum(['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED']);

/**
 * Estado de una invitación (E-08). Sale de sus fechas: aceptada (used_at), cancelada (canceled_at),
 * vencida (expires_at pasada) o pendiente.
 */
export const invitationStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'EXPIRED', 'CANCELED']);

const FAMILY_ROLES = ['GUARDIAN', 'AUTHORIZED'] as const;

/**
 * POST /invitations (A-01, E-06, F-15, RN-03): a quién se invita, con qué rol y, para la familia,
 * a qué pasajero. El email es opcional: si viene, la invitación también sale por mail (E-06).
 */
export const createInvitationRequestSchema = z
  .object({
    role: invitationRoleSchema,
    name: z
      .string({ error: 'Escribí el nombre de la persona que invitás.' })
      .trim()
      .min(1)
      .max(120, 'El nombre es demasiado largo.'),
    mobilePhone: phoneSchema,
    email: emailSchema.optional(),
    passengerId: idSchema.optional().describe('Solo para GUARDIAN y AUTHORIZED: el pasajero de la familia'),
  })
  .superRefine((value, ctx) => {
    const family = (FAMILY_ROLES as readonly string[]).includes(value.role);
    if (family && !value.passengerId) {
      ctx.addIssue({ code: 'custom', path: ['passengerId'], message: 'Elegí el pasajero de la familia.' });
    }
    if (!family && value.passengerId) {
      ctx.addIssue({
        code: 'custom',
        path: ['passengerId'],
        message: 'Solo se elige un pasajero al invitar a un responsable o a un autorizado.',
      });
    }
  })
  .meta({ id: 'CreateInvitationRequest' });

/** GET /invitations: filtro por estado y paginado (E-08). */
export const listInvitationsQuerySchema = z
  .object({ status: invitationStatusSchema.optional(), page: pageSchema, pageSize: pageSizeSchema })
  .meta({ id: 'ListInvitationsQuery' });

const personSchema = z.object({ id: z.string(), firstName: z.string(), lastName: z.string() });

/** Una invitación, como la ve la empresa (E-08): a quién, cuándo y en qué quedó. */
export const invitationSchema = z
  .object({
    id: z.string(),
    role: invitationRoleSchema,
    name: z.string(),
    mobilePhone: z.string(),
    email: z.string().nullable(),
    passenger: personSchema.nullable().describe('El pasajero, en las invitaciones de familia'),
    invitedBy: personSchema,
    status: invitationStatusSchema,
    expiresAt: z.iso.datetime(),
    usedAt: z.iso.datetime().nullable(),
    canceledAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Invitation' });

export const invitationListSchema = z
  .object({
    data: z.array(invitationSchema),
    total: z.number().int(),
    validDays: z
      .number()
      .int()
      .describe('Cuántos días vale una invitación nueva o reenviada: el parámetro invitation_valid_days (RN-02)'),
  })
  .meta({ id: 'InvitationList' });

/**
 * Respuesta al crear o renovar una invitación: el link (solo para quien invita) y el texto listo
 * para mandar por WhatsApp (A-01, F-15).
 */
export const invitationLinkResponseSchema = z
  .object({ invitation: invitationSchema, link: z.url(), whatsappText: z.string() })
  .meta({ id: 'InvitationLinkResponse' });

/** Token de una invitación, como viene en el link. */
export const invitationTokenSchema = z
  .string({ error: 'Falta el link de la invitación.' })
  .min(20, 'El link de la invitación no es válido.')
  .max(200, 'El link de la invitación no es válido.');

/**
 * GET /invitations/by-token/:token (A-16, F-01): lo que se muestra antes de aceptar. Una usada,
 * vencida o cancelada también responde, con su estado, para explicar qué pasó.
 */
export const invitationPreviewSchema = z
  .object({
    company: z.object({ name: z.string(), status: companyStatusSchema }),
    role: invitationRoleSchema,
    name: z.string().describe('A quién se invitó'),
    invitedBy: z.object({ firstName: z.string(), lastName: z.string() }),
    passenger: z.object({ firstName: z.string(), lastName: z.string() }).nullable(),
    status: invitationStatusSchema,
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'InvitationPreview' });

/** POST /invitations/accept (F-01, A-01). */
export const acceptInvitationRequestSchema = z
  .object({ token: invitationTokenSchema })
  .meta({ id: 'AcceptInvitationRequest' });

export type InvitationRole = z.infer<typeof invitationRoleSchema>;
export type InvitationStatus = z.infer<typeof invitationStatusSchema>;
export type CreateInvitationRequest = z.infer<typeof createInvitationRequestSchema>;
export type ListInvitationsQuery = z.infer<typeof listInvitationsQuerySchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type InvitationList = z.infer<typeof invitationListSchema>;
export type InvitationLinkResponse = z.infer<typeof invitationLinkResponseSchema>;
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;
export type AcceptInvitationRequest = z.infer<typeof acceptInvitationRequestSchema>;
