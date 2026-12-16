import type { PrismaClient } from '../generated/prisma/client';
import { dbOf, type Tx } from './transaction';

export interface UserRecord {
  id: bigint;
  email: string | null;
  passwordHash: string | null;
  firstName: string;
  lastName: string;
  phone: string;
  isSystemAdmin: boolean;
  activeCompanyId: bigint | null;
  status: 'ACTIVE' | 'DELETED';
}

export interface NewUser {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface UserRepository {
  findById(id: bigint): Promise<UserRecord | null>;
  /** Solo cuentas no borradas: una cuenta borrada ya no tiene email (RN-07). */
  findByEmail(email: string): Promise<UserRecord | null>;
  /** Devuelve null si el email ya tiene cuenta (RN-74). */
  create(data: NewUser, tx?: Tx): Promise<UserRecord | null>;
  updateProfile(id: bigint, data: Partial<Pick<UserRecord, 'firstName' | 'lastName' | 'phone'>>): Promise<UserRecord>;
  setPasswordHash(id: bigint, passwordHash: string): Promise<void>;
  /** Guarda la última empresa elegida, para la próxima sesión (A-04). */
  setActiveCompany(id: bigint, companyId: bigint | null, tx?: Tx): Promise<void>;
  /**
   * Borrado lógico (RN-07, A-10), en una transacción: la cuenta queda DELETED y sin email
   * (se guarda en deleted_email y queda libre), sin Google ni Apple, sin contraseña y sin sesiones,
   * dispositivos ni vínculos con empresas y pasajeros. No se borra nada más.
   */
  softDelete(id: bigint, now: Date): Promise<void>;
}

const select = {
  id: true,
  email: true,
  passwordHash: true,
  firstName: true,
  lastName: true,
  phone: true,
  isSystemAdmin: true,
  activeCompanyId: true,
  status: true,
} as const;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export function createUserRepository(prisma: PrismaClient): UserRepository {
  return {
    findById: (id) => prisma.user.findUnique({ where: { id }, select }),

    findByEmail: (email) => prisma.user.findFirst({ where: { email, status: 'ACTIVE' }, select }),

    async create(data, tx) {
      try {
        return await dbOf(prisma, tx).user.create({ data, select });
      } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
      }
    },

    updateProfile: (id, data) => prisma.user.update({ where: { id }, data, select }),

    async setPasswordHash(id, passwordHash) {
      await prisma.user.update({ where: { id }, data: { passwordHash } });
    },

    async setActiveCompany(id, companyId, tx) {
      await dbOf(prisma, tx).user.update({ where: { id }, data: { activeCompanyId: companyId } });
    },

    async softDelete(id, now) {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUniqueOrThrow({ where: { id }, select: { email: true } });
        await tx.user.update({
          where: { id },
          data: {
            status: 'DELETED',
            deletedAt: now,
            deletedEmail: user.email,
            email: null,
            googleSub: null,
            appleSub: null,
            passwordHash: null,
            activeCompanyId: null,
          },
        });
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
        await tx.device.deleteMany({ where: { userId: id } });
        await tx.passwordResetToken.updateMany({ where: { userId: id, usedAt: null }, data: { usedAt: now } });
        await tx.companyMember.updateMany({
          where: { userId: id, status: 'ACTIVE' },
          data: { status: 'INACTIVE', deactivatedAt: now },
        });
        await tx.familyMember.updateMany({ where: { userId: id, deactivatedAt: null }, data: { deactivatedAt: now } });
      });
    },
  };
}
