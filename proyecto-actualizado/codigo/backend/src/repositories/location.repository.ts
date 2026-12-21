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
}

const decimal = (value: { toNumber(): number } | null) => (value === null ? null : value.toNumber());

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
        select: { lat: true, lng: true, accuracyM: true, speed: true, heading: true, capturedAt: true },
      });
      return rows.map((row) => ({
        ...row,
        lat: row.lat.toNumber(),
        lng: row.lng.toNumber(),
        speed: decimal(row.speed),
      }));
    },
  };
}
