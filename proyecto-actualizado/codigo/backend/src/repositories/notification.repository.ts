import type { NotificationType } from '@micros/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { assertCompanyScope, companyWhere, type CompanyScope } from './company-scope';

export interface NotificationRecord {
  id: bigint;
  userId: bigint;
  type: NotificationType;
  title: string;
  body: string;
  passengerId: bigint | null;
  tripId: bigint | null;
  messageId: bigint | null;
  data: Record<string, unknown> | null;
  readAt: Date | null;
  withdrawnAt: Date | null;
  createdAt: Date;
}

export type NewNotification = Pick<
  NotificationRecord,
  'userId' | 'type' | 'title' | 'body' | 'passengerId' | 'tripId' | 'messageId' | 'data' | 'createdAt'
>;

export interface NewPushDelivery {
  notificationId: bigint;
  deviceId: bigint;
  status: 'SENT' | 'ACCEPTED' | 'FAILED';
  error: string;
  createdAt: Date;
}

/** Un envío de push con su empresa, su persona y su aviso (N-14). */
export interface PushDeliveryRecord {
  id: bigint;
  status: 'SENT' | 'ACCEPTED' | 'FAILED';
  error: string;
  createdAt: Date;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  company: { id: bigint; name: string };
  user: { id: bigint; firstName: string; lastName: string };
  notification: { id: bigint; type: NotificationType; title: string };
}

/** NotificationRepository (doc 8, módulo 14): la bandeja de cada persona en la empresa activa (F-12, N-09). */
export interface NotificationRepository {
  /** Guarda los avisos de la empresa activa, en una transacción, en el mismo orden. */
  create(scope: CompanyScope, notifications: NewNotification[]): Promise<NotificationRecord[]>;
  /** Los de esa persona, del más nuevo al más viejo: hasta `limit`, anteriores al aviso `before`. */
  list(scope: CompanyScope, userId: bigint, page: { before?: bigint; limit: number }): Promise<NotificationRecord[]>;
  /** Los no leídos y no retirados. */
  unreadCount(scope: CompanyScope, userId: bigint): Promise<number>;
  /** Lo marca leído si no lo estaba. false si no es de esa persona en la empresa activa. */
  markRead(scope: CompanyScope, userId: bigint, id: bigint, now: Date): Promise<boolean>;
  markAllRead(scope: CompanyScope, userId: bigint, now: Date): Promise<void>;
  /** Retira los avisos de esos tipos de un pasajero en un viaje: una corrección (N-16). */
  withdraw(
    scope: CompanyScope,
    about: { tripId: bigint; passengerId: bigint; types: NotificationType[] },
    now: Date,
  ): Promise<{ id: bigint; userId: bigint }[]>;
  /** A quién ya le llegó un aviso de ese tipo en ese viaje, y de qué pasajero (N-02: una vez por persona). */
  sentTo(
    scope: CompanyScope,
    tripId: bigint,
    type: NotificationType,
  ): Promise<{ userId: bigint; passengerId: bigint | null }[]>;
  /** Si ya salió un aviso de ese tipo por ese recorrido y esa fecha (`data.routeId` y `data.date`, N-07). */
  sentForRoute(scope: CompanyScope, type: NotificationType, routeId: bigint, date: string): Promise<boolean>;
  /** Si ya salió un aviso de ese tipo con esos valores en `data` (P-15, P-16: un recordatorio por vencimiento). */
  sentWith(scope: CompanyScope, type: NotificationType, data: Record<string, string>): Promise<boolean>;
  /** De esas personas, a quiénes ya les llegó un aviso de ese tipo desde `since` (C-06). */
  sentSince(scope: CompanyScope, type: NotificationType, userIds: bigint[], since: Date): Promise<bigint[]>;
  /** Cada intento de push y lo que contestó el servicio (N-14). */
  recordDeliveries(deliveries: NewPushDelivery[]): Promise<void>;
  /**
   * Los envíos de push de todas las empresas, del más nuevo al más viejo (N-14). Sin empresa activa: es
   * del administrador del sistema.
   */
  deliveries(filter: {
    status?: PushDeliveryRecord['status'];
    page: number;
    pageSize: number;
  }): Promise<{ rows: PushDeliveryRecord[]; total: number }>;
}

const select = {
  id: true,
  userId: true,
  type: true,
  title: true,
  body: true,
  passengerId: true,
  tripId: true,
  messageId: true,
  data: true,
  readAt: true,
  withdrawnAt: true,
  createdAt: true,
} as const;

const toRecord = (row: Prisma.NotificationGetPayload<{ select: typeof select }>): NotificationRecord => ({
  ...row,
  data: (row.data as Record<string, unknown> | null) ?? null,
});

export function createNotificationRepository(prisma: PrismaClient): NotificationRepository {
  return {
    async create(scope, notifications) {
      assertCompanyScope(scope);
      const rows = await prisma.$transaction(
        notifications.map(({ data, ...one }) =>
          prisma.notification.create({
            data: {
              ...one,
              companyId: scope.companyId,
              data: data === null ? undefined : (data as Prisma.InputJsonObject),
            },
            select,
          }),
        ),
      );
      return rows.map(toRecord);
    },

    async list(scope, userId, { before, limit }) {
      const rows = await prisma.notification.findMany({
        where: companyWhere(scope, { userId, ...(before !== undefined && { id: { lt: before } }) }),
        select,
        orderBy: { id: 'desc' },
        take: limit,
      });
      return rows.map(toRecord);
    },

    async unreadCount(scope, userId) {
      return prisma.notification.count({ where: companyWhere(scope, { userId, readAt: null, withdrawnAt: null }) });
    },

    async markRead(scope, userId, id, now) {
      const found = await prisma.notification.count({ where: companyWhere(scope, { id, userId }) });
      if (found === 0) return false;
      await prisma.notification.updateMany({ where: { id, readAt: null }, data: { readAt: now } });
      return true;
    },

    async markAllRead(scope, userId, now) {
      await prisma.notification.updateMany({
        where: companyWhere(scope, { userId, readAt: null }),
        data: { readAt: now },
      });
    },

    async withdraw(scope, { tripId, passengerId, types }, now) {
      const where = companyWhere(scope, { tripId, passengerId, type: { in: types }, withdrawnAt: null });
      const found = await prisma.notification.findMany({
        where,
        select: { id: true, userId: true },
        orderBy: { id: 'asc' },
      });
      if (found.length === 0) return [];
      // Las marcas trabajan con el viaje bloqueado: nadie retira estos mismos avisos a la vez.
      await prisma.notification.updateMany({
        where: { id: { in: found.map((one) => one.id) }, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      return found;
    },

    async sentTo(scope, tripId, type) {
      return prisma.notification.findMany({
        where: companyWhere(scope, { tripId, type }),
        select: { userId: true, passengerId: true },
      });
    },

    async sentForRoute(scope, type, routeId, date) {
      const found = await prisma.notification.findFirst({
        where: companyWhere(scope, {
          type,
          AND: [
            { data: { path: '$.routeId', equals: routeId.toString() } },
            { data: { path: '$.date', equals: date } },
          ],
        }),
        select: { id: true },
      });
      return found !== null;
    },

    async sentWith(scope, type, data) {
      const found = await prisma.notification.findFirst({
        where: companyWhere(scope, {
          type,
          AND: Object.entries(data).map(([key, value]) => ({ data: { path: `$.${key}`, equals: value } })),
        }),
        select: { id: true },
      });
      return found !== null;
    },

    async sentSince(scope, type, userIds, since) {
      const rows = await prisma.notification.findMany({
        where: companyWhere(scope, { type, userId: { in: userIds }, createdAt: { gte: since } }),
        select: { userId: true },
        distinct: ['userId'],
      });
      return rows.map((row) => row.userId);
    },

    async recordDeliveries(deliveries) {
      await prisma.pushDelivery.createMany({ data: deliveries });
    },

    async deliveries({ status, page, pageSize }) {
      const where = status === undefined ? {} : { status };
      const [rows, total] = await Promise.all([
        prisma.pushDelivery.findMany({
          where,
          select: {
            id: true,
            status: true,
            error: true,
            createdAt: true,
            device: { select: { platform: true } },
            notification: {
              select: {
                id: true,
                type: true,
                title: true,
                company: { select: { id: true, name: true } },
                user: { select: { id: true, firstName: true, lastName: true } },
              },
            },
          },
          orderBy: { id: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.pushDelivery.count({ where }),
      ]);
      return {
        rows: rows.map(({ device, notification: { company, user, ...notification }, ...row }) => ({
          ...row,
          platform: device.platform,
          company,
          user,
          notification,
        })),
        total,
      };
    },
  };
}
