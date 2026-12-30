import { z } from 'zod';
import { authTokensSchema } from './auth';
import { meResponseSchema } from './account';
import { countryMessages, countryOf, isTimeZoneOf } from './countries';

/** Estado de una empresa (P-02). */
export const companyStatusSchema = z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']);

/** Id de una fila: número entero positivo, como texto (los ids son BIGINT). */
export const idSchema = z
  .string({ error: 'Falta el id.' })
  .regex(/^[1-9]\d{0,18}$/, 'El id no es válido.')
  .meta({ description: 'Id numérico, como texto' });

const text = (missing: string, max: number, tooLong: string) =>
  z.string({ error: missing }).trim().min(1, missing).max(max, tooLong);

const companyNameSchema = text('Escribí el nombre de la empresa.', 120, 'El nombre es demasiado largo.');

/** País de la lista `countries` (código ISO 3166-1 de dos letras: UY, AR…). */
export const countrySchema = z
  .string({ error: 'Elegí el país.' })
  .trim()
  .toUpperCase()
  .refine((code) => countryOf(code) !== undefined, countryMessages.notInList);

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** Zona horaria IANA, por ejemplo America/Montevideo (RNF-19). */
export const timeZoneSchema = z
  .string({ error: 'Elegí la zona horaria.' })
  .trim()
  .max(50, 'Elegí la zona horaria de la lista.')
  .refine(isTimeZone, 'Elegí la zona horaria de la lista.');

/**
 * La zona horaria tiene que ser del país (P-04). Si falta uno de los dos (al editar) o ya tiene
 * su propio error, no se suma otro.
 */
const timeZoneOfCountry = (country: unknown, timeZone: unknown) =>
  !countrySchema.safeParse(country).success ||
  !timeZoneSchema.safeParse(timeZone).success ||
  isTimeZoneOf(country as string, timeZone as string);

const contactSchema = {
  contactName: text('Escribí el nombre del contacto de la empresa.', 120, 'El nombre del contacto es demasiado largo.'),
  contactPhone: z
    .string({ error: 'Escribí el teléfono del contacto.' })
    .trim()
    .regex(/^\+?[\d\s()-]{6,30}$/, 'Revisá el teléfono: solo números, espacios y el + del país.'),
  contactEmail: z
    .string({ error: 'Escribí el email del contacto.' })
    .trim()
    .toLowerCase()
    .max(190, 'El email del contacto es demasiado largo.')
    .pipe(z.email({ error: 'Revisá el email del contacto: no parece válido.' })),
};

/**
 * POST /companies: registra una empresa (P-01, RN-01). Quien la registra ya tiene cuenta
 * y queda como su primer administrador. El contacto es obligatorio (decisión del 16/12).
 */
export const registerCompanyRequestSchema = z
  .object({ name: companyNameSchema, country: countrySchema, timeZone: timeZoneSchema, ...contactSchema })
  .refine((body) => timeZoneOfCountry(body.country, body.timeZone), {
    message: countryMessages.timeZoneOfCountry,
    path: ['timeZone'],
  })
  .meta({ id: 'RegisterCompanyRequest' });

/** PATCH /companies/current: nombre, contacto, país y zona horaria (E-01). */
export const updateCompanyRequestSchema = z
  .object({
    name: companyNameSchema.optional(),
    country: countrySchema.optional(),
    timeZone: timeZoneSchema.optional(),
    contactName: contactSchema.contactName.optional(),
    contactPhone: contactSchema.contactPhone.optional(),
    contactEmail: contactSchema.contactEmail.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Mandá al menos un dato para cambiar.',
  })
  .refine((body) => timeZoneOfCountry(body.country, body.timeZone), {
    message: countryMessages.timeZoneOfCountry,
    path: ['timeZone'],
  })
  .meta({ id: 'UpdateCompanyRequest' });

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Datos de una empresa (E-01). */
export const companySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    country: z.string(),
    timeZone: z.string(),
    taxId: z.string().nullable(),
    contactName: z.string(),
    contactPhone: z.string(),
    contactEmail: z.string(),
    status: companyStatusSchema,
    trialEndsOn: dateSchema.nullable().describe('Fin de la prueba gratis, AAAA-MM-DD (P-14)'),
    billingDay: z.number().int().describe('Día del mes en que vence la membresía (D-42)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Company' });

/** POST /auth/active-company: la empresa con la que quiere trabajar (A-04). */
export const activeCompanyRequestSchema = z.object({ companyId: idSchema }).meta({ id: 'ActiveCompanyRequest' });

/**
 * Respuesta de lo que cambia la empresa activa (registrar una empresa, elegirla o, para el
 * administrador del sistema, entrar a una): tokens nuevos con esa empresa, mis datos y la empresa.
 */
export const companySessionResponseSchema = z
  .object({ tokens: authTokensSchema, me: meResponseSchema, company: companySchema })
  .meta({ id: 'CompanySessionResponse' });

export type CompanyStatus = z.infer<typeof companyStatusSchema>;
export type RegisterCompanyRequest = z.infer<typeof registerCompanyRequestSchema>;
export type UpdateCompanyRequest = z.infer<typeof updateCompanyRequestSchema>;
export type Company = z.infer<typeof companySchema>;
export type ActiveCompanyRequest = z.infer<typeof activeCompanyRequestSchema>;
export type CompanySessionResponse = z.infer<typeof companySessionResponseSchema>;

/** Si la empresa le debe meses de membresía al sistema (P-03): vencida, con un mes sin pagar ya vencido. */
export const membershipStandingSchema = z.enum(['UP_TO_DATE', 'OVERDUE']);

/** GET /admin/companies: filtros del listado (P-03). */
export const adminCompanyListQuerySchema = z
  .object({
    status: z.enum(companyStatusSchema.options, { error: 'Elegí un estado de empresa.' }).optional(),
    membership: z.enum(membershipStandingSchema.options, { error: 'Elegí al día o vencida.' }).optional(),
  })
  .meta({ id: 'AdminCompanyListQuery' });

/** Una empresa vista por el administrador del sistema (P-03). */
export const adminCompanySchema = companySchema
  .extend({
    /** Los que cuentan para la franja (RN-10). */
    activePassengers: z.number().int(),
    drivers: z.number().int(),
    membership: z.object({
      standing: membershipStandingSchema,
      /** El vencimiento del mes sin pagar más viejo, si está vencida. */
      overdueSince: dateSchema.nullable(),
    }),
    /** Por qué está suspendida: a mano (P-02) o por falta de pago (P-16). Null si no lo está. */
    suspensionReason: z.enum(['MANUAL', 'NONPAYMENT']).nullable(),
  })
  .meta({ id: 'AdminCompany' });

/**
 * El estado nuevo (P-02). `ACTIVE` reactiva una suspendida o de baja: vuelve a prueba si la prueba
 * todavía no terminó. La prueba no se elige: empieza al registrarse.
 */
export const updateCompanyStatusRequestSchema = z
  .object({
    status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE'], { error: 'Elegí activa, suspendida o de baja.' }),
  })
  .meta({ id: 'UpdateCompanyStatusRequest' });

export type UpdateCompanyStatusRequest = z.infer<typeof updateCompanyStatusRequestSchema>;

export const adminCompanyListSchema = z.object({ data: z.array(adminCompanySchema) }).meta({ id: 'AdminCompanyList' });

export type MembershipStanding = z.infer<typeof membershipStandingSchema>;
export type AdminCompanyListQuery = z.infer<typeof adminCompanyListQuerySchema>;
export type AdminCompany = z.infer<typeof adminCompanySchema>;
export type AdminCompanyList = z.infer<typeof adminCompanyListSchema>;
