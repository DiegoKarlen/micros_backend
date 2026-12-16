import type { PrismaClient } from '../generated/prisma/client';

export interface HealthRepository {
  /** Responde si la base contesta. */
  isDatabaseUp(): Promise<boolean>;
}

export function createHealthRepository(prisma: PrismaClient): HealthRepository {
  return {
    async isDatabaseUp() {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return true;
      } catch {
        return false;
      }
    },
  };
}
