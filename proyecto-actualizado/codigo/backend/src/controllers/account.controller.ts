import type { Request, Response } from 'express';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  notificationPreferencesSchema,
  registerDeviceRequestSchema,
  updateNotificationPreferencesRequestSchema,
  updateMeRequestSchema,
} from '@micros/shared';
import { getAuth } from '../middleware/auth';
import type { DeviceService } from '../services/device.service';
import type { NotificationPreferenceService } from '../services/notification-preference.service';
import type { UserService } from '../services/user.service';

export function createAccountController(
  users: UserService,
  devices: DeviceService,
  preferences: NotificationPreferenceService,
) {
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

    async registerDevice(req: Request, res: Response) {
      await devices.register(getAuth(res), registerDeviceRequestSchema.parse(req.body));
      res.status(204).end();
    },

    async removeDevice(req: Request, res: Response) {
      await devices.remove(getAuth(res), String(req.params.token));
      res.status(204).end();
    },

    async preferences(_req: Request, res: Response) {
      res.json(notificationPreferencesSchema.parse(await preferences.get(getAuth(res).userId)));
    },

    async updatePreferences(req: Request, res: Response) {
      const input = updateNotificationPreferencesRequestSchema.parse(req.body);
      res.json(notificationPreferencesSchema.parse(await preferences.update(getAuth(res).userId, input)));
    },
  };
}
