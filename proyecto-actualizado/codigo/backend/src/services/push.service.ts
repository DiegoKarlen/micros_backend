import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { PushSender } from '../lib/push';
import type { DeviceRepository } from '../repositories/device.repository';
import type { NotificationRecord, NotificationRepository } from '../repositories/notification.repository';

/** Lo que queda en `push_delivery` cuando el servicio no contestó (N-14). */
export const PUSH_UNAVAILABLE = 'El servicio de push no respondió.';

/**
 * PushService (doc 8, módulo 14): manda cada aviso a los celulares de su persona, guarda lo que contestó
 * el servicio y borra los tokens que ya no sirven (N-09, N-14). Sin servicio configurado, no manda nada.
 */
export interface PushService {
  deliver(notifications: NotificationRecord[]): Promise<void>;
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
        return messages.map(() => ({ status: 'FAILED' as const, error: PUSH_UNAVAILABLE, invalidToken: false }));
      });
      const now = clock();
      await notifications.recordDeliveries(
        targets.map(({ notification, phone }, index) => {
          const result = results[index]!;
          return {
            notificationId: notification.id,
            deviceId: phone.id,
            status: result.status,
            error: result.status === 'FAILED' ? result.error.slice(0, 255) : '',
            createdAt: now,
          };
        }),
      );
      const invalid = targets.filter((_, index) => {
        const result = results[index]!;
        return result.status === 'FAILED' && result.invalidToken;
      });
      if (invalid.length > 0) await devices.removeByIds(invalid.map(({ phone }) => phone.id));
    },
  };
}
