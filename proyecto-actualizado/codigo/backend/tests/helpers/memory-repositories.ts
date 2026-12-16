import type { MyCompany } from '@micros/shared';
import type { Repositories } from '../../src/repositories';
import type { PasswordResetRecord } from '../../src/repositories/password-reset.repository';
import type { SessionRecord } from '../../src/repositories/session.repository';
import type { UserRecord } from '../../src/repositories/user.repository';

interface StoredSession extends SessionRecord {
  tokenHash: string;
  createdAt: Date;
  deviceId: bigint | null;
}

interface StoredReset extends PasswordResetRecord {
  tokenHash: string;
  createdAt: Date;
}

interface StoredUser extends UserRecord {
  deletedEmail: string | null;
}

type Company = Omit<MyCompany, 'id'> & { id: bigint };

/**
 * Repositories en memoria para los tests unitarios: se comportan como los de Prisma
 * (mismas reglas de unicidad y filtros), sin base. Los de integración prueban los reales.
 */
export function memoryRepositories() {
  let nextId = 1n;
  const id = () => nextId++;
  const users: StoredUser[] = [];
  const sessions: StoredSession[] = [];
  const attempts: { email: string; ip: string; succeeded: boolean; createdAt: Date }[] = [];
  const resets: StoredReset[] = [];
  const devices: { id: bigint; userId: bigint }[] = [];
  const companies = new Map<bigint, Company[]>();
  const onlyAdminOf = new Map<bigint, bigint[]>();
  const tripsInProgress = new Set<bigint>();
  let databaseUp = true;

  const copy = (user: StoredUser): UserRecord => ({
    id: user.id,
    email: user.email,
    passwordHash: user.passwordHash,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    isSystemAdmin: user.isSystemAdmin,
    activeCompanyId: user.activeCompanyId,
    status: user.status,
  });
  const find = (userId: bigint) => users.find((user) => user.id === userId);

  const repositories: Repositories = {
    health: { isDatabaseUp: async () => databaseUp },

    users: {
      async findById(userId) {
        const user = find(userId);
        return user ? copy(user) : null;
      },
      async findByEmail(email) {
        const user = users.find((candidate) => candidate.email === email && candidate.status === 'ACTIVE');
        return user ? copy(user) : null;
      },
      async create(data) {
        if (users.some((user) => user.email === data.email)) return null;
        const user: StoredUser = {
          id: id(),
          ...data,
          isSystemAdmin: false,
          activeCompanyId: null,
          status: 'ACTIVE',
          deletedEmail: null,
        };
        users.push(user);
        return copy(user);
      },
      async updateProfile(userId, data) {
        const user = find(userId)!;
        Object.assign(user, data);
        return copy(user);
      },
      async setPasswordHash(userId, passwordHash) {
        find(userId)!.passwordHash = passwordHash;
      },
      async softDelete(userId, now) {
        const user = find(userId)!;
        Object.assign(user, {
          status: 'DELETED',
          deletedEmail: user.email,
          email: null,
          passwordHash: null,
          activeCompanyId: null,
        });
        for (const session of sessions) if (session.userId === userId) session.revokedAt ??= now;
        companies.delete(userId);
      },
    },

    memberships: {
      listCompanies: async (userId) => companies.get(userId) ?? [],
      companiesWhereOnlyAdmin: async (userId) => onlyAdminOf.get(userId) ?? [],
      hasTripInProgress: async (userId) => tripsInProgress.has(userId),
    },

    sessions: {
      async create(data, now) {
        sessions.push({ id: id(), ...data, revokedAt: null, createdAt: now, deviceId: null });
      },
      async findByTokenHash(tokenHash) {
        const session = sessions.find((candidate) => candidate.tokenHash === tokenHash);
        return session ? { ...session } : null;
      },
      async closeRotated(sessionId, now) {
        const session = sessions.find((candidate) => candidate.id === sessionId && !candidate.revokedAt);
        if (!session) return false;
        session.revokedAt = now;
        return true;
      },
      async wasRotated(session) {
        return sessions.some(
          (candidate) =>
            candidate.tokenFamily === session.tokenFamily &&
            candidate.id > session.id &&
            session.revokedAt !== null &&
            candidate.createdAt >= session.revokedAt,
        );
      },
      async isActive(userId, tokenFamily, now) {
        return sessions.some(
          (session) =>
            session.userId === userId &&
            session.tokenFamily === tokenFamily &&
            !session.revokedAt &&
            session.expiresAt > now,
        );
      },
      async revokeFamily(userId, tokenFamily, now) {
        for (const session of sessions) {
          if (session.userId !== userId || session.tokenFamily !== tokenFamily) continue;
          session.revokedAt ??= now;
          if (session.deviceId !== null) {
            const index = devices.findIndex((device) => device.id === session.deviceId);
            if (index >= 0) devices.splice(index, 1);
          }
        }
      },
      async revokeAll(userId, now, exceptFamily) {
        for (const session of sessions) {
          if (session.userId === userId && session.tokenFamily !== exceptFamily) session.revokedAt ??= now;
        }
      },
    },

    loginAttempts: {
      async record(data, now) {
        attempts.push({ ...data, createdAt: now });
      },
      async failuresByEmail(email, since, limit) {
        const lastSuccess = attempts
          .filter((attempt) => attempt.email === email && attempt.succeeded && attempt.createdAt >= since)
          .at(-1)?.createdAt;
        return attempts
          .filter(
            (attempt) =>
              attempt.email === email &&
              !attempt.succeeded &&
              (lastSuccess ? attempt.createdAt > lastSuccess : attempt.createdAt >= since),
          )
          .map((attempt) => attempt.createdAt)
          .reverse()
          .slice(0, limit);
      },
      async failuresByIp(ip, since, limit) {
        return attempts
          .filter((attempt) => attempt.ip === ip && !attempt.succeeded && attempt.createdAt >= since)
          .map((attempt) => attempt.createdAt)
          .reverse()
          .slice(0, limit);
      },
    },

    passwordResets: {
      async create(data, now) {
        resets.push({ id: id(), ...data, usedAt: null, createdAt: now });
      },
      async findByTokenHash(tokenHash) {
        const reset = resets.find((candidate) => candidate.tokenHash === tokenHash);
        return reset ? { ...reset } : null;
      },
      countSince: async (userId, since) =>
        resets.filter((reset) => reset.userId === userId && reset.createdAt >= since).length,
      async consume(record, passwordHash, now) {
        const reset = resets.find((candidate) => candidate.id === record.id);
        if (!reset || reset.usedAt) return false;
        for (const other of resets) if (other.userId === record.userId) other.usedAt ??= now;
        find(record.userId)!.passwordHash = passwordHash;
        for (const session of sessions) if (session.userId === record.userId) session.revokedAt ??= now;
        return true;
      },
    },
  };

  return {
    repositories,
    users,
    sessions,
    devices,
    attempts,
    resets,
    setDatabaseUp: (up: boolean) => {
      databaseUp = up;
    },
    addCompany: (userId: bigint, company: Company) =>
      companies.set(userId, [...(companies.get(userId) ?? []), company]),
    setOnlyAdminOf: (userId: bigint, companyIds: bigint[]) => onlyAdminOf.set(userId, companyIds),
    setTripInProgress: (userId: bigint) => tripsInProgress.add(userId),
    makeSystemAdmin: (userId: bigint) => {
      find(userId)!.isSystemAdmin = true;
    },
    attachDevice: (sessionFamily: string) => {
      const device = { id: id(), userId: sessions.find((s) => s.tokenFamily === sessionFamily)!.userId };
      devices.push(device);
      for (const session of sessions) if (session.tokenFamily === sessionFamily) session.deviceId = device.id;
      return device;
    },
  };
}

export type MemoryRepositories = ReturnType<typeof memoryRepositories>;
