import type { Request, Response } from 'express';
import {
  createQuickMessageRequestSchema,
  idSchema,
  quickMessageListSchema,
  quickMessageSchema,
  updateQuickMessageRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { QuickMessageService } from '../services/quick-message.service';

const quickMessageId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createQuickMessageController(quickMessages: QuickMessageService) {
  return {
    async list(_req: Request, res: Response) {
      res.json(quickMessageListSchema.parse(await quickMessages.list(getAccess(res))));
    },

    async create(req: Request, res: Response) {
      const input = createQuickMessageRequestSchema.parse(req.body);
      res.status(201).json(quickMessageSchema.parse(await quickMessages.create(getAccess(res), input)));
    },

    async update(req: Request, res: Response) {
      const input = updateQuickMessageRequestSchema.parse(req.body);
      res.json(quickMessageSchema.parse(await quickMessages.update(getAccess(res), quickMessageId(req), input)));
    },

    async deactivate(req: Request, res: Response) {
      await quickMessages.deactivate(getAccess(res), quickMessageId(req));
      res.status(204).end();
    },
  };
}
