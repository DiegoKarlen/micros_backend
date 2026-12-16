import type { ListMembersQuery, Member, MemberDetail, MemberList, UpdateMemberRequest } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import type { MemberRecord, MemberRepository } from '../repositories/member.repository';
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

export function createMemberService(deps: { members: MemberRepository; clock: Clock }): MemberService {
  const { members, clock } = deps;

  async function find(access: Access, id: bigint): Promise<MemberRecord> {
    // Un id de otra empresa no aparece: 404 (RN-08).
    const member = await members.findById(companyScopeOf(access), id);
    if (!member) throw notFound();
    return member;
  }

  async function update(access: Access, id: bigint, input: UpdateMemberRequest): Promise<Member> {
    const scope = companyScopeOf(access);
    const member = await find(access, id);
    const after = { role: input.role ?? member.role, status: input.status ?? member.status };

    if (after.status === 'ACTIVE' && member.userStatus === 'DELETED') {
      throw new AppError(409, 'ACCOUNT_DELETED', memberMessages.accountDeleted);
    }
    // No se da de baja a un conductor con un viaje de esta empresa en curso (RN-09).
    if (isActiveDriver(member) && !isActiveDriver(after) && (await members.hasTripInProgress(scope, member.userId))) {
      throw new AppError(409, 'TRIP_IN_PROGRESS', memberMessages.tripInProgress);
    }

    const result = await members.update(scope, id, input, access.userId, clock());
    // Ninguna empresa queda sin administrador (RN-07, D-44).
    if (result === 'LAST_ADMIN') throw new AppError(409, 'LAST_ADMIN', memberMessages.lastAdmin);
    if (result === 'ROLE_TAKEN') throw new AppError(409, 'ROLE_TAKEN', memberMessages.roleTaken);
    return toMemberDto(result);
  }

  return {
    async list(access, query) {
      const { data, total } = await members.list(companyScopeOf(access), query);
      return { data: data.map(toMemberDto), total };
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
      const member = await members.addDriverRole(companyScopeOf(access), access.userId, access.userId, clock());
      return toMemberDto(member);
    },
  };
}
