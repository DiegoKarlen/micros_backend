import 'dotenv/config';
import { z } from 'zod';

const esquemaEntorno = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PUERTO: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().optional(),
  ORIGEN_CORS: z.string().default('http://localhost:5173'),
});

export const configuracion = esquemaEntorno.parse(process.env);
