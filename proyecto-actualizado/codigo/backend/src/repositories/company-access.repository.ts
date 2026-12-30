import type { CompanyRole, CompanyStatus, MyCompany } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';

/** Estados en los que una empresa deja entrar a sus usuarios (RN-05, P-02). */
export const OPEN_COMPANY_STATUSES: CompanyStatus[] = ['TRIAL', 'ACTIVE'];

/** Lo que una persona es en una empresa: el estado de la empresa y sus roles vigentes en ella (A-02). */
export interface CompanyAccessRecord {
  companyStatus: CompanyStatus;
  roles: CompanyRole[];
  /** Con la empresa suspendida: si maneja un viaje en curso de ella, que puede terminar (P-02). */
  drivingTrip: boolean;
}

export interface CompanyAccessRepository {
  /** Las empresas del usuario con sus roles vigentes en cada una (A-02). */
  listCompanies(userId: bigint): Promise<(Omit<MyCompany, 'id'> & { id: bigint })[]>;
  /**
   * Empresas donde el usuario es el único administrador activo (RN-07). Cuentan todas, sea cual sea
   * su estado: ninguna empresa puede quedar sin al menos un administrador (D-44).
   */
  companiesWhereOnlyAdmin(userId: bigint): Promise<bigint[]>;
  /** Si maneja un viaje en curso (RN-07, A-06). */
  hasTripInProgress(userId: bigint): Promise<boolean>;
  /**
   * Empresas donde tiene un vínculo vigente: un rol activo, o un pasajero activo como familia,
   * en una empresa en prueba o activa (A-04, RN-05).
   */
  accessibleCompanyIds(userId: bigint): Promise<bigint[]>;
  /** Estado de la empresa y roles activos del usuario en ella; null si la empresa no existe. */
  accessIn(userId: bigint, companyId: bigint): Promise<CompanyAccessRecord | null>;
}

export function createCompanyAccessRepository(prisma: PrismaClient): CompanyAccessRepository {
  return {
    async listCompanies(userId) {
      const [members, families] = await Promise.all([
        prisma.companyMember.findMany({
          where: { userId, status: 'ACTIVE' },
          select: { role: true, company: { select: { id: true, name: true, status: true, timeZone: true } } },
        }),
        prisma.familyMember.findMany({
          where: { userId, deactivatedAt: null, passenger: { deactivatedAt: null } },
          select: {
            type: true,
            passenger: { select: { company: { select: { id: true, name: true, status: true, timeZone: true } } } },
          },
        }),
      ]);

      const byCompany = new Map<bigint, Omit<MyCompany, 'id'> & { id: bigint }>();
      const add = (company: Omit<MyCompany, 'id' | 'roles'> & { id: bigint }, role: CompanyRole) => {
        const entry = byCompany.get(company.id) ?? { ...company, roles: [] };
        if (!entry.roles.includes(role)) entry.roles.push(role);
        byCompany.set(company.id, entry);
      };
      for (const member of members) add(member.company, member.role);
      for (const family of families) add(family.passenger.company, family.type);
      return [...byCompany.values()].sort((a, b) => a.name.localeCompare(b.name));
    },

    async companiesWhereOnlyAdmin(userId) {
      const adminOf = await prisma.companyMember.findMany({
        where: { userId, role: 'ADMIN', status: 'ACTIVE' },
        select: { companyId: true },
      });
      const result: bigint[] = [];
      for (const { companyId } of adminOf) {
        const others = await prisma.companyMember.count({
          where: { companyId, role: 'ADMIN', status: 'ACTIVE', userId: { not: userId }, user: { status: 'ACTIVE' } },
        });
        if (others === 0) result.push(companyId);
      }
      return result;
    },

    async hasTripInProgress(userId) {
      return (await prisma.trip.count({ where: { driverId: userId, status: 'IN_PROGRESS' } })) > 0;
    },

    async accessibleCompanyIds(userId) {
      const open = { status: { in: OPEN_COMPANY_STATUSES } };
      const [members, families] = await Promise.all([
        prisma.companyMember.findMany({
          where: { userId, status: 'ACTIVE', company: open },
          select: { companyId: true },
        }),
        prisma.familyMember.findMany({
          where: { userId, deactivatedAt: null, passenger: { deactivatedAt: null, company: open } },
          select: { passenger: { select: { companyId: true } } },
        }),
      ]);
      const ids = [...members.map((m) => m.companyId), ...families.map((f) => f.passenger.companyId)];
      return [...new Set(ids)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    },

    async accessIn(userId, companyId) {
      const company = await prisma.company.findUnique({ where: { id: companyId }, select: { status: true } });
      if (!company) return null;
      const [members, families] = await Promise.all([
        prisma.companyMember.findMany({ where: { userId, companyId, status: 'ACTIVE' }, select: { role: true } }),
        prisma.familyMember.findMany({
          where: { userId, deactivatedAt: null, passenger: { companyId, deactivatedAt: null } },
          select: { type: true },
        }),
      ]);
      const roles = new Set<CompanyRole>([...members.map((m) => m.role), ...families.map((f) => f.type)]);
      const drivingTrip =
        company.status === 'SUSPENDED' &&
        roles.has('DRIVER') &&
        (await prisma.trip.count({ where: { companyId, driverId: userId, status: 'IN_PROGRESS' } })) > 0;
      return { companyStatus: company.status, roles: [...roles], drivingTrip };
    },
  };
}
