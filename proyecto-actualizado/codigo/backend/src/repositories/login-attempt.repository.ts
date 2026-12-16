import type { PrismaClient } from '../generated/prisma/client';

export interface LoginAttemptRepository {
  record(data: { email: string; ip: string; succeeded: boolean }, now: Date): Promise<void>;
  /**
   * Fechas de los intentos fallidos con ese email desde `since`, posteriores al último ingreso
   * bien hecho, de la más nueva a la más vieja (A-07).
   */
  failuresByEmail(email: string, since: Date, limit: number): Promise<Date[]>;
  /** Fechas de los intentos fallidos desde esa IP desde `since`, de la más nueva a la más vieja (A-07). */
  failuresByIp(ip: string, since: Date, limit: number): Promise<Date[]>;
}

export function createLoginAttemptRepository(prisma: PrismaClient): LoginAttemptRepository {
  return {
    async record({ email, ip, succeeded }, now) {
      await prisma.loginAttempt.create({
        data: { email: email.slice(0, 190), ip: ip.slice(0, 45), succeeded, createdAt: now },
      });
    },

    async failuresByEmail(email, since, limit) {
      const lastSuccess = await prisma.loginAttempt.findFirst({
        where: { email, succeeded: true, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      const rows = await prisma.loginAttempt.findMany({
        where: { email, succeeded: false, createdAt: lastSuccess ? { gt: lastSuccess.createdAt } : { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { createdAt: true },
      });
      return rows.map((row) => row.createdAt);
    },

    async failuresByIp(ip, since, limit) {
      const rows = await prisma.loginAttempt.findMany({
        where: { ip, succeeded: false, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { createdAt: true },
      });
      return rows.map((row) => row.createdAt);
    },
  };
}
