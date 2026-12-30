import type { ListMembersQuery, Member, MemberDetail, MemberList, UpdateMemberRequest } from '@micros/shared';
import type { Realtime } from '../lib/realtime';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import type { MemberRecord, MemberRepository } from '../repositories/member.repository';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

export const memberMessages = {
  lastAdmin: 'La empresa tiene que tener al menos un administrador. Sumá otro administrador antes de quitar este.',
  roleTaken: 'Esa persona ya tiene ese rol en la empresa.',
  tripInProgress: 'No se puede dar de baja a un conductor con un viaje en curso. Esperá a que lo termine.',
  accountDeleted: 'Esa persona borró su cuenta. Para que vuelva, invitala de nuevo.',
  systemAdminDrive: 'El administrador del sistema no puede sumarse como conductor de una empresa.',
} as const;

export interface MemberService {
  /** Administradores y conductores de la empresa, con filtro por rol y estado (E-02). */
  list(access: Access, query: ListMembersQuery): Promise<MemberList>;
  /** Un miembro con sus recorridos asignados (E-02). */
  get(access: Access, id: bigint): Promise<MemberDetail>;
  /** Cambia el rol o lo activa y desactiva (E-02, RN-07, RN-09). */
  update(access: Access, id: bigint, input: UpdateMemberRequest): Promise<Member>;
  /** Baja lógica del vínculo (E-02, RN-09). */
  deactivate(access: Access, id: bigint): Promise<void>;
  /** Yo manejo: suma el rol conductor al administrador que lo pide (E-02, P-01). */
  driveMyself(access: Access): Promise<Member>;
}

export function toMemberDto({ userStatus: _userStatus, ...member }: MemberRecord): Member {
  return {
    ...member,
    id: member.id.toString(),
    userId: member.userId.toString(),
    deactivatedAt: member.deactivatedAt?.toISOString() ?? null,
    createdAt: member.createdAt.toISOString(),
  };
}

const isActiveDriver = (member: { role: string; status: string }) =>
  member.role === 'DRIVER' && member.status === 'ACTIVE';

const isActiveAdmin = (member: { role: string; status: string; userStatus?: string }) =>
  member.role === 'ADMIN' && member.status === 'ACTIVE' && member.userStatus !== 'DELETED';

export function createMemberService(deps: {
  members: MemberRepository;
  changeLog: ChangeLogService;
  realtime: Pick<Realtime, 'disconnectUser'>;
  clock: Clock;
}): MemberService {
  const { members, changeLog, realtime, clock } = deps;

  async function find(access: Access, id: bigint): Promise<MemberRecord> {
    // Un id de otra empresa no aparece: 404 (RN-08).
    const member = await members.findById(companyScopeOf(access), id);
    if (!member) throw notFound();
    return member;
  }

  async function update(access: Access, id: bigint, input: UpdateMemberRequest): Promise<Member> {
    const scope = companyScopeOf(access);
    await find(access, id);

    // Todo adentro de la transacción con la empresa bloqueada: dos cambios a la vez no la dejan
    // sin administrador (RN-07, D-44). Un AppError deshace lo escrito.
    const updated = await members.withCompanyLock(scope, async (tx) => {
      const before = (await members.findById(scope, id, tx))!;
      const after = { role: input.role ?? before.role, status: input.status ?? before.status };

      if (after.status === 'ACTIVE' && before.userStatus === 'DELETED') {
        throw new AppError(409, 'ACCOUNT_DELETED', memberMessages.accountDeleted);
      }
      const stopsDriving = isActiveDriver(before) && !isActiveDriver(after);
      // No se da de baja a un conductor con un viaje de esta empresa en curso (RN-09).
      if (stopsDriving && (await members.hasTripInProgress(scope, before.userId, tx))) {
        throw new AppError(409, 'TRIP_IN_PROGRESS', memberMessages.tripInProgress);
      }

      const deactivates = before.status === 'ACTIVE' && after.status === 'INACTIVE';
      const result = await members.applyChanges(
        scope,
        id,
        {
          ...input,
          ...(deactivates && { deactivatedAt: clock() }),
          ...(after.status === 'ACTIVE' && { deactivatedAt: null }),
        },
        tx,
      );
      if (result === 'ROLE_TAKEN') throw new AppError(409, 'ROLE_TAKEN', memberMessages.roleTaken);
      // Ninguna empresa queda sin administrador (RN-07, D-44): si este era el último, se deshace.
      if (
        isActiveAdmin(before) &&
        !isActiveAdmin(result) &&
        (await members.countOtherActiveAdmins(scope, id, tx)) === 0
      ) {
        throw new AppError(409, 'LAST_ADMIN', memberMessages.lastAdmin);
      }

      // Si deja de manejar, sus recorridos quedan sin conductor (RN-09) y sus vehículos sin
      // conductor habitual (D-45).
      const unassigned = stopsDriving ? await members.unassignDriver(scope, before.userId, tx) : null;
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'company_member',
          entityId: id,
          action: deactivates ? 'DEACTIVATE' : 'UPDATE',
          before: { role: before.role, status: before.status },
          after: {
            role: result.role,
            status: result.status,
            ...(unassigned && unassigned.routeIds.length > 0 && { unassignedRouteIds: unassigned.routeIds }),
            ...(unassigned && unassigned.vehicleIds.length > 0 && { unassignedVehicleIds: unassigned.vehicleIds }),
          },
        },
        tx,
      );
      return result;
    });
    // Con otro rol o dado de baja, sus sockets se vuelven a conectar con lo que tiene ahora (A-11).
    realtime.disconnectUser(updated.userId);
    return toMemberDto(updated);
  }

  return {
    async list(access, query) {
      const scope = companyScopeOf(access);
      const { data, total } = await members.list(scope, query);
      // Los recorridos de todos los conductores de la página van en una sola consulta (E-02, RN-09).
      const routes = await members.routesOfDrivers(
        scope,
        data.map((member) => member.userId),
      );
      return {
        data: data.map((member) => ({
          ...toMemberDto(member),
          // Un administrador no maneja: vacío, aunque la misma persona también sea conductor.
          routes:
            member.role === 'DRIVER'
              ? (routes.get(member.userId) ?? []).map((route) => ({ ...route, id: route.id.toString() }))
              : [],
        })),
        total,
      };
    },

    async get(access, id) {
      const member = await find(access, id);
      const routes = await members.routesOf(companyScopeOf(access), member.userId);
      return {
        ...toMemberDto(member),
        routes: routes.map((route) => ({ ...route, id: route.id.toString() })),
      };
    },

    update,

    async deactivate(access, id) {
      await update(access, id, { status: 'INACTIVE' });
    },

    async driveMyself(access) {
      if (access.asSystemAdmin) throw new AppError(403, 'FORBIDDEN', memberMessages.systemAdminDrive);
      const scope = companyScopeOf(access);
      const member = await members.withCompanyLock(scope, async (tx) => {
        const { member: driver, previousStatus } = await members.activateRole(
          scope,
          access.userId,
          'DRIVER',
          clock(),
          tx,
        );
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'company_member',
            entityId: driver.id,
            action: previousStatus ? 'UPDATE' : 'CREATE',
            before: previousStatus ? { role: 'DRIVER', status: previousStatus } : null,
            after: { role: 'DRIVER', status: 'ACTIVE' },
          },
          tx,
        );
        return driver;
      });
      return toMemberDto(member);
    },
  };
}
