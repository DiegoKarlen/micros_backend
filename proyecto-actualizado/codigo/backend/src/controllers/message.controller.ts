import type { Request, Response } from 'express';
import {
  idSchema,
  messageDetailSchema,
  messageListQuerySchema,
  messageListSchema,
  messageSchema,
  replyMessageRequestSchema,
  sendMessageRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { MessageService } from '../services/message.service';

const messageId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createMessageController(messages: MessageService) {
  return {
    async list(req: Request, res: Response) {
      const query = messageListQuerySchema.parse(req.query);
      res.json(messageListSchema.parse(await messages.list(getAccess(res), query)));
    },

    async send(req: Request, res: Response) {
      const input = sendMessageRequestSchema.parse(req.body);
      const { message, created } = await messages.send(getAccess(res), input);
      // El mismo envío otra vez (sin señal, el celular lo repite) devuelve el mismo mensaje (V-13).
      res.status(created ? 201 : 200).json(messageSchema.parse(message));
    },

    async get(req: Request, res: Response) {
      res.json(messageDetailSchema.parse(await messages.get(getAccess(res), messageId(req))));
    },

    async reply(req: Request, res: Response) {
      const input = replyMessageRequestSchema.parse(req.body);
      res.status(201).json(messageSchema.parse(await messages.reply(getAccess(res), messageId(req), input)));
    },

    async markRead(req: Request, res: Response) {
      await messages.markRead(getAccess(res), messageId(req));
      res.status(204).end();
    },
  };
}
