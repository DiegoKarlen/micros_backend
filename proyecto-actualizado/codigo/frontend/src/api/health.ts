import { healthResponseSchema, type HealthResponse } from '@micros/shared';

/** Consulta `GET /api/v1/health` del backend y valida la respuesta con el esquema compartido. */
export async function fetchHealth(apiUrl: string, fetchFn: typeof fetch = fetch): Promise<HealthResponse> {
  const response = await fetchFn(`${apiUrl}/api/v1/health`);
  if (!response.ok) throw new Error(`Health check failed with status ${response.status}`);
  return healthResponseSchema.parse(await response.json());
}
