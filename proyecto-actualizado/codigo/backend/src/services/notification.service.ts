import {
  realtimeEvents,
  type Notification,
  type NotificationList,
  type NotificationListQuery,
  type NotificationType,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { notFound } from '../lib/errors';
import type { Logger } from '../lib/logger';
import type { Realtime } from '../lib/realtime';
import type { CompanyScope } from '../repositories/company-scope';
import type { NotificationPreferenceRepository } from '../repositories/notification-preference.repository';
import type { NotificationRecord, NotificationRepository } from '../repositories/notification.repository';
import { companyScopeOf, type Access } from './permission.service';
import type { PushService } from './push.service';

/** Un aviso para mandar a varias personas de la empresa (N-09). */
export interface NewNotice {
  type: NotificationType;
  userIds: bigint[];
  title: string;
  body: string;
  passengerId?: bigint | null;
  tripId?: bigint;
  messageId?: bigint;
  /** Para que la app abra la pantalla que corresponde. */
  data?: Record<string, unknown>;
}

/**
 * NotificationService (doc 8, módulo 14): la bandeja de cada persona (F-12) y el envío de avisos
 * (N-09): no le llega a quien apagó ese tipo (RN-53), queda en la bandeja y sale como push.
 */
export interface NotificationService {
  list(access: Access, query: NotificationListQuery): Promise<NotificationList>;
  unreadCount(access: Access): Promise<number>;
  markRead(access: Access, id: bigint): Promise<void>;
  markAllRead(access: Access): Promise<void>;
  /**
   * Un aviso que falla queda en el log: nunca hace fallar la acción que lo mandó. Cada aviso guardado
   * sale además en vivo a su persona (`notification:new`).
   */
  notify(scope: CompanyScope, notice: NewNotice): Promise<void>;
  /** Retira de la bandeja esos avisos del viaje y le avisa en vivo a cada persona (`notification:withdrawn`, N-16). */
  withdraw(
    scope: CompanyScope,
    about: { tripId: bigint; passengerId: bigint; types: NotificationType[] },
  ): Promise<void>;
}

export const toNotification = (row: NotificationRecord): Notification => ({
  id: row.id.toString(),
  type: row.type,
  title: row.title,
  body: row.body,
  passengerId: row.passengerId?.toString() ?? null,
  tripId: row.tripId?.toString() ?? null,
  messageId: row.messageId?.toString() ?? null,
  data: row.data,
  readAt: row.readAt?.toISOString() ?? null,
  withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

export function createNotificationService(deps: {
  notifications: NotificationRepository;
  notificationPreferences: NotificationPreferenceRepository;
  push: PushService;
  realtime: Realtime;
  logger: Logger;
  clock: Clock;
}): NotificationService {
  const { notifications, notificationPreferences, push, realtime, logger, clock } = deps;

  async function send(scope: CompanyScope, notice: NewNotice) {
    const userIds = [...new Set(notice.userIds)];
    const off = new Set(await notificationPreferences.disabledFor(userIds, notice.type));
    const to = userIds.filter((userId) => !off.has(userId));
    const now = clock();
    const created = await notifications.create(
      scope,
      to.map((userId) => ({
        userId,
        type: notice.type,
        title: notice.title,
        body: notice.body,
        passengerId: notice.passengerId ?? null,
        tripId: notice.tripId ?? null,
        messageId: notice.messageId ?? null,
        data: notice.data ?? null,
        createdAt: now,
      })),
    );
    for (const row of created) realtime.toUsers([row.userId], realtimeEvents.notificationNew, toNotification(row));
    await push.deliver(created);
  }

  return {
    async list(access, { before, limit }) {
      const rows = await notifications.list(companyScopeOf(access), access.userId, {
        ...(before !== undefined && { before: BigInt(before) }),
        limit: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        data: page.map(toNotification),
        nextBefore: rows.length > limit ? page.at(-1)!.id.toString() : null,
      };
    },

    unreadCount: (access) => notifications.unreadCount(companyScopeOf(access), access.userId),

    async markRead(access, id) {
      if (!(await notifications.markRead(companyScopeOf(access), access.userId, id, clock()))) throw notFound();
    },

    markAllRead: (access) => notifications.markAllRead(companyScopeOf(access), access.userId, clock()),

    async withdraw(scope, about) {
      const withdrawn = await notifications.withdraw(scope, about, clock());
      for (const userId of new Set(withdrawn.map((one) => one.userId))) {
        const ids = withdrawn.filter((one) => one.userId === userId).map((one) => one.id.toString());
        realtime.toUsers([userId], realtimeEvents.notificationWithdrawn, { ids });
      }
    },

    async notify(scope, notice) {
      await send(scope, notice).catch((error: unknown) => {
        logger.error({ err: error, type: notice.type }, 'notification failed');
      });
    },
  };
}
