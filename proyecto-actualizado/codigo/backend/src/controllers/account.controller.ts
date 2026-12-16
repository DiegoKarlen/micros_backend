import type { Request, Response } from 'express';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  updateMeRequestSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { UserService } from '../services/user.service';

export function createAccountController(users: UserService) {
  return {
    async get(_req: Request, res: Response) {
      res.json(meResponseSchema.parse(await users.getMe(getAuth(res).userId)));
    },

    async update(req: Request, res: Response) {
      const me = await users.updateMe(getAuth(res), updateMeRequestSchema.parse(req.body));
      res.json(meResponseSchema.parse(me));
    },

    async changePassword(req: Request, res: Response) {
      await users.changePassword(getAuth(res), changePasswordRequestSchema.parse(req.body));
      res.status(204).end();
    },

    async remove(req: Request, res: Response) {
      await users.deleteAccount(getAuth(res), deleteAccountRequestSchema.parse(req.body ?? {}));
      res.status(204).end();
    },
  };
}
