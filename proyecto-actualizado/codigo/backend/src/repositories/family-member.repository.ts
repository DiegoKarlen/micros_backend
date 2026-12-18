import type { PrismaClient } from '../generated/prisma/client';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Responsable o autorizado de un pasajero (tabla family_member, F-14, E-07). */
export type FamilyMemberType = 'GUARDIAN' | 'AUTHORIZED';

export interface FamilyMemberLink {
  userId: bigint;
  passengerId: bigint;
  type: FamilyMemberType;
  invitedBy: bigint;
}

/** Un responsable o autorizado activo, con sus datos de contacto (F-14). */
export interface FamilyMemberRecord {
  id: bigint;
  userId: bigint;
  passengerId: bigint;
  type: FamilyMemberType;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface FamilyMemberRepository {
  /** De quiénes es responsable o autorizado hoy en la empresa: los dados de baja no los ve (E-16, F-03). */
  activeLinks(scope: CompanyScope, userId: bigint): Promise<{ passengerId: bigint; type: FamilyMemberType }[]>;
  /** Los activos de esos pasajeros: primero los responsables, por orden de llegada (E-07, F-14). */
  listActive(scope: CompanyScope, passengerIds: bigint[], tx?: Tx): Promise<FamilyMemberRecord[]>;
  /** Quita a una persona de un pasajero: deja de verlo enseguida (F-14). */
  deactivate(scope: CompanyScope, id: bigint, now: Date, tx?: Tx): Promise<void>;
  /** Si es responsable activo de ese pasajero de la empresa activa (F-15, RN-03). */
  isActiveGuardian(scope: CompanyScope, userId: bigint, passengerId: bigint): Promise<boolean>;
  /** El vínculo de esa persona con ese pasajero, activo o no; null si nunca lo tuvo. */
  find(
    scope: CompanyScope,
    userId: bigint,
    passengerId: bigint,
    tx?: Tx,
  ): Promise<{ id: bigint; type: FamilyMemberType; active: boolean } | null>;
  /** Crea el vínculo, o lo reactiva con ese tipo si ya existía. Devuelve su id. */
  activate(scope: CompanyScope, link: FamilyMemberLink, now: Date, tx?: Tx): Promise<bigint>;
}

export function createFamilyMemberRepository(prisma: PrismaClient): FamilyMemberRepository {
  return {
    activeLinks: (scope, userId) =>
      prisma.familyMember.findMany({
        where: { userId, deactivatedAt: null, passenger: companyWhere(scope, { deactivatedAt: null }) },
        select: { passengerId: true, type: true },
        orderBy: { id: 'asc' },
      }),

    async listActive(scope, passengerIds, tx) {
      const rows = await dbOf(prisma, tx).familyMember.findMany({
        where: { deactivatedAt: null, passenger: companyWhere(scope, { id: { in: passengerIds } }) },
        select: {
          id: true,
          userId: true,
          passengerId: true,
          type: true,
          user: { select: { firstName: true, lastName: true, phone: true } },
        },
        orderBy: [{ type: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ user, ...row }) => ({ ...row, ...user }));
    },

    async deactivate(scope, id, now, tx) {
      await dbOf(prisma, tx).familyMember.update({
        where: { id, passenger: companyWhere(scope) },
        data: { deactivatedAt: now },
      });
    },

    async isActiveGuardian(scope, userId, passengerId) {
      const count = await prisma.familyMember.count({
        where: {
          userId,
          passengerId,
          type: 'GUARDIAN',
          deactivatedAt: null,
          passenger: companyWhere(scope, { deactivatedAt: null }),
        },
      });
      return count > 0;
    },

    async find(scope, userId, passengerId, tx) {
      const row = await dbOf(prisma, tx).familyMember.findFirst({
        where: { userId, passengerId, passenger: companyWhere(scope) },
        select: { id: true, type: true, deactivatedAt: true },
      });
      return row ? { id: row.id, type: row.type, active: row.deactivatedAt === null } : null;
    },

    async activate(scope, link, now, tx) {
      const db = dbOf(prisma, tx);
      // El pasajero tiene que ser de la empresa activa (RN-08).
      await db.passenger.findFirstOrThrow({
        where: companyWhere(scope, { id: link.passengerId }),
        select: { id: true },
      });
      const row = await db.familyMember.upsert({
        where: { userId_passengerId: { userId: link.userId, passengerId: link.passengerId } },
        update: { type: link.type, deactivatedAt: null },
        create: { ...link, createdAt: now },
        select: { id: true },
      });
      return row.id;
    },
  };
}
