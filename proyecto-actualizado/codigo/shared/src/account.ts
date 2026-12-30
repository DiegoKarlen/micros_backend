import { z } from 'zod';
import { authTokensSchema, passwordSchema, phoneSchema } from './auth';

/** Rol de un usuario en una empresa (A-03). */
export const companyRoleSchema = z.enum(['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED']);

/** Una empresa del usuario, con sus roles en ella (A-02). */
export const myCompanySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']),
  roles: z.array(companyRoleSchema),
  timeZone: z
    .string()
    .describe('Zona horaria IANA de la empresa, por ejemplo America/Montevideo: de ella sale qué día es hoy (RNF-19)'),
});

/** GET /me: mis datos, mis empresas y roles, y la empresa activa (A-02, A-09). */
export const meResponseSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string(),
    isSystemAdmin: z.boolean(),
    hasPassword: z.boolean().describe('false si solo entra con Google o Apple'),
    activeCompanyId: z.string().nullable(),
    companies: z.array(myCompanySchema),
  })
  .meta({ id: 'Me' });

/** Respuesta de registro y login: los tokens y mis datos. */
export const sessionResponseSchema = z
  .object({ tokens: authTokensSchema, me: meResponseSchema })
  .meta({ id: 'SessionResponse' });

const optionalName = (label: string) =>
  z.string().trim().min(1, `Escribí tu ${label}.`).max(80, `El ${label} es demasiado largo.`).optional();

/** PATCH /me (A-09). El email no se cambia. */
export const updateMeRequestSchema = z
  .object({ firstName: optionalName('nombre'), lastName: optionalName('apellido'), phone: phoneSchema.optional() })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Mandá al menos un dato para cambiar.',
  })
  .meta({ id: 'UpdateMeRequest' });

/** PUT /me/password (A-09). La actual se pide si la cuenta ya tiene contraseña. */
export const changePasswordRequestSchema = z
  .object({ currentPassword: z.string().max(200).optional(), newPassword: passwordSchema })
  .meta({ id: 'ChangePasswordRequest' });

/** DELETE /me (A-10). La contraseña se pide si la cuenta tiene una. */
export const deleteAccountRequestSchema = z
  .object({ password: z.string().max(200).optional() })
  .meta({ id: 'DeleteAccountRequest' });

export type CompanyRole = z.infer<typeof companyRoleSchema>;
export type MyCompany = z.infer<typeof myCompanySchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
export type UpdateMeRequest = z.infer<typeof updateMeRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
