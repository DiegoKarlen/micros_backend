import type { Request, Response } from 'express';
import {
  pushDeliveryListQuerySchema,
  pushDeliveryListSchema,
  adminTermsListSchema,
  idSchema,
  parameterListSchema,
  parameterSchema,
  publishTermsRequestSchema,
  termsAcceptanceListSchema,
  termsVersionSchema,
  updateParameterRequestSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { PushService } from '../services/push.service';
import type { ParameterService } from '../services/parameter.service';
import type { TermsService } from '../services/terms.service';

/** AdminSystemController (doc 8, módulo 19): los parámetros (P-09) y las versiones de términos (P-19). */
export function createAdminSystemController(parameters: ParameterService, terms: TermsService, push: PushService) {
  return {
    /** GET /admin/push-deliveries (N-14). */
    async pushDeliveries(req: Request, res: Response) {
      const query = pushDeliveryListQuerySchema.parse(req.query);
      res.json(pushDeliveryListSchema.parse(await push.listDeliveries(query)));
    },

    /** GET /admin/parameters. */
    async listParameters(_req: Request, res: Response) {
      res.json(parameterListSchema.parse(await parameters.list()));
    },

    /** PUT /admin/parameters/:key. */
    async updateParameter(req: Request, res: Response) {
      const { value } = updateParameterRequestSchema.parse(req.body);
      const key = String(req.params.key);
      res.json(parameterSchema.parse(await parameters.set(getAuth(res).userId, key, value)));
    },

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
