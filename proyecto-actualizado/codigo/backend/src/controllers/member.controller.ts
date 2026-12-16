import type { Request, Response } from 'express';
import {
  idSchema,
  listMembersQuerySchema,
  memberDetailSchema,
  memberListSchema,
  memberSchema,
  updateMemberRequestSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { MemberService } from '../services/member.service';

const memberId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createMemberController(members: MemberService) {
  return {
    async list(req: Request, res: Response) {
      res.json(memberListSchema.parse(await members.list(getAccess(res), listMembersQuerySchema.parse(req.query))));
    },

    async get(req: Request, res: Response) {
      res.json(memberDetailSchema.parse(await members.get(getAccess(res), memberId(req))));
    },

    async update(req: Request, res: Response) {
      const member = await members.update(getAccess(res), memberId(req), updateMemberRequestSchema.parse(req.body));
      res.json(memberSchema.parse(member));
    },

    async remove(req: Request, res: Response) {
      await members.deactivate(getAccess(res), memberId(req));
      res.status(204).end();
    },

    async driveMyself(_req: Request, res: Response) {
      res.json(memberSchema.parse(await members.driveMyself(getAccess(res))));
    },
  };
}
