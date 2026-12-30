import type { Request, Response } from 'express';
import { membershipMonthListSchema, membershipPlanSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { MembershipService } from '../services/membership.service';

/** MembershipController (doc 8, módulo 17): lo que ve la empresa de su membresía. */
export function createMembershipController(membership: MembershipService) {
  return {
    /** GET /membership/plan (P-17). */
    async plan(_req: Request, res: Response) {
      res.json(membershipPlanSchema.parse(await membership.plan(getAccess(res))));
    },

    /** GET /membership/months (P-07). */
    async months(_req: Request, res: Response) {
      res.json(membershipMonthListSchema.parse(await membership.months(getAccess(res))));
    },
  };
}
