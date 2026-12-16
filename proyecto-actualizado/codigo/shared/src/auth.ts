import { z } from 'zod';

/** Largo mínimo de una contraseña. Es el de la versión 1; los documentos no fijan otro. */
export const PASSWORD_MIN_LENGTH = 8;

export const emailSchema = z
  .string({ error: 'Escribí tu email.' })
  .trim()
  .toLowerCase()
  .max(190, 'El email es demasiado largo.')
  .pipe(z.email({ error: 'Revisá el email: no parece válido.' }));

export const passwordSchema = z
  .string({ error: 'Escribí una contraseña.' })
  .min(PASSWORD_MIN_LENGTH, `La contraseña tiene que tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`)
  .max(200, 'La contraseña es demasiado larga.');

const nameSchema = (label: string) =>
  z
    // Vacío o sin el campo, el mismo mensaje: el de `error`.
    .string({ error: `Escribí tu ${label}.` })
    .trim()
    .min(1)
    .max(80, `El ${label} es demasiado largo.`);

export const phoneSchema = z
  .string({ error: 'Escribí tu celular.' })
  .trim()
  .regex(/^\+?[\d\s()-]{6,30}$/, 'Revisá el celular: solo números, espacios y el + del país.');

/** POST /auth/register (A-05, RN-74). */
export const registerRequestSchema = z
  .object({
    firstName: nameSchema('nombre'),
    lastName: nameSchema('apellido'),
    phone: phoneSchema,
    email: emailSchema,
    password: passwordSchema,
    invitationToken: z
      .string()
      .min(20, 'El link de la invitación no es válido.')
      .max(200, 'El link de la invitación no es válido.')
      .optional()
      .describe('Si viene, acepta la invitación en el mismo paso (F-01, A-01)'),
  })
  .meta({ id: 'RegisterRequest' });

/** POST /auth/login (A-05, A-07). */
export const loginRequestSchema = z
  .object({
    email: emailSchema,
    password: z.string({ error: 'Escribí tu contraseña.' }).min(1).max(200),
  })
  .meta({ id: 'LoginRequest' });

/** POST /auth/refresh (A-06). */
export const refreshRequestSchema = z
  .object({ refreshToken: z.string().min(1).max(200) })
  .meta({ id: 'RefreshRequest' });

/** POST /auth/forgot-password (A-08). */
export const forgotPasswordRequestSchema = z.object({ email: emailSchema }).meta({ id: 'ForgotPasswordRequest' });

/** POST /auth/reset-password (A-08). */
export const resetPasswordRequestSchema = z
  .object({ token: z.string().min(1).max(200), password: passwordSchema })
  .meta({ id: 'ResetPasswordRequest' });

/** Tokens de una sesión: el de acceso dura 15 minutos; el de renovación, 30 días y rota en cada uso (A-06). */
export const authTokensSchema = z
  .object({
    accessToken: z.string(),
    refreshToken: z.string(),
    accessTokenExpiresIn: z.number().int().describe('Segundos hasta que vence el token de acceso'),
  })
  .meta({ id: 'AuthTokens' });

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
export type AuthTokens = z.infer<typeof authTokensSchema>;
