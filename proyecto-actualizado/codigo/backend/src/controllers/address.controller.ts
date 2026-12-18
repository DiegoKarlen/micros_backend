import type { Request, Response } from 'express';
import {
  addressChangeListSchema,
  addressListSchema,
  addressSchema,
  createAddressRequestSchema,
  idSchema,
  listAddressChangesQuerySchema,
  updateAddressRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { AddressService } from '../services/address.service';

/** El id de la ruta: la familia, el domicilio o el cambio pendiente. */
const pathId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createAddressController(addresses: AddressService) {
  return {
    async list(req: Request, res: Response) {
      res.json(addressListSchema.parse(await addresses.list(getAccess(res), pathId(req))));
    },

    async create(req: Request, res: Response) {
      const input = createAddressRequestSchema.parse(req.body);
      res.status(201).json(addressSchema.parse(await addresses.create(getAccess(res), pathId(req), input)));
    },

    async update(req: Request, res: Response) {
      const input = updateAddressRequestSchema.parse(req.body);
      res.json(addressSchema.parse(await addresses.update(getAccess(res), pathId(req), input)));
    },

    async deactivate(req: Request, res: Response) {
      await addresses.deactivate(getAccess(res), pathId(req));
      res.status(204).end();
    },

    async listPendingChanges(req: Request, res: Response) {
      const query = listAddressChangesQuerySchema.parse(req.query);
      res.json(addressChangeListSchema.parse(await addresses.listPendingChanges(getAccess(res), query)));
    },

    async accept(req: Request, res: Response) {
      res.json(addressSchema.parse(await addresses.accept(getAccess(res), pathId(req))));
    },

    async reject(req: Request, res: Response) {
      await addresses.reject(getAccess(res), pathId(req));
      res.status(204).end();
    },
  };
}
