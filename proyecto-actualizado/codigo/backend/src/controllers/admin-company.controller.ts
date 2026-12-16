import type { Request, Response } from 'express';
import { companySessionResponseSchema, idSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { CompanyService } from '../services/company.service';

/** AdminCompanyController (doc 8, módulo 19): las empresas vistas por el administrador del sistema. */
export function createAdminCompanyController(companies: CompanyService) {
  return {
    /** POST /admin/companies/:id/enter (P-12). */
    async enter(req: Request, res: Response) {
      const companyId = BigInt(idSchema.parse(req.params.id));
      const session = await companies.enterAsSystemAdmin(getAccess(res), companyId);
      res.json(companySessionResponseSchema.parse(session));
    },
  };
}
