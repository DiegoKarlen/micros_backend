import { z } from 'zod';

const databaseSchema = z.object({
  DATABASE_URL: z
    .string({ error: 'missing: copy .env.example to .env' })
    .regex(/^mysql:\/\/.+/, 'must be a mysql:// connection URL'),
});

export type DatabaseConfig = z.infer<typeof databaseSchema>;

/** Lee y valida la conexión a MySQL (variable DATABASE_URL). */
export function loadDatabaseConfig(source: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const result = databaseSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid database configuration: ${details}`);
  }
  return result.data;
}
