import type { Request, Response } from 'express';
import { changeLogListSchema, listChangeLogQuerySchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { ChangeLogService } from '../services/change-log.service';

export function createChangeLogController(changeLog: ChangeLogService) {
  return {
    async list(req: Request, res: Response) {
      const query = listChangeLogQuerySchema.parse(req.query);
      res.json(changeLogListSchema.parse(await changeLog.list(getAccess(res), query)));
    },
  };
}
