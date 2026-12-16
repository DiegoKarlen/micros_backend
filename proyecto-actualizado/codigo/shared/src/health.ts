import { z } from 'zod';

/** Respuesta de `GET /api/v1/health` (RNF-16): 200 si la API y la base andan, 503 si la base no responde. */
export const healthResponseSchema = z
  .object({
    status: z.enum(['ok', 'degraded']).describe('ok si todo anda; degraded si la base no responde'),
    database: z.enum(['up', 'down']),
  })
  .meta({ id: 'HealthResponse' });

export type HealthResponse = z.infer<typeof healthResponseSchema>;
