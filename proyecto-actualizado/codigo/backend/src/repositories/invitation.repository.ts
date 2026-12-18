import type { InvitationRole, InvitationStatus } from '@micros/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { assertCompanyScope, companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

interface Person {
  id: bigint;
  firstName: string;
  lastName: string;
}

/** Una invitación (tabla invitation, A-01), con el pasajero y quien invitó. */
export interface InvitationRecord {
  id: bigint;
  companyId: bigint;
  role: InvitationRole;
  passengerId: bigint | null;
  name: string;
  mobilePhone: string;
  email: string | null;
  invitedBy: bigint;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: bigint | null;
  canceledAt: Date | null;
  createdAt: Date;
  passenger: Person | null;
  inviter: Person;
}

/** Lo que se muestra antes de aceptar (A-16): además, la empresa. */
export interface InvitationWithCompany extends InvitationRecord {
  company: { name: string; status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' };
}

export interface NewInvitation {
  role: InvitationRole;
  passengerId: bigint | null;
  name: string;
  mobilePhone: string;
  email: string | null;
  tokenHash: string;
  invitedBy: bigint;
  expiresAt: Date;
}

export interface InvitationFilter {
  status?: InvitationStatus;
  /** Solo las que mandó esa persona. */
  invitedBy?: bigint;
  /** Solo las de ese pasajero (E-15). */
  passengerId?: bigint;
  page: number;
  pageSize: number;
}

export interface InvitationRepository {
  create(scope: CompanyScope, data: NewInvitation, now: Date, tx?: Tx): Promise<InvitationRecord>;
  /** Las de la empresa activa, de la más nueva a la más vieja. `now` decide cuáles están vencidas. */
  list(scope: CompanyScope, filter: InvitationFilter, now: Date): Promise<{ data: InvitationRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<InvitationRecord | null>;
  /** La última invitación a un responsable de esa familia sin aceptar ni cancelar, aunque haya vencido (E-06). */
  findOpenForFamily(scope: CompanyScope, familyId: bigint, tx?: Tx): Promise<InvitationRecord | null>;
  /** Por el hash del token, de cualquier empresa: la usa quien todavía no tiene empresa activa. */
  findByTokenHash(tokenHash: string, tx?: Tx): Promise<InvitationWithCompany | null>;
  /** Le pone un token y un vencimiento nuevos: el link anterior deja de servir. */
  renew(scope: CompanyScope, id: bigint, tokenHash: string, expiresAt: Date, tx?: Tx): Promise<InvitationRecord>;
  cancel(scope: CompanyScope, id: bigint, now: Date, tx?: Tx): Promise<InvitationRecord>;
  /**
   * La marca usada solo si todavía sirve (sin usar, sin cancelar y sin vencer), de forma atómica:
   * dos pedidos a la vez con el mismo link no la usan dos veces (RN-02). Devuelve si la marcó.
   */
  markUsed(id: bigint, userId: bigint, now: Date, tx?: Tx): Promise<boolean>;
}

const person = { select: { id: true, firstName: true, lastName: true } } as const;

const select = {
  id: true,
  companyId: true,
  role: true,
  passengerId: true,
  name: true,
  mobilePhone: true,
  email: true,
  invitedBy: true,
  expiresAt: true,
  usedAt: true,
  usedBy: true,
  canceledAt: true,
  createdAt: true,
  passenger: person,
  invitedByUser: person,
} as const;

type Row = Omit<InvitationRecord, 'inviter'> & { invitedByUser: Person };

const toRecord = ({ invitedByUser, ...row }: Row): InvitationRecord => ({ ...row, inviter: invitedByUser });

/** Las condiciones de cada estado (E-08). */
export function statusWhere(status: InvitationStatus, now: Date): Prisma.InvitationWhereInput {
  switch (status) {
    case 'ACCEPTED':
      return { usedAt: { not: null } };
    case 'CANCELED':
      return { usedAt: null, canceledAt: { not: null } };
    case 'EXPIRED':
      return { usedAt: null, canceledAt: null, expiresAt: { lte: now } };
    case 'PENDING':
      return { usedAt: null, canceledAt: null, expiresAt: { gt: now } };
  }
}

export function createInvitationRepository(prisma: PrismaClient): InvitationRepository {
  return {
    async create(scope, data, now, tx) {
      const row = await dbOf(prisma, tx).invitation.create({
        data: companyData(scope, { ...data, createdAt: now }),
        select,
      });
      return toRecord(row);
    },

    async list(scope, { status, invitedBy, passengerId, page, pageSize }, now) {
      const where = companyWhere(scope, {
        ...(status && statusWhere(status, now)),
        ...(invitedBy !== undefined && { invitedBy }),
        ...(passengerId !== undefined && { passengerId }),
      });
      const [rows, total] = await Promise.all([
        prisma.invitation.findMany({
          where,
          select,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.invitation.count({ where }),
      ]);
      return { data: rows.map(toRecord), total };
    },

    async findById(scope, id, tx) {
      const row = await dbOf(prisma, tx).invitation.findFirst({ where: companyWhere(scope, { id }), select });
      return row ? toRecord(row) : null;
    },

    async findOpenForFamily(scope, familyId, tx) {
      const row = await dbOf(prisma, tx).invitation.findFirst({
        where: companyWhere(scope, {
          role: 'GUARDIAN' as const,
          usedAt: null,
          canceledAt: null,
          passenger: { familyId },
        }),
        select,
        orderBy: { id: 'desc' },
      });
      return row && toRecord(row);
    },

    async findByTokenHash(tokenHash, tx) {
      const row = await dbOf(prisma, tx).invitation.findUnique({
        where: { tokenHash },
        select: { ...select, company: { select: { name: true, status: true } } },
      });
      return row ? { ...toRecord(row), company: row.company } : null;
    },

    async renew(scope, id, tokenHash, expiresAt, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const { count } = await db.invitation.updateMany({
        where: companyWhere(scope, { id }),
        data: { tokenHash, expiresAt },
      });
      if (count !== 1) throw new Error(`invitation ${id} is not in company ${scope.companyId}`);
      return toRecord(await db.invitation.findUniqueOrThrow({ where: { id }, select }));
    },

    async cancel(scope, id, now, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const { count } = await db.invitation.updateMany({
        where: companyWhere(scope, { id }),
        data: { canceledAt: now },
      });
      if (count !== 1) throw new Error(`invitation ${id} is not in company ${scope.companyId}`);
      return toRecord(await db.invitation.findUniqueOrThrow({ where: { id }, select }));
    },

    async markUsed(id, userId, now, tx) {
      const { count } = await dbOf(prisma, tx).invitation.updateMany({
        where: { id, usedAt: null, canceledAt: null, expiresAt: { gt: now } },
        data: { usedAt: now, usedBy: userId },
      });
      return count === 1;
    },
  };
}
