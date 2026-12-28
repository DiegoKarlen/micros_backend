import type { Request, Response } from 'express';
import {
  cancelTripRequestSchema,
  exportTripsQuerySchema,
  fleetSchema,
  idSchema,
  listTripsQuerySchema,
  startTripRequestSchema,
  todayTripsSchema,
  tripListSchema,
  tripLocationsRequestSchema,
  tripLocationsResultSchema,
  tripMarksRequestSchema,
  tripMarksResultSchema,
  tripPathSchema,
  tripPendingSchema,
  tripSchema,
  tripStopActionRequestSchema,
  type Trip,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { ExportService } from '../services/export.service';
import type { LocationService } from '../services/location.service';
import type { MarkService } from '../services/mark.service';
import type { TripService } from '../services/trip.service';

const param = (req: Request, name: 'id' | 'tripStopId' = 'id') => BigInt(idSchema.parse(req.params[name]));

/** TripController (doc 8, módulo 12). */
export function createTripController(deps: {
  trips: TripService;
  marks: MarkService;
  locations: LocationService;
  exports: ExportService;
}) {
  const { trips, marks, locations, exports } = deps;
  const send = async (res: Response, trip: Promise<Trip>) => {
    res.json(tripSchema.parse(await trip));
  };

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

    get: (req: Request, res: Response) => send(res, trips.get(getAccess(res), param(req))),

    async fleet(_req: Request, res: Response) {
      res.json(fleetSchema.parse(await trips.fleet(getAccess(res))));
    },

    async list(req: Request, res: Response) {
      const query = listTripsQuerySchema.parse(req.query);
      res.json(tripListSchema.parse(await trips.list(getAccess(res), query)));
    },

    /** H-07: el Excel se baja como archivo, con su nombre. */
    async export(req: Request, res: Response) {
      const query = exportTripsQuerySchema.parse(req.query);
      const file = await exports.trips(getAccess(res), query);
      res.type(file.contentType).attachment(file.filename).send(file.content);
    },

    async mark(req: Request, res: Response) {
      const input = tripMarksRequestSchema.parse(req.body);
      res.json(tripMarksResultSchema.parse(await marks.mark(getAccess(res), param(req), input)));
    },

    arrive: (req: Request, res: Response) =>
      send(
        res,
        marks.arrive(
          getAccess(res),
          param(req),
          param(req, 'tripStopId'),
          tripStopActionRequestSchema.parse(req.body ?? {}),
        ),
      ),

    depart: (req: Request, res: Response) =>
      send(
        res,
        marks.depart(
          getAccess(res),
          param(req),
          param(req, 'tripStopId'),
          tripStopActionRequestSchema.parse(req.body ?? {}),
        ),
      ),

    async pending(req: Request, res: Response) {
      res.json(tripPendingSchema.parse(await trips.pending(getAccess(res), param(req))));
    },

    finish: (req: Request, res: Response) => send(res, trips.finish(getAccess(res), param(req))),

    async locate(req: Request, res: Response) {
      const input = tripLocationsRequestSchema.parse(req.body);
      res.json(tripLocationsResultSchema.parse(await locations.save(getAccess(res), param(req), input)));
    },

    async path(req: Request, res: Response) {
      res.json(tripPathSchema.parse(await locations.path(getAccess(res), param(req))));
    },

    cancel: (req: Request, res: Response) =>
      send(res, trips.cancel(getAccess(res), param(req), cancelTripRequestSchema.parse(req.body ?? {}))),
  };
}
