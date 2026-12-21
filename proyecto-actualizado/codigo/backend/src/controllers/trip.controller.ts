import type { Request, Response } from 'express';
import { idSchema, startTripRequestSchema, todayTripsSchema, tripSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { TripService } from '../services/trip.service';

const param = (req: Request) => BigInt(idSchema.parse(req.params.id));

/** TripController (doc 8, módulo 12). */
export function createTripController(deps: { trips: TripService }) {
  const { trips } = deps;
  return {
    async today(_req: Request, res: Response) {
      res.json(todayTripsSchema.parse(await trips.today(getAccess(res))));
    },

    async start(req: Request, res: Response) {
      const input = startTripRequestSchema.parse(req.body);
      const { trip, created } = await trips.start(getAccess(res), input);
      // El mismo pedido otra vez (sin señal, el celular lo repite) devuelve el mismo viaje (V-03).
      res.status(created ? 201 : 200).json(tripSchema.parse(trip));
    },

    async get(req: Request, res: Response) {
      res.json(tripSchema.parse(await trips.get(getAccess(res), param(req))));
    },
  };
}
