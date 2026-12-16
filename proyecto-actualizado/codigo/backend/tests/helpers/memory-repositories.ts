import type { CompanyRole, CompanyStatus, MemberRole, MemberStatus } from '@micros/shared';
import type { Repositories } from '../../src/repositories';
import type { ChangeLogEntry } from '../../src/repositories/change-log.repository';
import type { CompanyRecord } from '../../src/repositories/company.repository';
import type { MemberRecord } from '../../src/repositories/member.repository';
import { OPEN_COMPANY_STATUSES } from '../../src/repositories/membership.repository';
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

interface StoredMember {
  id: bigint;
  userId: bigint;
  companyId: bigint;
  role: MemberRole;
  status: MemberStatus;
  deactivatedAt: Date | null;
  createdAt: Date;
}

/** Un vínculo de familia (responsable o autorizado de un pasajero) con una empresa. */
interface StoredFamilyRole {
  userId: bigint;
  companyId: bigint;
  role: 'GUARDIAN' | 'AUTHORIZED';
  active: boolean;
}

interface StoredVehicle {
  id: bigint;
  companyId: bigint;
  regularDriverId: bigint | null;
}

interface StoredRoute {
  id: bigint;
  companyId: bigint;
  name: string;
  direction: 'OUTBOUND' | 'RETURN';
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  driverId: bigint | null;
}

const byId = (a: { id: bigint }, b: { id: bigint }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Repositories en memoria para los tests unitarios: se comportan como los de Prisma
 * (mismas reglas de unicidad, filtros y empresa activa), sin base. Los de integración prueban los reales.
 */
export function memoryRepositories() {
  let nextId = 1n;
  const id = () => nextId++;
  const users: StoredUser[] = [];
  const sessions: StoredSession[] = [];
  const attempts: { email: string; ip: string; succeeded: boolean; createdAt: Date }[] = [];
  const resets: StoredReset[] = [];
  const devices: { id: bigint; userId: bigint }[] = [];
  const companies: CompanyRecord[] = [];
  const members: StoredMember[] = [];
  const familyRoles: StoredFamilyRole[] = [];
  const routes: StoredRoute[] = [];
  const vehicles: StoredVehicle[] = [];
  const trips: { companyId: bigint | null; driverId: bigint }[] = [];
  const changeLog: (ChangeLogEntry & { createdAt: Date })[] = [];
  const parameters = new Map<string, string>([['trial_days', '30']]);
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
  const findCompany = (companyId: bigint) => companies.find((company) => company.id === companyId);

  const memberRecord = (member: StoredMember): MemberRecord => {
    const user = find(member.userId)!;
    return {
      ...member,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      userStatus: user.status,
    };
  };

  /** Roles activos del usuario en la empresa, sin mirar el estado de la empresa. */
  const rolesIn = (userId: bigint, companyId: bigint): CompanyRole[] => [
    ...new Set<CompanyRole>([
      ...members
        .filter((m) => m.userId === userId && m.companyId === companyId && m.status === 'ACTIVE')
        .map((m) => m.role),
      ...familyRoles.filter((f) => f.userId === userId && f.companyId === companyId && f.active).map((f) => f.role),
    ]),
  ];

  const isActiveDriver = (member: { role: MemberRole; status: MemberStatus }) =>
    member.role === 'DRIVER' && member.status === 'ACTIVE';

  const activeAdmins = (companyId: bigint) =>
    members.filter(
      (m) =>
        m.companyId === companyId && m.role === 'ADMIN' && m.status === 'ACTIVE' && find(m.userId)?.status === 'ACTIVE',
    );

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
      async setActiveCompany(userId, companyId) {
        find(userId)!.activeCompanyId = companyId;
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
        for (const member of members) {
          if (member.userId === userId && member.status === 'ACTIVE') {
            Object.assign(member, { status: 'INACTIVE', deactivatedAt: now });
          }
        }
        for (const family of familyRoles) if (family.userId === userId) family.active = false;
      },
    },

    memberships: {
      async listCompanies(userId) {
        return companies
          .map((company) => ({
            id: company.id,
            name: company.name,
            status: company.status,
            roles: rolesIn(userId, company.id),
          }))
          .filter((company) => company.roles.length > 0)
          .sort((a, b) => a.name.localeCompare(b.name));
      },
      async companiesWhereOnlyAdmin(userId) {
        return members
          .filter((m) => m.userId === userId && m.role === 'ADMIN' && m.status === 'ACTIVE')
          .filter((m) => activeAdmins(m.companyId).every((other) => other.userId === userId))
          .map((m) => m.companyId);
      },
      hasTripInProgress: async (userId) => trips.some((trip) => trip.driverId === userId),
      async accessibleCompanyIds(userId) {
        return companies
          .filter((company) => OPEN_COMPANY_STATUSES.includes(company.status))
          .filter((company) => rolesIn(userId, company.id).length > 0)
          .sort(byId)
          .map((company) => company.id);
      },
      async accessIn(userId, companyId) {
        const company = findCompany(companyId);
        return company ? { companyStatus: company.status, roles: rolesIn(userId, companyId) } : null;
      },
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
      async closeOpen(userId, tokenFamily, now) {
        for (const session of sessions) {
          if (session.userId === userId && session.tokenFamily === tokenFamily) session.revokedAt ??= now;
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

    companies: {
      async register(data, adminUserId, now) {
        const company: CompanyRecord = { id: id(), ...data, taxId: null, createdAt: now };
        companies.push(company);
        members.push({
          id: id(),
          userId: adminUserId,
          companyId: company.id,
          role: 'ADMIN',
          status: 'ACTIVE',
          deactivatedAt: null,
          createdAt: now,
        });
        find(adminUserId)!.activeCompanyId = company.id;
        changeLog.push({
          companyId: company.id,
          userId: adminUserId,
          entity: 'company',
          entityId: company.id,
          action: 'CREATE',
          after: { ...data },
          createdAt: now,
        });
        return { ...company };
      },
      async findById(companyId) {
        const company = findCompany(companyId);
        return company ? { ...company } : null;
      },
      async findCurrent(scope) {
        const company = findCompany(scope.companyId);
        return company ? { ...company } : null;
      },
      async updateCurrent(scope, changes, actorId, now) {
        const company = findCompany(scope.companyId)!;
        const keys = Object.keys(changes) as (keyof typeof changes)[];
        const before = Object.fromEntries(keys.map((key) => [key, company[key]]));
        Object.assign(company, changes);
        changeLog.push({
          companyId: scope.companyId,
          userId: actorId,
          entity: 'company',
          entityId: scope.companyId,
          action: 'UPDATE',
          before,
          after: { ...changes },
          createdAt: now,
        });
        return { ...company };
      },
    },

    members: {
      async list(scope, { role, status, page, pageSize }) {
        const all = members
          .filter(
            (m) => m.companyId === scope.companyId && (!role || m.role === role) && (!status || m.status === status),
          )
          .map(memberRecord)
          .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || byId(a, b));
        return { data: all.slice((page - 1) * pageSize, page * pageSize), total: all.length };
      },
      async findById(scope, memberId) {
        const member = members.find((m) => m.id === memberId && m.companyId === scope.companyId);
        return member ? memberRecord(member) : null;
      },
      async routesOf(scope, userId) {
        return routes
          .filter((route) => route.companyId === scope.companyId && route.driverId === userId)
          .map(({ id: routeId, name, direction, status }) => ({ id: routeId, name, direction, status }))
          .sort((a, b) => a.name.localeCompare(b.name));
      },
      hasTripInProgress: async (scope, userId) =>
        trips.some((trip) => trip.companyId === scope.companyId && trip.driverId === userId),
      async update(scope, memberId, changes, actorId, now) {
        const member = members.find((m) => m.id === memberId && m.companyId === scope.companyId)!;
        const before = { role: member.role, status: member.status };
        const after = { role: changes.role ?? member.role, status: changes.status ?? member.status };
        const taken = members.some(
          (m) => m !== member && m.userId === member.userId && m.companyId === scope.companyId && m.role === after.role,
        );
        if (taken) return 'ROLE_TAKEN';
        const snapshot = { ...member };
        Object.assign(member, after);
        if (after.status === 'INACTIVE' && before.status === 'ACTIVE') member.deactivatedAt = now;
        if (after.status === 'ACTIVE') member.deactivatedAt = null;
        if (activeAdmins(scope.companyId).length === 0) {
          Object.assign(member, snapshot);
          return 'LAST_ADMIN';
        }
        const unassignedRouteIds: bigint[] = [];
        const unassignedVehicleIds: bigint[] = [];
        if (isActiveDriver(before) && !isActiveDriver(after)) {
          for (const route of routes) {
            if (route.companyId === scope.companyId && route.driverId === member.userId) {
              route.driverId = null;
              unassignedRouteIds.push(route.id);
            }
          }
          for (const vehicle of vehicles) {
            if (vehicle.companyId === scope.companyId && vehicle.regularDriverId === member.userId) {
              vehicle.regularDriverId = null;
              unassignedVehicleIds.push(vehicle.id);
            }
          }
        }
        changeLog.push({
          companyId: scope.companyId,
          userId: actorId,
          entity: 'company_member',
          entityId: memberId,
          action: after.status === 'INACTIVE' && before.status === 'ACTIVE' ? 'DEACTIVATE' : 'UPDATE',
          before,
          after: {
            ...after,
            ...(unassignedRouteIds.length > 0 && { unassignedRouteIds }),
            ...(unassignedVehicleIds.length > 0 && { unassignedVehicleIds }),
          },
          createdAt: now,
        });
        return memberRecord(member);
      },
      async addDriverRole(scope, userId, actorId, now) {
        let member = members.find((m) => m.userId === userId && m.companyId === scope.companyId && m.role === 'DRIVER');
        const before = member ? { role: member.role, status: member.status } : null;
        if (member) Object.assign(member, { status: 'ACTIVE', deactivatedAt: null });
        else {
          member = {
            id: id(),
            userId,
            companyId: scope.companyId,
            role: 'DRIVER',
            status: 'ACTIVE',
            deactivatedAt: null,
            createdAt: now,
          };
          members.push(member);
        }
        changeLog.push({
          companyId: scope.companyId,
          userId: actorId,
          entity: 'company_member',
          entityId: member.id,
          action: before ? 'UPDATE' : 'CREATE',
          before,
          after: { role: 'DRIVER', status: 'ACTIVE' },
          createdAt: now,
        });
        return memberRecord(member);
      },
    },

    changeLog: {
      async record(entry, now) {
        changeLog.push({ ...entry, createdAt: now });
      },
    },

    parameters: { getValue: async (key) => parameters.get(key) ?? null },
  };

  /** Crea una empresa con datos de ejemplo. */
  function createCompany(data: Partial<CompanyRecord> = {}): CompanyRecord {
    const company: CompanyRecord = {
      id: id(),
      name: 'Transporte',
      country: 'UY',
      timeZone: 'America/Montevideo',
      taxId: null,
      contactName: 'Contacto',
      contactPhone: '099 000 000',
      contactEmail: 'contacto@test.local',
      status: 'ACTIVE',
      trialEndsOn: null,
      billingDay: 1,
      createdAt: new Date('2026-12-01T12:00:00Z'),
      ...data,
    };
    companies.push(company);
    return company;
  }

  return {
    repositories,
    users,
    sessions,
    devices,
    attempts,
    resets,
    companies,
    members,
    routes,
    changeLog,
    parameters,
    setDatabaseUp: (up: boolean) => {
      databaseUp = up;
    },
    createCompany,
    /**
     * Le da a un usuario roles en una empresa (la crea si no existe): ADMIN y DRIVER como miembro,
     * GUARDIAN y AUTHORIZED como familia de un pasajero.
     */
    addCompany(
      userId: bigint,
      company: { id?: bigint; name?: string; status?: CompanyStatus; roles: CompanyRole[] },
    ): CompanyRecord {
      const stored =
        (company.id !== undefined && findCompany(company.id)) ||
        createCompany({
          ...(company.id !== undefined && { id: company.id }),
          ...(company.name && { name: company.name }),
          ...(company.status && { status: company.status }),
        });
      for (const role of company.roles) {
        if (role === 'ADMIN' || role === 'DRIVER') {
          members.push({
            id: id(),
            userId,
            companyId: stored.id,
            role,
            status: 'ACTIVE',
            deactivatedAt: null,
            createdAt: new Date('2026-12-01T12:00:00Z'),
          });
        } else {
          familyRoles.push({ userId, companyId: stored.id, role, active: true });
        }
      }
      return stored;
    },
    addRoute(companyId: bigint, driverId: bigint | null, name = 'Ida escuela') {
      const route: StoredRoute = { id: id(), companyId, name, direction: 'OUTBOUND', status: 'ACTIVE', driverId };
      routes.push(route);
      return route;
    },
    addVehicle(companyId: bigint, regularDriverId: bigint | null) {
      const vehicle: StoredVehicle = { id: id(), companyId, regularDriverId };
      vehicles.push(vehicle);
      return vehicle;
    },
    /** Un viaje en curso de ese conductor, en una empresa (o en ninguna en particular). */
    setTripInProgress: (userId: bigint, companyId: bigint | null = null) => {
      trips.push({ companyId, driverId: userId });
    },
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
