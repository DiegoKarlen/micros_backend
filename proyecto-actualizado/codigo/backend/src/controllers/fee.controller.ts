import type { Request, Response } from 'express';
import { feeSettingsSchema, updateFeeSettingsRequestSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { FeeService } from '../services/fee.service';

export function createFeeController(fees: FeeService) {
  return {
    async settings(_req: Request, res: Response) {
      res.json(feeSettingsSchema.parse(await fees.settings(getAccess(res))));
    },

    async updateSettings(req: Request, res: Response) {
      const input = updateFeeSettingsRequestSchema.parse(req.body);
      res.json(feeSettingsSchema.parse(await fees.updateSettings(getAccess(res), input)));
    },
  };
}
