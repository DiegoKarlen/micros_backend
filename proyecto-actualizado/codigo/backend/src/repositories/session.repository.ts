import type { PrismaClient } from '../generated/prisma/client';

export interface SessionRecord {
  id: bigint;
  userId: bigint;
  tokenFamily: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SessionRepository {
  create(data: { userId: bigint; tokenFamily: string; tokenHash: string; expiresAt: Date }, now: Date): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  /** Cierra la fila de un token que se acaba de renovar. Devuelve false si otro pedido ya la cerró. */
  closeRotated(id: bigint, now: Date): Promise<boolean>;
  /** Si después de cerrar esta fila se creó otra en la misma sesión (o sea, se renovó y no se cerró por logout). */
  wasRotated(session: SessionRecord): Promise<boolean>;
  /** Si la sesión (token_family) del usuario sigue abierta y sin vencer. */
  isActive(userId: bigint, tokenFamily: string, now: Date): Promise<boolean>;
  /** Cierra una sesión: todas sus filas abiertas. Borra el dispositivo que tenía asociado (A-12). */
  revokeFamily(userId: bigint, tokenFamily: string, now: Date): Promise<void>;
  /** Cierra las filas abiertas de una sesión sin tocar su dispositivo, para emitir tokens nuevos en ella (A-04). */
  closeOpen(userId: bigint, tokenFamily: string, now: Date): Promise<void>;
  /** Cierra todas las sesiones del usuario, salvo `exceptFamily` si viene (A-14). */
  revokeAll(userId: bigint, now: Date, exceptFamily?: string): Promise<void>;
}

const select = { id: true, userId: true, tokenFamily: true, expiresAt: true, revokedAt: true } as const;

export function createSessionRepository(prisma: PrismaClient): SessionRepository {
  return {
    async create(data, now) {
      await prisma.session.create({ data: { ...data, createdAt: now } });
    },

    findByTokenHash: (tokenHash) => prisma.session.findUnique({ where: { tokenHash }, select }),

    async closeRotated(id, now) {
      const { count } = await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
      return count === 1;
    },

    async wasRotated(session) {
      if (!session.revokedAt) return false;
      const next = await prisma.session.count({
        where: { tokenFamily: session.tokenFamily, id: { gt: session.id }, createdAt: { gte: session.revokedAt } },
      });
      return next > 0;
    },

    async isActive(userId, tokenFamily, now) {
      const open = await prisma.session.count({
        where: { userId, tokenFamily, revokedAt: null, expiresAt: { gt: now } },
      });
      return open > 0;
    },

    async revokeFamily(userId, tokenFamily, now) {
      const rows = await prisma.session.findMany({
        where: { userId, tokenFamily, deviceId: { not: null } },
        select: { deviceId: true },
      });
      const deviceIds = rows.map((row) => row.deviceId).filter((id): id is bigint => id !== null);
      await prisma.$transaction([
        prisma.session.updateMany({ where: { userId, tokenFamily, revokedAt: null }, data: { revokedAt: now } }),
        prisma.device.deleteMany({ where: { userId, id: { in: deviceIds } } }),
      ]);
    },

    async closeOpen(userId, tokenFamily, now) {
      await prisma.session.updateMany({ where: { userId, tokenFamily, revokedAt: null }, data: { revokedAt: now } });
    },

    async revokeAll(userId, now, exceptFamily) {
      await prisma.session.updateMany({
        where: { userId, revokedAt: null, ...(exceptFamily && { tokenFamily: { not: exceptFamily } }) },
        data: { revokedAt: now },
      });
    },
  };
}
