import type { Request, Response } from 'express';
import {
  createVehicleRequestSchema,
  idSchema,
  listVehiclesQuerySchema,
  updateVehicleRequestSchema,
  vehicleListSchema,
  vehicleSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { VehicleService } from '../services/vehicle.service';

const vehicleId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createVehicleController(vehicles: VehicleService) {
  return {
    async list(req: Request, res: Response) {
      res.json(vehicleListSchema.parse(await vehicles.list(getAccess(res), listVehiclesQuerySchema.parse(req.query))));
    },

    async get(req: Request, res: Response) {
      res.json(vehicleSchema.parse(await vehicles.get(getAccess(res), vehicleId(req))));
    },

    async create(req: Request, res: Response) {
      const vehicle = await vehicles.create(getAccess(res), createVehicleRequestSchema.parse(req.body));
      res.status(201).json(vehicleSchema.parse(vehicle));
    },

    async update(req: Request, res: Response) {
      const vehicle = await vehicles.update(getAccess(res), vehicleId(req), updateVehicleRequestSchema.parse(req.body));
      res.json(vehicleSchema.parse(vehicle));
    },

    async deactivate(req: Request, res: Response) {
      res.json(vehicleSchema.parse(await vehicles.setActive(getAccess(res), vehicleId(req), false)));
    },

    async activate(req: Request, res: Response) {
      res.json(vehicleSchema.parse(await vehicles.setActive(getAccess(res), vehicleId(req), true)));
    },
  };
}
