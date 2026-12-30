import type { Request, Response } from 'express';
import {
  closePriceTierRequestSchema,
  createPriceTierRequestSchema,
  idSchema,
  priceTierListSchema,
  priceTierSchema,
} from '@micros/shared';
import type { PriceTierService } from '../services/price-tier.service';

/** AdminMembershipController (doc 8, módulo 19): las franjas de precio y la membresía de las empresas. */
export function createAdminMembershipController(priceTiers: PriceTierService) {
  return {
    /** GET /admin/price-tiers (P-05). */
    async listPriceTiers(_req: Request, res: Response) {
      res.json(priceTierListSchema.parse(await priceTiers.list()));
    },

    /** POST /admin/price-tiers (P-05, RN-11). */
    async createPriceTier(req: Request, res: Response) {
      const input = createPriceTierRequestSchema.parse(req.body);
      res.status(201).json(priceTierSchema.parse(await priceTiers.create(input)));
    },

    /** POST /admin/price-tiers/:id/close (RN-11). */
    async closePriceTier(req: Request, res: Response) {
      const input = closePriceTierRequestSchema.parse(req.body);
      const tier = await priceTiers.close(BigInt(idSchema.parse(req.params.id)), input);
      res.json(priceTierSchema.parse(tier));
    },
  };
}
