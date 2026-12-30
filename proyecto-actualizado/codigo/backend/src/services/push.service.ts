import type { PushDeliveryList, PushDeliveryListQuery } from '@micros/shared';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import { PUSH_UNAVAILABLE, type PushResult, type PushSender } from '../lib/push';
import type { DeviceRepository } from '../repositories/device.repository';
import type { NotificationRecord, NotificationRepository } from '../repositories/notification.repository';

export { PUSH_UNAVAILABLE } from '../lib/push';

/**
 * PushService (doc 8, módulo 14): manda cada aviso a los celulares de su persona, guarda lo que contestó
 * el servicio y borra los tokens que ya no sirven (N-09, N-14). Sin servicio configurado, no manda nada.
 */
export interface PushService {
  deliver(notifications: NotificationRecord[]): Promise<void>;
  /** Los envíos de todas las empresas, para que el administrador del sistema revise los fallidos (N-14). */
  listDeliveries(query: PushDeliveryListQuery): Promise<PushDeliveryList>;
}

export function createPushService(deps: {
  devices: DeviceRepository;
  notifications: NotificationRepository;
  sender: PushSender | null;
  logger: Logger;
  clock: Clock;
}): PushService {
  const { devices, notifications, sender, logger, clock } = deps;
  return {
    async deliver(sent) {
      if (!sender) return;
      const phones = await devices.listForUsers([...new Set(sent.map((one) => one.userId))]);
      const targets = sent.flatMap((notification) =>
        phones.filter((phone) => phone.userId === notification.userId).map((phone) => ({ notification, phone })),
      );
      if (targets.length === 0) return;
      const messages = targets.map(({ notification, phone }) => ({
        to: phone.pushToken,
        title: notification.title,
        body: notification.body,
        data: { ...notification.data, notificationId: notification.id.toString(), type: notification.type },
      }));
      const results = await sender.send(messages).catch((error: unknown) => {
        logger.error({ err: error }, 'push send failed');
        return messages.map((): PushResult => ({ status: 'FAILED', error: PUSH_UNAVAILABLE }));
      });
      const now = clock();
      await notifications.recordDeliveries(
        targets.map(({ notification, phone }, index) => {
          const { status, error = '' } = results[index]!;
          return {
            notificationId: notification.id,
            deviceId: phone.id,
            status,
            error: error.slice(0, 255),
            createdAt: now,
          };
        }),
      );
      await devices.removeByIds(
        targets.filter((_, index) => results[index]!.invalidToken === true).map(({ phone }) => phone.id),
      );
    },

    async listDeliveries(query) {
      const { rows, total } = await notifications.deliveries(query);
      return {
        data: rows.map(({ id, createdAt, company, user, notification, ...row }) => ({
          ...row,
          id: id.toString(),
          createdAt: createdAt.toISOString(),
          company: { ...company, id: company.id.toString() },
          user: { ...user, id: user.id.toString() },
          notification: { ...notification, id: notification.id.toString() },
        })),
        total,
      };
    },
  };
}
