import type { Request, Response } from 'express';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  updateMeRequestSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { AccountService } from '../services/account.service';

export function createAccountController(accounts: AccountService) {
  return {
    async get(_req: Request, res: Response) {
      res.json(meResponseSchema.parse(await accounts.getMe(getAuth(res).userId)));
    },

    async update(req: Request, res: Response) {
      const me = await accounts.updateMe(getAuth(res), updateMeRequestSchema.parse(req.body));
      res.json(meResponseSchema.parse(me));
    },

    async changePassword(req: Request, res: Response) {
      await accounts.changePassword(getAuth(res), changePasswordRequestSchema.parse(req.body));
      res.status(204).end();
    },

    async remove(req: Request, res: Response) {
      await accounts.deleteAccount(getAuth(res), deleteAccountRequestSchema.parse(req.body ?? {}));
      res.status(204).end();
    },
  };
}
