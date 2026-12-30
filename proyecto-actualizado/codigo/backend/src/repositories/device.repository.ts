import type { PrismaClient } from '../generated/prisma/client';

export type DevicePlatform = 'ANDROID' | 'IOS' | 'WEB';

/**
 * DeviceRepository (doc 8, módulo 2): los tokens de push de cada persona (A-12). Son de la persona, no de
 * una empresa: no llevan `CompanyScope`.
 */
export interface DeviceRepository {
  /**
   * Guarda el token para esta sesión: si lo tenía otra persona (otra cuenta en el mismo celular), pasa a
   * esta. Si la sesión ya tenía otro token (el servicio lo cambió), borra el viejo. Cerrar la sesión lo borra.
   */
  register(
    userId: bigint,
    tokenFamily: string,
    device: { pushToken: string; platform: DevicePlatform },
    now: Date,
  ): Promise<void>;
  /** Borra el token, si es de esa persona. */
  remove(userId: bigint, pushToken: string): Promise<void>;
  /** Los celulares de esas personas, para mandarles push (N-09). */
  listForUsers(userIds: bigint[]): Promise<{ id: bigint; userId: bigint; pushToken: string }[]>;
  /** Borra los tokens que el servicio dijo que ya no sirven (N-14). */
  removeByIds(ids: bigint[]): Promise<void>;
}

export function createDeviceRepository(prisma: PrismaClient): DeviceRepository {
  return {
    async register(userId, tokenFamily, { pushToken, platform }, now) {
      await prisma.$transaction(async (tx) => {
        const device = await tx.device.upsert({
          where: { pushToken },
          create: { userId, pushToken, platform, lastUsedAt: now, createdAt: now },
          update: { userId, platform, lastUsedAt: now },
          select: { id: true },
        });
        const previous = await tx.session.findMany({
          where: { userId, tokenFamily, deviceId: { not: null, notIn: [device.id] } },
          select: { deviceId: true },
        });
        await tx.session.updateMany({ where: { userId, tokenFamily }, data: { deviceId: device.id } });
        const stale = previous.map((row) => row.deviceId!);
        await tx.device.deleteMany({ where: { userId, id: { in: stale } } });
      });
    },

    async remove(userId, pushToken) {
      await prisma.device.deleteMany({ where: { userId, pushToken } });
    },

    async listForUsers(userIds) {
      return prisma.device.findMany({
        where: { userId: { in: userIds } },
        select: { id: true, userId: true, pushToken: true },
        orderBy: { id: 'asc' },
      });
    },

    async removeByIds(ids) {
      await prisma.device.deleteMany({ where: { id: { in: ids } } });
    },
  };
}
