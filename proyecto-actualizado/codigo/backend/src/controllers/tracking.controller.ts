import type { Request, Response } from 'express';
import { idSchema, trackingSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { TrackingService } from '../services/tracking.service';

/** TrackingController (doc 8, módulo 13). */
export function createTrackingController(tracking: TrackingService) {
  return {
    async passenger(req: Request, res: Response) {
      const passengerId = BigInt(idSchema.parse(req.params.id));
      res.json(trackingSchema.parse(await tracking.passenger(getAccess(res), passengerId)));
    },
  };
}
