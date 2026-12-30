import type { PrismaClient } from '../generated/prisma/client';
import { dbOf, type Tx } from './transaction';

/** Lo guardado de un parámetro, con quién lo cambió por última vez. */
export interface StoredParameterRecord {
  key: string;
  value: string;
  updatedAt: Date;
  updatedBy: { id: bigint; firstName: string; lastName: string } | null;
}

/** Parámetros configurables del doc 5 (tabla parameter, P-09). Son de la plataforma, sin empresa. */
export interface ParameterRepository {
  /** El valor actual, o null si el parámetro no está cargado. */
  getValue(key: string): Promise<string | null>;
  /** Los cargados. */
  list(): Promise<StoredParameterRecord[]>;
  /** Lo deja con ese valor (lo crea si no estaba) y devuelve el que tenía, o null. */
  save(
    parameter: {
      key: string;
      value: string;
      defaultValue: string;
      description: string;
      updatedBy: bigint;
      updatedAt: Date;
    },
    tx?: Tx,
  ): Promise<string | null>;
}

export function createParameterRepository(prisma: PrismaClient): ParameterRepository {
  return {
    async getValue(key) {
      const parameter = await prisma.parameter.findUnique({ where: { key }, select: { value: true } });
      return parameter?.value ?? null;
    },

    async list() {
      const rows = await prisma.parameter.findMany({
        select: {
          key: true,
          value: true,
          updatedAt: true,
          updatedByUser: { select: { id: true, firstName: true, lastName: true } },
        },
      });
      return rows.map(({ updatedByUser, ...row }) => ({ ...row, updatedBy: updatedByUser }));
    },

    async save({ key, ...data }, tx) {
      const db = dbOf(prisma, tx);
      const before = await db.parameter.findUnique({ where: { key }, select: { value: true } });
      await db.parameter.upsert({ where: { key }, update: data, create: { key, ...data } });
      return before?.value ?? null;
    },
  };
}
