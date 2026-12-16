import type { PrismaClient } from '../generated/prisma/client';

export interface PasswordResetRecord {
  id: bigint;
  userId: bigint;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface PasswordResetRepository {
  create(data: { userId: bigint; tokenHash: string; expiresAt: Date }, now: Date): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<PasswordResetRecord | null>;
  /** Cuántos links se pidieron para el usuario desde `since`. */
  countSince(userId: bigint, since: Date): Promise<number>;
  /**
   * Usa el link: lo marca usado (y también los demás pendientes del usuario), guarda la contraseña
   * nueva y cierra todas las sesiones, en una transacción. Devuelve false si el link ya se había usado.
   */
  consume(record: PasswordResetRecord, passwordHash: string, now: Date): Promise<boolean>;
}

export function createPasswordResetRepository(prisma: PrismaClient): PasswordResetRepository {
  return {
    async create(data, now) {
      await prisma.passwordResetToken.create({ data: { ...data, createdAt: now } });
    },

    findByTokenHash: (tokenHash) =>
      prisma.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, expiresAt: true, usedAt: true },
      }),

    countSince: (userId, since) => prisma.passwordResetToken.count({ where: { userId, createdAt: { gte: since } } }),

    async consume(record, passwordHash, now) {
      return prisma.$transaction(async (tx) => {
        const { count } = await tx.passwordResetToken.updateMany({
          where: { id: record.id, usedAt: null },
          data: { usedAt: now },
        });
        if (count === 0) return false;
        await tx.passwordResetToken.updateMany({
          where: { userId: record.userId, usedAt: null },
          data: { usedAt: now },
        });
        await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
        await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } });
        return true;
      });
    },
  };
}
