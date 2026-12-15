import type { Request, Response } from 'express';
import { healthResponseSchema, type HealthResponse } from '@micros/shared';

export function getHealth(_req: Request, res: Response<HealthResponse>) {
  res.json(healthResponseSchema.parse({ status: 'ok' }));
}
