import { z } from 'zod';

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
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    if (!env.FRONTEND_URL) {
      ctx.addIssue({ code: 'custom', path: ['FRONTEND_URL'], message: 'required in production' });
    }
    if (EXAMPLE_SECRET.test(env.DATABASE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'uses the example password from .env.example' });
    }
  });

type ParsedEnv = z.infer<typeof envSchema>;

export type Config = Omit<ParsedEnv, 'FRONTEND_URL' | 'LOG_LEVEL'> & {
  FRONTEND_URL: string[];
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
  return {
    ...env,
    FRONTEND_URL: (env.FRONTEND_URL ?? DEV_FRONTEND_URL)
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    LOG_LEVEL: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    isProduction: env.NODE_ENV === 'production',
  };
}
