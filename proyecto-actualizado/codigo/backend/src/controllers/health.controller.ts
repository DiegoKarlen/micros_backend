import type { Request, Response } from 'express';
import { healthResponseSchema, type HealthResponse } from '@micros/shared';
import type { HealthService } from '../services/health.service';

export function createHealthController(service: HealthService) {
  return {
    /** GET /api/v1/health: 200 si todo anda, 503 si la base no responde (RNF-16). */
    async get(_req: Request, res: Response<HealthResponse>) {
      const health = healthResponseSchema.parse(await service.check());
      res.status(health.status === 'ok' ? 200 : 503).json(health);
    },
  };
}
