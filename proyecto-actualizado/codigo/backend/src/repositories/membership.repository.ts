import type { CompanyRole, MyCompany } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';

export interface MembershipRepository {
  /** Las empresas del usuario con sus roles vigentes en cada una (A-02). */
  listCompanies(userId: bigint): Promise<(Omit<MyCompany, 'id'> & { id: bigint })[]>;
  /**
   * Empresas donde el usuario es el único administrador activo (RN-07). Cuentan todas, sea cual sea
   * su estado: ninguna empresa puede quedar sin al menos un administrador (D-44).
   */
  companiesWhereOnlyAdmin(userId: bigint): Promise<bigint[]>;
  /** Si maneja un viaje en curso (RN-07, A-06). */
  hasTripInProgress(userId: bigint): Promise<boolean>;
}

export function createMembershipRepository(prisma: PrismaClient): MembershipRepository {
  return {
    async listCompanies(userId) {
      const [members, families] = await Promise.all([
        prisma.companyMember.findMany({
          where: { userId, status: 'ACTIVE' },
          select: { role: true, company: { select: { id: true, name: true, status: true } } },
        }),
        prisma.familyMember.findMany({
          where: { userId, deactivatedAt: null, passenger: { deactivatedAt: null } },
          select: {
            type: true,
            passenger: { select: { company: { select: { id: true, name: true, status: true } } } },
          },
        }),
      ]);

      const byCompany = new Map<bigint, Omit<MyCompany, 'id'> & { id: bigint }>();
      const add = (company: { id: bigint; name: string; status: MyCompany['status'] }, role: CompanyRole) => {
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
  };
}
