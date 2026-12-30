import type { Request, Response } from 'express';
import {
  adminFleetQuerySchema,
  adminFleetSchema,
  adminCompanyListQuerySchema,
  adminCompanyListSchema,
  adminCompanySchema,
  companySessionResponseSchema,
  idSchema,
  updateCompanyStatusRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { CompanyService } from '../services/company.service';
import type { TripService } from '../services/trip.service';

/** AdminCompanyController (doc 8, módulo 19): las empresas vistas por el administrador del sistema. */
export function createAdminCompanyController(companies: CompanyService, trips: TripService) {
  return {
    /** GET /admin/trips-in-progress (P-13). */
    async fleet(req: Request, res: Response) {
      const query = adminFleetQuerySchema.parse(req.query);
      res.json(adminFleetSchema.parse(await trips.fleetForSystemAdmin(query)));
    },

    /** GET /admin/companies (P-03). */
    async list(req: Request, res: Response) {
      const query = adminCompanyListQuerySchema.parse(req.query);
      res.json(adminCompanyListSchema.parse(await companies.listForSystemAdmin(query)));
    },

    /** GET /admin/companies/:id (P-03). */
    async get(req: Request, res: Response) {
      const company = await companies.getForSystemAdmin(BigInt(idSchema.parse(req.params.id)));
      res.json(adminCompanySchema.parse(company));
    },

    /** PATCH /admin/companies/:id/status (P-02). */
    async setStatus(req: Request, res: Response) {
      const companyId = BigInt(idSchema.parse(req.params.id));
      const { status } = updateCompanyStatusRequestSchema.parse(req.body);
      res.json(adminCompanySchema.parse(await companies.setStatusForSystemAdmin(getAccess(res), companyId, status)));
    },

    /** POST /admin/companies/:id/enter (P-12). */
    async enter(req: Request, res: Response) {
      const companyId = BigInt(idSchema.parse(req.params.id));
      const session = await companies.enterAsSystemAdmin(getAccess(res), companyId);
      res.json(companySessionResponseSchema.parse(session));
    },
  };
}
