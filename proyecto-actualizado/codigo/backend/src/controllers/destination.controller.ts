import type { Request, Response } from 'express';
import {
  createDestinationRequestSchema,
  destinationListSchema,
  destinationSchema,
  idSchema,
  listDestinationsQuerySchema,
  placeListSchema,
  searchPlacesQuerySchema,
  updateDestinationRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { DestinationService } from '../services/destination.service';

const destinationId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createDestinationController(destinations: DestinationService) {
  return {
    async list(req: Request, res: Response) {
      const query = listDestinationsQuerySchema.parse(req.query);
      res.json(destinationListSchema.parse(await destinations.list(getAccess(res), query)));
    },

    async searchPlaces(req: Request, res: Response) {
      const query = searchPlacesQuerySchema.parse(req.query);
      res.json(placeListSchema.parse(await destinations.searchPlaces(getAccess(res), query)));
    },

    async create(req: Request, res: Response) {
      const destination = await destinations.create(getAccess(res), createDestinationRequestSchema.parse(req.body));
      res.status(201).json(destinationSchema.parse(destination));
    },

    async update(req: Request, res: Response) {
      const input = updateDestinationRequestSchema.parse(req.body);
      res.json(destinationSchema.parse(await destinations.update(getAccess(res), destinationId(req), input)));
    },

    async deactivate(req: Request, res: Response) {
      res.json(destinationSchema.parse(await destinations.setActive(getAccess(res), destinationId(req), false)));
    },

    async activate(req: Request, res: Response) {
      res.json(destinationSchema.parse(await destinations.setActive(getAccess(res), destinationId(req), true)));
    },
  };
}
