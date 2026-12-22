import type { PrismaClient } from '../generated/prisma/client';
import { companyWhere, type CompanyScope } from './company-scope';

/** Un punto del GPS de un viaje (V-12). */
export interface LocationRecord {
  lat: number;
  lng: number;
  accuracyM: number | null;
  speed: number | null;
  heading: number | null;
  capturedAt: Date;
}

export interface LocationRepository {
  /**
   * Guarda los puntos de un viaje que ya se sabe de la empresa. Un punto con el mismo `capturedAt`
   * que otro ya guardado no se guarda de nuevo (índice único). Devuelve cuántos quedaron guardados.
   */
  save(tripId: bigint, points: LocationRecord[], receivedAt: Date): Promise<number>;
  /** Los puntos del viaje, del más viejo al más nuevo (H-01). */
  path(scope: CompanyScope, tripId: bigint): Promise<LocationRecord[]>;
  /** El último punto de cada viaje que tiene alguno (E-10). */
  latest(scope: CompanyScope, tripIds: bigint[]): Promise<Map<bigint, LocationRecord>>;
}

const select = { lat: true, lng: true, accuracyM: true, speed: true, heading: true, capturedAt: true } as const;

type Row = {
  lat: { toNumber(): number };
  lng: { toNumber(): number };
  accuracyM: number | null;
  speed: { toNumber(): number } | null;
  heading: number | null;
  capturedAt: Date;
};

const toRecord = (row: Row): LocationRecord => ({
  ...row,
  lat: row.lat.toNumber(),
  lng: row.lng.toNumber(),
  speed: row.speed === null ? null : row.speed.toNumber(),
});

export function createLocationRepository(prisma: PrismaClient): LocationRepository {
  return {
    async save(tripId, points, receivedAt) {
      const { count } = await prisma.location.createMany({
        data: points.map((point) => ({ ...point, tripId, receivedAt })),
        skipDuplicates: true,
      });
      return count;
    },

    async path(scope, tripId) {
      const rows = await prisma.location.findMany({
        where: { tripId, trip: companyWhere(scope) },
        orderBy: { capturedAt: 'asc' },
        select,
      });
      return rows.map(toRecord);
    },

    async latest(scope, tripIds) {
      if (tripIds.length === 0) return new Map();
      // La hora del último de cada viaje, y después esos puntos (trip_id y captured_at son únicos).
      const last = await prisma.location.groupBy({
        by: ['tripId'],
        where: { tripId: { in: tripIds }, trip: companyWhere(scope) },
        _max: { capturedAt: true },
      });
      const rows = await prisma.location.findMany({
        where: { OR: last.map((one) => ({ tripId: one.tripId, capturedAt: one._max.capturedAt! })) },
        select: { ...select, tripId: true },
      });
      return new Map(rows.map(({ tripId, ...row }) => [tripId, toRecord(row)]));
    },
  };
}
