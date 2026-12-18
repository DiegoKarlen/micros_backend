import { z } from 'zod';
import { emailSchema, phoneSchema } from './auth';
import { idSchema } from './companies';
import { invitationLinkResponseSchema, invitationSchema } from './invitations';
import { pageSchema, pageSizeSchema } from './members';

/** Estado del pasajero (E-12): le faltan datos de la familia, listo para un recorrido o dado de baja. */
export const passengerStatusSchema = z.enum(['WAITING_FOR_FAMILY', 'READY', 'INACTIVE']);

const firstNameSchema = z
  .string({ error: 'Escribí el nombre del pasajero.' })
  .trim()
  .min(1)
  .max(80, 'El nombre puede tener hasta 80 letras.');
const lastNameSchema = z
  .string({ error: 'Escribí el apellido del pasajero.' })
  .trim()
  .min(1)
  .max(80, 'El apellido puede tener hasta 80 letras.');
const destinationIdSchema = idSchema.describe('Un destino activo de la empresa (R-14)');

/** El documento se compara sin puntos, guiones ni espacios y en mayúsculas (RN-20). */
export const documentNumberSchema = z
  .string({ error: 'Escribí el documento del pasajero.' })
  .toUpperCase()
  .transform((value) => value.replace(/[\s.-]/g, ''))
  .pipe(z.string().regex(/^[A-Z0-9]{4,30}$/, 'Revisá el documento: letras y números, de 4 a 30.'));

/** GET /passengers: por estado, destino y recorrido, paginado (E-12, F-03). */
export const listPassengersQuerySchema = z
  .object({
    status: passengerStatusSchema.optional(),
    destinationId: idSchema.optional(),
    routeId: idSchema.optional().describe('Los asignados a ese recorrido'),
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .meta({ id: 'ListPassengersQuery' });

/**
 * POST /passengers (E-04, E-06): nombre, destino, si viaja ida y vuelta y la familia. Una familia
 * nueva lleva el contacto de un responsable; un hermano, el id de su familia.
 */
export const createPassengerRequestSchema = z
  .object({
    firstName: firstNameSchema,
    lastName: lastNameSchema,
    destinationId: destinationIdSchema,
    ridesOutbound: z.boolean().default(true),
    ridesReturn: z.boolean().default(true),
    guardian: z
      .object({
        name: z
          .string({ error: 'Escribí el nombre del responsable.' })
          .trim()
          .min(1)
          .max(120, 'El nombre puede tener hasta 120 letras.'),
        mobilePhone: phoneSchema,
        email: emailSchema.optional(),
      })
      .optional()
      .describe('El responsable de una familia nueva: se crea su invitación (E-06)'),
    familyId: idSchema.optional().describe('La familia de un hermano (E-06)'),
  })
  .refine((body) => body.ridesOutbound || body.ridesReturn, {
    path: ['ridesOutbound'],
    message: 'Elegí si viaja a la ida, a la vuelta o las dos.',
  })
  .refine((body) => (body.guardian === undefined) !== (body.familyId === undefined), {
    path: ['guardian'],
    message: 'Cargá un responsable o elegí la familia de un hermano.',
  })
  .meta({ id: 'CreatePassengerRequest' });

/** PATCH /passengers/:id: nombre, destino por defecto, ida y vuelta (E-15). */
export const updatePassengerRequestSchema = z
  .object({
    firstName: firstNameSchema.optional(),
    lastName: lastNameSchema.optional(),
    destinationId: destinationIdSchema.optional(),
    ridesOutbound: z.boolean().optional(),
    ridesReturn: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Mandá algún dato del pasajero para cambiar.',
  })
  .meta({ id: 'UpdatePassengerRequest' });

/** PUT /passengers/:id/document (F-16, E-13, RN-20). */
export const setDocumentRequestSchema = z
  .object({ documentNumber: documentNumberSchema })
  .meta({ id: 'SetDocumentRequest' });

/** Un pasajero (E-04, E-12). */
export const passengerSchema = z
  .object({
    id: z.string(),
    familyId: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    status: passengerStatusSchema,
    destination: z.object({ id: z.string(), name: z.string() }).describe('El destino por defecto'),
    ridesOutbound: z.boolean(),
    ridesReturn: z.boolean(),
    documentNumber: z
      .string()
      .nullable()
      .optional()
      .describe('Nulo hasta que se carga (RN-20). No viene para un autorizado (RN-25)'),
    deactivatedAt: z.iso.datetime().nullable().describe('Cuándo se dio de baja (E-16)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Passenger' });

export const passengerListSchema = z
  .object({ data: z.array(passengerSchema), total: z.number().int() })
  .meta({ id: 'PassengerList' });

/** Un responsable o un autorizado de un pasajero (F-14, E-07). */
export const familyMemberSchema = z
  .object({
    userId: z.string(),
    type: z.enum(['GUARDIAN', 'AUTHORIZED']),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string(),
  })
  .meta({ id: 'FamilyMember' });

export const familyMemberListSchema = z
  .object({ data: z.array(familyMemberSchema), total: z.number().int() })
  .meta({ id: 'FamilyMemberList' });

const approvalStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'REJECTED']);
const locationSchema = z.object({ addressLine: z.string(), lat: z.number(), lng: z.number() });

/** Un domicilio de la familia (E-05). */
export const addressSchema = z
  .object({
    id: z.string(),
    familyId: z.string(),
    shortName: z.string(),
    ...locationSchema.shape,
    status: approvalStatusSchema.describe('PENDING: nuevo, espera que la empresa lo acepte (RN-23)'),
    pendingChange: locationSchema
      .extend({ id: z.string() })
      .nullable()
      .describe('La ubicación que espera que la empresa la acepte; mientras tanto vale la de arriba (E-14)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Address' });

/** GET /passengers/:id: la ficha (E-15). Un autorizado recibe solo los datos del pasajero (RN-25). */
export const passengerDetailSchema = passengerSchema
  .extend({
    addresses: z.array(addressSchema).optional().describe('No vienen para un autorizado'),
    familyMembers: z.array(familyMemberSchema).optional().describe('No vienen para un autorizado'),
    invitations: z.array(invitationSchema).optional().describe('Solo para la empresa'),
    routes: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          direction: z.enum(['OUTBOUND', 'RETURN']),
          startDate: z.iso.date().nullable(),
          endDate: z.iso.date().nullable(),
          stops: z
            .array(z.object({ id: z.string(), name: z.string(), position: z.number().int() }))
            .describe('Su lugar: position 2 es «lo levantan 2º»'),
        }),
      )
      .optional()
      .describe('Solo para la empresa (E-15)'),
  })
  .meta({ id: 'PassengerDetail' });

const weekdaySchema = z.number({ error: 'Elegí el día.' }).int().min(1).max(7).describe('1 (lunes) a 7 (domingo)');
const directionSchema = z.enum(['OUTBOUND', 'RETURN'], { error: 'Elegí ida o vuelta.' });

/**
 * PUT /passengers/:id/weekly-plan: el plan entero, por día y sentido (R-09, RN-24). «Igual todos los
 * días» son las mismas filas repetidas. Sin destinationId vale el destino del pasajero.
 */
export const setWeeklyPlanRequestSchema = z
  .object({
    entries: z
      .array(
        z.object({
          weekday: weekdaySchema,
          direction: directionSchema,
          addressId: idSchema,
          destinationId: idSchema.optional(),
        }),
      )
      .min(1, 'Elegí el domicilio de al menos un día.')
      .refine((entries) => new Set(entries.map((e) => `${e.weekday}${e.direction}`)).size === entries.length, {
        message: 'Hay un día repetido: va un solo domicilio por día y sentido.',
      }),
  })
  .meta({ id: 'SetWeeklyPlanRequest' });

/** El plan semanal, de lunes a domingo, la ida antes que la vuelta (R-09). */
export const weeklyPlanSchema = z
  .object({
    entries: z.array(
      z.object({
        weekday: z.number().int(),
        direction: directionSchema,
        address: z.object({ id: z.string(), shortName: z.string() }),
        destination: z.object({ id: z.string(), name: z.string() }),
      }),
    ),
  })
  .meta({ id: 'WeeklyPlan' });

/** Respuesta del alta: el pasajero y, si hubo que invitar, el link para mandar (E-04, E-06). */
export const createPassengerResponseSchema = z
  .object({
    passenger: passengerSchema,
    invitation: invitationLinkResponseSchema
      .nullable()
      .describe('Nulo si los responsables de la familia ya quedaron vinculados (E-06)'),
  })
  .meta({ id: 'CreatePassengerResponse' });

export type PassengerStatus = z.infer<typeof passengerStatusSchema>;
export type ListPassengersQuery = z.infer<typeof listPassengersQuerySchema>;
export type CreatePassengerRequest = z.infer<typeof createPassengerRequestSchema>;
export type UpdatePassengerRequest = z.infer<typeof updatePassengerRequestSchema>;
export type SetDocumentRequest = z.infer<typeof setDocumentRequestSchema>;
export type Passenger = z.infer<typeof passengerSchema>;
export type PassengerList = z.infer<typeof passengerListSchema>;
export type PassengerDetail = z.infer<typeof passengerDetailSchema>;
export type FamilyMember = z.infer<typeof familyMemberSchema>;
export type FamilyMemberList = z.infer<typeof familyMemberListSchema>;
export type Address = z.infer<typeof addressSchema>;
export type CreatePassengerResponse = z.infer<typeof createPassengerResponseSchema>;
export type SetWeeklyPlanRequest = z.infer<typeof setWeeklyPlanRequestSchema>;
export type WeeklyPlan = z.infer<typeof weeklyPlanSchema>;
