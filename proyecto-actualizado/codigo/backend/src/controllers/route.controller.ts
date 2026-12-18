import type { Request, Response } from 'express';
import {
  assignPassengersRequestSchema,
  createRouteRequestSchema,
  createStopRequestSchema,
  idSchema,
  listRoutesQuerySchema,
  routeAssignmentListSchema,
  routeDayQuerySchema,
  routeDaySchema,
  routeDetailSchema,
  routeListSchema,
  setRouteDestinationsRequestSchema,
  setStopOrderRequestSchema,
  updateAssignmentRequestSchema,
  updateRouteRequestSchema,
  updateStopRequestSchema,
  type RouteDetail,
} from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { DayPlanService } from '../services/day-plan.service';
import type { RouteAssignmentService } from '../services/route-assignment.service';
import type { RouteService } from '../services/route.service';
import type { StopService } from '../services/stop.service';

const param = (req: Request, name: 'id' | 'passengerId' | 'stopId') => BigInt(idSchema.parse(req.params[name]));

export function createRouteController(deps: {
  routes: RouteService;
  stops: StopService;
  routeAssignments: RouteAssignmentService;
  dayPlans: DayPlanService;
}) {
  const { routes, stops, routeAssignments, dayPlans } = deps;
  const send = async (res: Response, route: Promise<RouteDetail>) => {
    res.json(routeDetailSchema.parse(await route));
  };

  return {
    async list(req: Request, res: Response) {
      const query = listRoutesQuerySchema.parse(req.query);
      res.json(routeListSchema.parse(await routes.list(getAccess(res), query)));
    },

    async create(req: Request, res: Response) {
      const input = createRouteRequestSchema.parse(req.body);
      res.status(201).json(routeDetailSchema.parse(await routes.create(getAccess(res), input)));
    },

    get: async (req: Request, res: Response) => send(res, routes.get(getAccess(res), param(req, 'id'))),

    update: async (req: Request, res: Response) => {
      const input = updateRouteRequestSchema.parse(req.body);
      await send(res, routes.update(getAccess(res), param(req, 'id'), input));
    },

    setDestinations: async (req: Request, res: Response) => {
      const input = setRouteDestinationsRequestSchema.parse(req.body);
      await send(res, routes.setDestinations(getAccess(res), param(req, 'id'), input));
    },

    confirm: async (req: Request, res: Response) => send(res, routes.confirm(getAccess(res), param(req, 'id'))),

    setActive: (active: boolean) => async (req: Request, res: Response) =>
      send(res, routes.setActive(getAccess(res), param(req, 'id'), active)),

    async delete(req: Request, res: Response) {
      await routes.delete(getAccess(res), param(req, 'id'));
      res.status(204).end();
    },

    async getDay(req: Request, res: Response) {
      const { date } = routeDayQuerySchema.parse(req.query);
      res.json(routeDaySchema.parse(await dayPlans.getDay(getAccess(res), param(req, 'id'), date)));
    },

    async listPassengers(req: Request, res: Response) {
      const list = await routeAssignments.listPassengers(getAccess(res), param(req, 'id'));
      res.json(routeAssignmentListSchema.parse(list));
    },

    assignPassengers: async (req: Request, res: Response) => {
      const input = assignPassengersRequestSchema.parse(req.body);
      await send(res, routeAssignments.assignPassengers(getAccess(res), param(req, 'id'), input));
    },

    updateAssignment: async (req: Request, res: Response) => {
      const input = updateAssignmentRequestSchema.parse(req.body);
      const ids = [param(req, 'id'), param(req, 'passengerId')] as const;
      await send(res, routeAssignments.updateAssignment(getAccess(res), ...ids, input));
    },

    removePassenger: async (req: Request, res: Response) =>
      send(res, routeAssignments.removePassenger(getAccess(res), param(req, 'id'), param(req, 'passengerId'))),

    setStopOrder: async (req: Request, res: Response) => {
      const input = setStopOrderRequestSchema.parse(req.body);
      await send(res, stops.setStopOrder(getAccess(res), param(req, 'id'), input));
    },

    async createStop(req: Request, res: Response) {
      const input = createStopRequestSchema.parse(req.body);
      const route = await stops.createStop(getAccess(res), param(req, 'id'), input);
      res.status(201).json(routeDetailSchema.parse(route));
    },

    updateStop: async (req: Request, res: Response) => {
      const input = updateStopRequestSchema.parse(req.body);
      await send(res, stops.updateStop(getAccess(res), param(req, 'id'), param(req, 'stopId'), input));
    },

    removeStop: async (req: Request, res: Response) =>
      send(res, stops.removeStop(getAccess(res), param(req, 'id'), param(req, 'stopId'))),
  };
}
