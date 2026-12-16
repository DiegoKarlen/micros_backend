import type { Request, Response } from 'express';
import {
  companySchema,
  companySessionResponseSchema,
  idSchema,
  registerCompanyRequestSchema,
  updateCompanyRequestSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import { getAccess } from '../middleware/authorize';
import type { CompanyService } from '../services/company.service';

export function createCompanyController(companies: CompanyService) {
  return {
    async register(req: Request, res: Response) {
      const session = await companies.register(getAuth(res), registerCompanyRequestSchema.parse(req.body));
      res.status(201).json(companySessionResponseSchema.parse(session));
    },

    async getCurrent(_req: Request, res: Response) {
      res.json(companySchema.parse(await companies.getCurrent(getAccess(res))));
    },

    async updateCurrent(req: Request, res: Response) {
      const company = await companies.updateCurrent(getAccess(res), updateCompanyRequestSchema.parse(req.body));
      res.json(companySchema.parse(company));
    },

    /** POST /admin/companies/:id/enter (P-12). */
    async enter(req: Request, res: Response) {
      const companyId = BigInt(idSchema.parse(req.params.id));
      const session = await companies.enterAsSystemAdmin(getAccess(res), companyId);
      res.json(companySessionResponseSchema.parse(session));
    },
  };
}
