import type { Request, Response } from 'express';
import { idSchema, notificationListQuerySchema, notificationListSchema, unreadCountSchema } from '@micros/shared';
import { getAccess } from '../middleware/authorize';
import type { NotificationService } from '../services/notification.service';

export function createNotificationController(notifications: NotificationService) {
  return {
    async list(req: Request, res: Response) {
      const query = notificationListQuerySchema.parse(req.query);
      res.json(notificationListSchema.parse(await notifications.list(getAccess(res), query)));
    },

    async unreadCount(_req: Request, res: Response) {
      res.json(unreadCountSchema.parse({ count: await notifications.unreadCount(getAccess(res)) }));
    },

    async markRead(req: Request, res: Response) {
      await notifications.markRead(getAccess(res), BigInt(idSchema.parse(req.params.id)));
      res.status(204).end();
    },

    async markAllRead(_req: Request, res: Response) {
      await notifications.markAllRead(getAccess(res));
      res.status(204).end();
    },
  };
}
