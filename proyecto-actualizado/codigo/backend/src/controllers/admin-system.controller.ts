import type { Request, Response } from 'express';
import {
  adminTermsListSchema,
  idSchema,
  publishTermsRequestSchema,
  termsAcceptanceListSchema,
  termsVersionSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { TermsService } from '../services/terms.service';

/** AdminSystemController (doc 8, módulo 19): las versiones de términos y consentimiento (P-19). */
export function createAdminSystemController(terms: TermsService) {
  return {
    /** GET /admin/terms. */
    async listTerms(_req: Request, res: Response) {
      res.json(adminTermsListSchema.parse(await terms.list()));
    },

    /** POST /admin/terms. */
    async publishTerms(req: Request, res: Response) {
      const input = publishTermsRequestSchema.parse(req.body);
      res.status(201).json(termsVersionSchema.parse(await terms.publish(getAuth(res).userId, input)));
    },

    /** GET /admin/terms/:id/acceptances. */
    async termsAcceptances(req: Request, res: Response) {
      const id = BigInt(idSchema.parse(req.params.id));
      res.json(termsAcceptanceListSchema.parse(await terms.acceptances(id)));
    },
  };
}
