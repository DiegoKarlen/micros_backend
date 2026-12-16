import type { Request, Response } from 'express';
import {
  acceptInvitationRequestSchema,
  companySessionResponseSchema,
  createInvitationRequestSchema,
  idSchema,
  invitationLinkResponseSchema,
  invitationListSchema,
  invitationPreviewSchema,
  invitationTokenSchema,
  listInvitationsQuerySchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import { getAccess } from '../middleware/authorize';
import type { InvitationService } from '../services/invitation.service';

const invitationId = (req: Request) => BigInt(idSchema.parse(req.params.id));

/** InvitationController (doc 8, módulo 6). */
export function createInvitationController(invitations: InvitationService) {
  return {
    async create(req: Request, res: Response) {
      const created = await invitations.create(getAccess(res), createInvitationRequestSchema.parse(req.body));
      res.status(201).json(invitationLinkResponseSchema.parse(created));
    },

    async list(req: Request, res: Response) {
      const list = await invitations.list(getAccess(res), listInvitationsQuerySchema.parse(req.query));
      res.json(invitationListSchema.parse(list));
    },

    async resend(req: Request, res: Response) {
      res.json(invitationLinkResponseSchema.parse(await invitations.resend(getAccess(res), invitationId(req))));
    },

    async cancel(req: Request, res: Response) {
      await invitations.cancel(getAccess(res), invitationId(req));
      res.status(204).end();
    },

    async preview(req: Request, res: Response) {
      const preview = await invitations.preview(invitationTokenSchema.parse(req.params.token));
      res.json(invitationPreviewSchema.parse(preview));
    },

    async accept(req: Request, res: Response) {
      const { token } = acceptInvitationRequestSchema.parse(req.body);
      res.json(companySessionResponseSchema.parse(await invitations.accept(getAuth(res), token)));
    },
  };
}
