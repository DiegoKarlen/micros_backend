import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';

/** Una franja de precio entera (P-05). Fechas AAAA-MM-DD. */
export interface PriceTierRow {
  id: bigint;
  minPassengers: number;
  maxPassengers: number | null;
  /** En dólares, como texto para no perder decimales. */
  priceUsd: string;
  validFrom: string;
  validTo: string | null;
}

export type NewPriceTier = Omit<PriceTierRow, 'id' | 'validTo'>;

/**
 * PriceTierRepository (doc 8, módulo 19): las franjas son de la plataforma, sin empresa. Lo usa solo
 * el administrador del sistema.
 */
export interface PriceTierRepository {
  list(): Promise<PriceTierRow[]>;
  findById(id: bigint): Promise<PriceTierRow | null>;
  /**
   * La crea si no se cruza con otra que cubra alguna de esas cantidades en alguna de sus fechas (RN-11).
   * Dos altas a la vez se esperan: de las que se cruzan, entra una sola.
   */
  create(tier: NewPriceTier): Promise<PriceTierRow | 'OVERLAP'>;
  /** Le pone el último día, si todavía no tenía (dos cierres a la vez: entra uno). CLOSED si ya estaba cerrada. */
  close(id: bigint, validTo: string): Promise<PriceTierRow | 'CLOSED'>;
}

const select = {
  id: true,
  minPassengers: true,
  maxPassengers: true,
  priceUsd: true,
  validFrom: true,
  validTo: true,
} as const;

const toRow = (row: {
  id: bigint;
  minPassengers: number;
  maxPassengers: number | null;
  priceUsd: { toFixed(digits: number): string };
  validFrom: Date;
  validTo: Date | null;
}): PriceTierRow => ({
  ...row,
  priceUsd: row.priceUsd.toFixed(2),
  validFrom: fromDbDate(row.validFrom),
  validTo: row.validTo && fromDbDate(row.validTo),
});

export function createPriceTierRepository(prisma: PrismaClient): PriceTierRepository {
  return {
    async list() {
      const rows = await prisma.priceTier.findMany({
        select,
        orderBy: [{ minPassengers: 'asc' }, { validFrom: 'desc' }, { id: 'desc' }],
      });
      return rows.map(toRow);
    },

    async create(tier) {
      // Serializable: la lectura bloquea lo que miró, así dos altas que se cruzan no entran las dos.
      // Si chocan, MySQL deshace una (P2034) y se vuelve a probar: ahí ve la otra.
      for (let attempt = 1; ; attempt++) {
        try {
          return await prisma.$transaction(
            async (db) => {
              const crossing = await db.priceTier.count({
                where: {
                  ...(tier.maxPassengers !== null && { minPassengers: { lte: tier.maxPassengers } }),
                  OR: [{ maxPassengers: null }, { maxPassengers: { gte: tier.minPassengers } }],
                  AND: [{ OR: [{ validTo: null }, { validTo: { gte: toDbDate(tier.validFrom) } }] }],
                },
              });
              if (crossing > 0) return 'OVERLAP' as const;
              const row = await db.priceTier.create({ data: { ...tier, validFrom: toDbDate(tier.validFrom) }, select });
              return toRow(row);
            },
            { isolationLevel: 'Serializable' },
          );
        } catch (error) {
          if ((error as { code?: string }).code !== 'P2034' || attempt === 3) throw error;
        }
      }
    },

    async findById(id) {
      const row = await prisma.priceTier.findUnique({ where: { id }, select });
      return row && toRow(row);
    },

    async close(id, validTo) {
      const closed = await prisma.priceTier.updateMany({
        where: { id, validTo: null },
        data: { validTo: toDbDate(validTo) },
      });
      if (closed.count === 0) return 'CLOSED';
      return toRow((await prisma.priceTier.findUnique({ where: { id }, select }))!);
    },
  };
}
