import type { Request, Response } from 'express';
import { currentTermsSchema, idSchema } from '@micros/shared';
import { findAuth, getAuth } from '../middleware/auth';
import type { TermsService } from '../services/terms.service';

/** TermsController (doc 8, módulo 3): las versiones vigentes y aceptarlas (A-15, F-02). */
export function createTermsController(terms: TermsService) {
  return {
    /** GET /terms/current: público; con sesión, dice qué le falta aceptar. */
    async current(_req: Request, res: Response) {
      res.json(currentTermsSchema.parse(await terms.current(findAuth(res)?.userId ?? null)));
    },

    /** POST /terms/:id/accept (F-02, RN-72). */
    async accept(req: Request, res: Response) {
      const id = BigInt(idSchema.parse(req.params.id));
      res.json(currentTermsSchema.parse(await terms.accept(getAuth(res).userId, id)));
    },
  };
}
