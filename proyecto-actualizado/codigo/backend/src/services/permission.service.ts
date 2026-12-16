import { AppError } from '../lib/errors';
import { can, PERMISSIONS, type Action, type Role } from '../lib/permissions';
import { OPEN_COMPANY_STATUSES, type MembershipRepository } from '../repositories/membership.repository';
import type { UserRecord, UserRepository } from '../repositories/user.repository';
import type { AuthContext } from './session.service';

/** Lo que puede hacer quien hace el pedido, ya resuelto contra la empresa activa del token. */
export interface Access {
  userId: bigint;
  sessionId: string;
  /** La empresa activa. Null solo en las acciones de plataforma. */
  companyId: bigint | null;
  roles: ReadonlySet<Role>;
  /** El administrador del sistema trabaja en una empresa donde no es administrador (P-12). */
  asSystemAdmin: boolean;
}

export const permissionMessages = {
  companyRequired: 'Elegí con qué empresa querés trabajar.',
  noCompanyAccess: 'No tenés acceso a esa empresa. Elegí otra.',
  forbidden: 'No tenés permiso para hacer esto.',
} as const;

export interface PermissionService {
  /**
   * Resuelve los roles en la empresa activa y aplica la matriz (A-11). Sin empresa activa,
   * 409 COMPANY_REQUIRED; sin vínculo vigente con ella, 404 (RN-08, nunca 403); sin el rol, 403.
   */
  authorize(auth: AuthContext, action: Action): Promise<Access>;
  /**
   * La empresa activa al abrir o renovar una sesión (A-04): la última elegida si sigue sirviendo;
   * si no, la única que tiene; con varias, ninguna hasta que elija. Guarda el resultado.
   */
  resolveActiveCompany(user: UserRecord): Promise<bigint | null>;
}

const invalidSession = () => new AppError(401, 'SESSION_INVALID', 'Tu sesión ya no es válida. Ingresá de nuevo.');

export function createPermissionService(deps: {
  users: UserRepository;
  memberships: MembershipRepository;
}): PermissionService {
  const { users, memberships } = deps;

  /** Roles en una empresa; null si no puede trabajar en ella. */
  async function companyRoles(
    user: Pick<UserRecord, 'id' | 'isSystemAdmin'>,
    companyId: bigint,
  ): Promise<{ roles: Set<Role>; asSystemAdmin: boolean } | null> {
    const access = await memberships.accessIn(user.id, companyId);
    if (!access) return null;
    // Una empresa suspendida o de baja no deja entrar a sus usuarios (RN-05).
    const roles = new Set<Role>(OPEN_COMPANY_STATUSES.includes(access.companyStatus) ? access.roles : []);
    if (user.isSystemAdmin) {
      // Entra a cualquier empresa y la usa como su administrador (RN-06, P-12).
      const asSystemAdmin = !roles.has('ADMIN');
      roles.add('SYSTEM_ADMIN').add('ADMIN');
      return { roles, asSystemAdmin };
    }
    return roles.size > 0 ? { roles, asSystemAdmin: false } : null;
  }

  return {
    async authorize(auth, action) {
      const user = await users.findById(auth.userId);
      if (!user || user.status !== 'ACTIVE') throw invalidSession();
      const base = { userId: user.id, sessionId: auth.sessionId };

      if (PERMISSIONS[action].scope === 'platform') {
        const roles = new Set<Role>(user.isSystemAdmin ? ['SYSTEM_ADMIN'] : []);
        if (!can(roles, action)) throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
        return { ...base, companyId: null, roles, asSystemAdmin: false };
      }

      if (auth.activeCompanyId === null) {
        throw new AppError(409, 'COMPANY_REQUIRED', permissionMessages.companyRequired);
      }
      const access = await companyRoles(user, auth.activeCompanyId);
      if (!access) throw new AppError(404, 'NOT_FOUND', permissionMessages.noCompanyAccess);
      if (!can(access.roles, action)) throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
      return { ...base, companyId: auth.activeCompanyId, ...access };
    },

    async resolveActiveCompany(user) {
      if (user.activeCompanyId !== null && (await companyRoles(user, user.activeCompanyId))) {
        return user.activeCompanyId;
      }
      const ids = await memberships.accessibleCompanyIds(user.id);
      const chosen = ids.length === 1 ? ids[0]! : null;
      if (chosen !== user.activeCompanyId) await users.setActiveCompany(user.id, chosen);
      return chosen;
    },
  };
}

/** Para los services de una empresa: el Access trae siempre la empresa activa. */
export function companyScopeOf(access: Access): { companyId: bigint } {
  if (access.companyId === null) throw new Error('company action without an active company');
  return { companyId: access.companyId };
}
