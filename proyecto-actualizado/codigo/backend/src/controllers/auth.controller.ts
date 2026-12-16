import type { Request, Response } from 'express';
import {
  activeCompanyRequestSchema,
  authTokensSchema,
  companySessionResponseSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  refreshRequestSchema,
  registerRequestSchema,
  resetPasswordRequestSchema,
  sessionResponseSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { AuthService } from '../services/auth.service';
import type { CompanyService } from '../services/company.service';
import type { SessionService } from '../services/session.service';

export function createAuthController(auth: AuthService, sessions: SessionService, companies: CompanyService) {
  return {
    async register(req: Request, res: Response) {
      const session = await auth.register(registerRequestSchema.parse(req.body));
      res.status(201).json(sessionResponseSchema.parse(session));
    },

    async login(req: Request, res: Response) {
      const session = await auth.login(loginRequestSchema.parse(req.body), req.ip ?? 'unknown');
      res.json(sessionResponseSchema.parse(session));
    },

    async refresh(req: Request, res: Response) {
      const { refreshToken } = refreshRequestSchema.parse(req.body);
      res.json(authTokensSchema.parse(await sessions.refresh(refreshToken)));
    },

    async logout(_req: Request, res: Response) {
      await sessions.logout(getAuth(res));
      res.status(204).end();
    },

    async logoutAll(_req: Request, res: Response) {
      await sessions.logoutOthers(getAuth(res));
      res.status(204).end();
    },

    async forgotPassword(req: Request, res: Response) {
      await auth.forgotPassword(forgotPasswordRequestSchema.parse(req.body));
      res.status(204).end();
    },

    async activeCompany(req: Request, res: Response) {
      const { companyId } = activeCompanyRequestSchema.parse(req.body);
      const session = await companies.selectActive(getAuth(res), BigInt(companyId));
      res.json(companySessionResponseSchema.parse(session));
    },

    async resetPassword(req: Request, res: Response) {
      await auth.resetPassword(resetPasswordRequestSchema.parse(req.body));
      res.status(204).end();
    },
  };
}
