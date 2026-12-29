import type { Request, Response } from 'express';
import {
  familyFeeSchema,
  feeFamiliesQuerySchema,
  feeFamiliesResponseSchema,
  feeSettingsSchema,
  idSchema,
  recordFeePaymentRequestSchema,
  updateFamilyFeeRequestSchema,
  updateFeeSettingsRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { FeeService } from '../services/fee.service';

const idOf = (req: Request, name: string) => BigInt(idSchema.parse(req.params[name]));

export function createFeeController(fees: FeeService) {
  return {
    async settings(_req: Request, res: Response) {
      res.json(feeSettingsSchema.parse(await fees.settings(getAccess(res))));
    },

    async updateSettings(req: Request, res: Response) {
      const input = updateFeeSettingsRequestSchema.parse(req.body);
      res.json(feeSettingsSchema.parse(await fees.updateSettings(getAccess(res), input)));
    },

    async families(req: Request, res: Response) {
      const query = feeFamiliesQuerySchema.parse(req.query);
      res.json(feeFamiliesResponseSchema.parse(await fees.families(getAccess(res), query)));
    },

    async exportFamilies(req: Request, res: Response) {
      const file = await fees.exportFamilies(getAccess(res), feeFamiliesQuerySchema.parse(req.query));
      res.type(file.contentType).attachment(file.filename).send(file.content);
    },

    async family(req: Request, res: Response) {
      res.json(familyFeeSchema.parse(await fees.family(getAccess(res), idOf(req, 'familyId'))));
    },

    async updateFamily(req: Request, res: Response) {
      const input = updateFamilyFeeRequestSchema.parse(req.body);
      res.json(familyFeeSchema.parse(await fees.updateFamily(getAccess(res), idOf(req, 'familyId'), input)));
    },

    async recordPayment(req: Request, res: Response) {
      const input = recordFeePaymentRequestSchema.parse(req.body ?? {});
      const fee = await fees.recordPayment(getAccess(res), idOf(req, 'familyId'), input);
      res.status(201).json(familyFeeSchema.parse(fee));
    },

    async undoPayment(req: Request, res: Response) {
      res.json(familyFeeSchema.parse(await fees.undoPayment(getAccess(res), idOf(req, 'paymentId'))));
    },
  };
}
