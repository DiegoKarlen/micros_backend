import type { Request, Response } from 'express';
import {
  createPassengerRequestSchema,
  createPassengerResponseSchema,
  familyMemberListSchema,
  idSchema,
  listPassengersQuerySchema,
  passengerDetailSchema,
  passengerListSchema,
  passengerSchema,
  setDocumentRequestSchema,
  setWeeklyPlanRequestSchema,
  updatePassengerRequestSchema,
  weeklyPlanSchema,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { PassengerService } from '../services/passenger.service';
import type { WeeklyPlanService } from '../services/weekly-plan.service';

const passengerId = (req: Request) => BigInt(idSchema.parse(req.params.id));

export function createPassengerController(passengers: PassengerService, weeklyPlans: WeeklyPlanService) {
  return {
    async list(req: Request, res: Response) {
      const query = listPassengersQuerySchema.parse(req.query);
      res.json(passengerListSchema.parse(await passengers.list(getAccess(res), query)));
    },

    async get(req: Request, res: Response) {
      res.json(passengerDetailSchema.parse(await passengers.get(getAccess(res), passengerId(req))));
    },

    async create(req: Request, res: Response) {
      const created = await passengers.create(getAccess(res), createPassengerRequestSchema.parse(req.body));
      res.status(201).json(createPassengerResponseSchema.parse(created));
    },

    async update(req: Request, res: Response) {
      const input = updatePassengerRequestSchema.parse(req.body);
      res.json(passengerSchema.parse(await passengers.update(getAccess(res), passengerId(req), input)));
    },

    async setDocument(req: Request, res: Response) {
      const input = setDocumentRequestSchema.parse(req.body);
      res.json(passengerSchema.parse(await passengers.setDocument(getAccess(res), passengerId(req), input)));
    },

    async deactivate(req: Request, res: Response) {
      await passengers.deactivate(getAccess(res), passengerId(req));
      res.status(204).end();
    },

    async activate(req: Request, res: Response) {
      res.json(passengerSchema.parse(await passengers.activate(getAccess(res), passengerId(req))));
    },

    async listFamilyMembers(req: Request, res: Response) {
      const members = await passengers.listFamilyMembers(getAccess(res), passengerId(req));
      res.json(familyMemberListSchema.parse(members));
    },

    async removeFamilyMember(req: Request, res: Response) {
      const userId = BigInt(idSchema.parse(req.params.userId));
      await passengers.removeFamilyMember(getAccess(res), passengerId(req), userId);
      res.status(204).end();
    },

    async getWeeklyPlan(req: Request, res: Response) {
      res.json(weeklyPlanSchema.parse(await weeklyPlans.get(getAccess(res), passengerId(req))));
    },

    async setWeeklyPlan(req: Request, res: Response) {
      const input = setWeeklyPlanRequestSchema.parse(req.body);
      res.json(weeklyPlanSchema.parse(await weeklyPlans.replace(getAccess(res), passengerId(req), input)));
    },
  };
}
