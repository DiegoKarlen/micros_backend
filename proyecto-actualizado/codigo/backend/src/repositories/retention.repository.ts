import type { PrismaClient } from '../generated/prisma/client';

/**
 * Borrado por antigüedad (RN-70, doc 7 «Qué se borra a los 90 días»). Es de toda la base, no de una
 * empresa: lo usa solo la tarea programada de retención.
 */
export interface RetentionRepository {
  /**
   * Borra los viajes que empezaron antes de `before`. Sus paradas, pasajeros, marcas y ubicaciones
   * se van con ellos (ON DELETE CASCADE); los avisos que los nombran quedan sin el viaje.
   */
  deleteTripsStartedBefore(before: Date): Promise<number>;
  /** Borra los avisos creados antes de `before`, con sus envíos push (push_delivery, en cascada). */
  deleteNotificationsCreatedBefore(before: Date): Promise<number>;
  /** Sesiones vencidas: ya no se pueden renovar ni sirven para detectar un token reusado. */
  deleteSessionsExpiredBefore(now: Date): Promise<number>;
  /** Links de recuperar contraseña vencidos. */
  deletePasswordResetsExpiredBefore(now: Date): Promise<number>;
  /** Intentos de login de antes de `before` (el bloqueo mira 15 minutos, A-07). */
  deleteLoginAttemptsBefore(before: Date): Promise<number>;
}

/** De a tandas, para no bloquear las tablas con un DELETE enorme. */
export const RETENTION_BATCH_SIZE = 1000;

/** Borra de a tandas: busca ids viejos y los borra, hasta que no queden. */
async function inBatches(
  findIds: (take: number) => Promise<{ id: bigint }[]>,
  deleteIds: (ids: bigint[]) => Promise<{ count: number }>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const ids = (await findIds(RETENTION_BATCH_SIZE)).map((row) => row.id);
    if (ids.length === 0) return total;
    total += (await deleteIds(ids)).count;
  }
}

export function createRetentionRepository(prisma: PrismaClient): RetentionRepository {
  return {
    deleteTripsStartedBefore: (before) =>
      inBatches(
        (take) => prisma.trip.findMany({ where: { startedAt: { lt: before } }, select: { id: true }, take }),
        (ids) => prisma.trip.deleteMany({ where: { id: { in: ids } } }),
      ),

    deleteNotificationsCreatedBefore: (before) =>
      inBatches(
        (take) => prisma.notification.findMany({ where: { createdAt: { lt: before } }, select: { id: true }, take }),
        (ids) => prisma.notification.deleteMany({ where: { id: { in: ids } } }),
      ),

    deleteSessionsExpiredBefore: (now) =>
      inBatches(
        (take) => prisma.session.findMany({ where: { expiresAt: { lte: now } }, select: { id: true }, take }),
        (ids) => prisma.session.deleteMany({ where: { id: { in: ids } } }),
      ),

    deletePasswordResetsExpiredBefore: (now) =>
      inBatches(
        (take) =>
          prisma.passwordResetToken.findMany({ where: { expiresAt: { lte: now } }, select: { id: true }, take }),
        (ids) => prisma.passwordResetToken.deleteMany({ where: { id: { in: ids } } }),
      ),

    deleteLoginAttemptsBefore: (before) =>
      inBatches(
        (take) => prisma.loginAttempt.findMany({ where: { createdAt: { lt: before } }, select: { id: true }, take }),
        (ids) => prisma.loginAttempt.deleteMany({ where: { id: { in: ids } } }),
      ),
  };
}
