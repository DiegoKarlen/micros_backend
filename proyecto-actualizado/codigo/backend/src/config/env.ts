import { z } from 'zod';

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** Valores de ejemplo de `.env.example`: en producción no se aceptan. */
const EXAMPLE_SECRET = /change-me/i;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z
      .string({ error: 'missing: copy .env.example to .env' })
      .regex(/^mysql:\/\/.+/, 'must be a mysql:// connection URL'),
    /** Orígenes de la web separados por coma. Fuera de desarrollo, CORS solo los acepta a ellos. */
    FRONTEND_URL: z.string().optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
    /** Cuántos proxies hay delante (Nginx, balanceador), para leer bien la IP en el rate limiting. */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    BODY_LIMIT: z
      .string()
      .regex(/^\d+(b|kb|mb)$/, 'must be a size like 100kb or 1mb')
      .default('100kb'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    /** Limitador estricto, para login y endpoints públicos. */
    RATE_LIMIT_STRICT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60_000),
    RATE_LIMIT_STRICT_MAX: z.coerce.number().int().positive().default(20),
    /** Firma de los tokens de acceso (HS256). Al menos 32 caracteres. */
    JWT_SECRET: z.string({ error: 'missing: copy .env.example to .env' }).min(32, 'must have at least 32 characters'),
    /** Servidor de correo. Sin SMTP_HOST, los mails no salen: quedan en el log (solo fuera de producción). */
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().default('MICROS <no-reply@micros.local>'),
    /** Página que abre el link de recuperar contraseña; se le agrega ?token=... Por defecto, la web. */
    PASSWORD_RESET_URL: z.url().optional(),
    /** Página que abre el link de una invitación; se le agrega ?token=... Por defecto, la web (A-16). */
    INVITATION_URL: z.url().optional(),
    /**
     * Zona horaria de las tareas programadas de toda la base (doc 8), por ejemplo la retención de
     * cada noche. Las de cada empresa usan la zona de la empresa (RNF-19).
     */
    JOBS_TIME_ZONE: z
      .string()
      .refine(isTimeZone, 'must be an IANA time zone, like America/Montevideo')
      .default('America/Montevideo'),
    /**
     * Dónde se buscan los lugares para elegir un destino en el mapa (R-14, D-17). auto: Google si
     * hay GOOGLE_MAPS_API_KEY, si no OpenStreetMap (gratis). none: no busca (lista vacía).
     */
    PLACES_PROVIDER: z.enum(['auto', 'google', 'openstreetmap', 'none']).default('auto'),
    GOOGLE_MAPS_API_KEY: z.string().optional(),
    /**
     * Con qué se calculan las horas de un recorrido por las calles (R-06). auto: Google si hay
     * GOOGLE_MAPS_API_KEY; si no, OSRM si hay OSRM_URL; si no, línea recta. none: línea recta.
     * La línea recta sola es para desarrollo y pruebas: en producción hace falta un proveedor (D-48).
     */
    ROUTES_PROVIDER: z.enum(['auto', 'google', 'osrm', 'none']).default('auto'),
    /** Servidor OSRM propio o contratado. Recibe las coordenadas de las paradas, sin nombres. */
    OSRM_URL: z.url().optional(),
    NOMINATIM_URL: z.url().default('https://nominatim.openstreetmap.org'),
    PHOTON_URL: z.url().default('https://photon.komoot.io'),
    /** Nominatim pide que cada aplicación se identifique; mejor con un contacto, por ejemplo una URL. */
    PLACES_USER_AGENT: z.string().min(1).default('MICROS/2.0'),
    /**
     * Push a los celulares (N-09): expo (el servicio de push de Expo) o none (los avisos quedan solo en
     * la bandeja). EXPO_ACCESS_TOKEN es opcional: hace falta si en Expo se prende «Enhanced Security for
     * Push Notifications».
     */
    PUSH_PROVIDER: z.enum(['expo', 'none']).default('expo'),
    EXPO_PUSH_URL: z.url().default('https://exp.host/--/api/v2/push/send'),
    EXPO_ACCESS_TOKEN: z.string().optional(),
    /** Si este servidor corre las tareas programadas. Con varios servidores, alcanza con que las corra uno. */
    JOBS_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .superRefine((env, ctx) => {
    if (env.PLACES_PROVIDER === 'google' && !env.GOOGLE_MAPS_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['GOOGLE_MAPS_API_KEY'], message: 'required with PLACES_PROVIDER=google' });
    }
    if (env.ROUTES_PROVIDER === 'google' && !env.GOOGLE_MAPS_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['GOOGLE_MAPS_API_KEY'], message: 'required with ROUTES_PROVIDER=google' });
    }
    if (env.ROUTES_PROVIDER === 'osrm' && !env.OSRM_URL) {
      ctx.addIssue({ code: 'custom', path: ['OSRM_URL'], message: 'required with ROUTES_PROVIDER=osrm' });
    }
    if (env.NODE_ENV !== 'production') return;
    if (!env.FRONTEND_URL) {
      ctx.addIssue({ code: 'custom', path: ['FRONTEND_URL'], message: 'required in production' });
    }
    if (EXAMPLE_SECRET.test(env.DATABASE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'uses the example password from .env.example' });
    }
    if (EXAMPLE_SECRET.test(env.JWT_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'uses the example value from .env.example' });
    }
    if (!env.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'required in production (A-08)' });
    }
    const streets = env.ROUTES_PROVIDER !== 'none' && (env.GOOGLE_MAPS_API_KEY || env.OSRM_URL);
    if (!streets) {
      ctx.addIssue({
        code: 'custom',
        path: ['ROUTES_PROVIDER'],
        message: 'google or osrm required in production (D-48)',
      });
    }
  });

type ParsedEnv = z.infer<typeof envSchema>;

export type Config = Omit<ParsedEnv, 'FRONTEND_URL' | 'LOG_LEVEL' | 'PASSWORD_RESET_URL' | 'INVITATION_URL'> & {
  FRONTEND_URL: string[];
  PASSWORD_RESET_URL: string;
  INVITATION_URL: string;
  LOG_LEVEL: NonNullable<ParsedEnv['LOG_LEVEL']>;
  isProduction: boolean;
};

const DEV_FRONTEND_URL = 'http://localhost:5173';

/**
 * Lee y valida la configuración. Si falta algo o es inválido, el servidor no arranca
 * y el error dice qué variable revisar. En producción además exige los secretos reales.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid configuration: ${details}`);
  }
  const env = result.data;
  const frontendUrls = (env.FRONTEND_URL ?? DEV_FRONTEND_URL)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return {
    ...env,
    FRONTEND_URL: frontendUrls,
    PASSWORD_RESET_URL: env.PASSWORD_RESET_URL ?? `${frontendUrls[0] ?? DEV_FRONTEND_URL}/reset-password`,
    INVITATION_URL: env.INVITATION_URL ?? `${frontendUrls[0] ?? DEV_FRONTEND_URL}/invitation`,
    LOG_LEVEL: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    isProduction: env.NODE_ENV === 'production',
  };
}
