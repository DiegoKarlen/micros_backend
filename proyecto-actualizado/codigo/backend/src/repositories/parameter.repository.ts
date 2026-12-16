import type { PrismaClient } from '../generated/prisma/client';

/** Parámetros configurables del doc 5 (tabla parameter, P-09). */
export interface ParameterRepository {
  /** El valor actual, o null si el parámetro no está cargado. */
  getValue(key: string): Promise<string | null>;
}

export function createParameterRepository(prisma: PrismaClient): ParameterRepository {
  return {
    async getValue(key) {
      const parameter = await prisma.parameter.findUnique({ where: { key }, select: { value: true } });
      return parameter?.value ?? null;
    },
  };
}
