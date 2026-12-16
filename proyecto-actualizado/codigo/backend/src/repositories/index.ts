import type { PrismaClient } from '../generated/prisma/client';
import { createHealthRepository, type HealthRepository } from './health.repository';

/** Todos los repositories, armados con el cliente único de Prisma. */
export interface Repositories {
  health: HealthRepository;
}

export function createRepositories(prisma: PrismaClient): Repositories {
  return {
    health: createHealthRepository(prisma),
  };
}
