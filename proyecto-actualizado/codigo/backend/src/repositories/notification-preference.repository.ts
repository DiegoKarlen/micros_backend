import type { PrismaClient } from '../generated/prisma/client';
import type { NotificationType } from '@micros/shared';

export interface StoredNotificationPreferences {
  arrivingNoticeMinutes: number;
  /** Los tipos apagados; los demás están prendidos (sin fila = prendido). */
  disabled: NotificationType[];
}

/** NotificationPreferenceRepository (doc 8, módulo 2): qué avisos quiere cada persona (F-13, RN-53). */
export interface NotificationPreferenceRepository {
  find(userId: bigint): Promise<StoredNotificationPreferences>;
  /** Los minutos de «llegando» de cada una de esas personas (RN-51). */
  arrivingMinutes(userIds: bigint[]): Promise<Map<bigint, number>>;
  /** De esas personas, las que apagaron ese tipo de aviso (RN-53). */
  disabledFor(userIds: bigint[], type: NotificationType): Promise<bigint[]>;
  /** Cambia los minutos de «llegando» y prende o apaga cada tipo que viene. */
  save(
    userId: bigint,
    changes: { arrivingNoticeMinutes?: number; types: Partial<Record<NotificationType, boolean>> },
  ): Promise<void>;
}

export function createNotificationPreferenceRepository(prisma: PrismaClient): NotificationPreferenceRepository {
  return {
    async find(userId) {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          arrivingNoticeMinutes: true,
          notificationPreferences: { where: { active: false }, select: { type: true }, orderBy: { type: 'asc' } },
        },
      });
      return {
        arrivingNoticeMinutes: user.arrivingNoticeMinutes,
        disabled: user.notificationPreferences.map((row) => row.type),
      };
    },

    async arrivingMinutes(userIds) {
      const rows = await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, arrivingNoticeMinutes: true },
      });
      return new Map(rows.map((row) => [row.id, row.arrivingNoticeMinutes]));
    },

    async disabledFor(userIds, type) {
      const rows = await prisma.notificationPreference.findMany({
        where: { userId: { in: userIds }, type, active: false },
        select: { userId: true },
      });
      return rows.map((row) => row.userId);
    },

    async save(userId, { arrivingNoticeMinutes, types }) {
      await prisma.$transaction([
        ...(arrivingNoticeMinutes === undefined
          ? []
          : [prisma.user.update({ where: { id: userId }, data: { arrivingNoticeMinutes } })]),
        ...Object.entries(types).map(([type, active]) =>
          prisma.notificationPreference.upsert({
            where: { userId_type: { userId, type: type as NotificationType } },
            create: { userId, type: type as NotificationType, active },
            update: { active },
          }),
        ),
      ]);
    },
  };
}
