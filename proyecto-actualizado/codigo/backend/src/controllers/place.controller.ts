import type { Request, Response } from 'express';
import { placeListSchema, searchPlacesQuerySchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { PlaceService } from '../services/place.service';

export function createPlaceController(places: PlaceService) {
  return {
    async search(req: Request, res: Response) {
      const query = searchPlacesQuerySchema.parse(req.query);
      res.json(placeListSchema.parse(await places.search(getAccess(res), query)));
    },
  };
}
