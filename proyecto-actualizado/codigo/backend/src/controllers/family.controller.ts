import type { Request, Response } from 'express';
import { familySchema, idSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { FamilyService } from '../services/family.service';

const familyId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createFamilyController(families: FamilyService) {
  return {
    async get(req: Request, res: Response) {
      res.json(familySchema.parse(await families.get(getAccess(res), familyId(req))));
    },

    async confirmDetails(req: Request, res: Response) {
      res.json(familySchema.parse(await families.confirmDetails(getAccess(res), familyId(req))));
    },
  };
}
