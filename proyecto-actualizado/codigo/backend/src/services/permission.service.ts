import type { TermsRepository } from '../repositories/terms.repository';
import { AppError } from '../lib/errors';
import { can, PERMISSIONS, type Action, type Role } from '../lib/permissions';
import { OPEN_COMPANY_STATUSES, type CompanyAccessRepository } from '../repositories/company-access.repository';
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
  companyUnavailable: 'Esa empresa no está disponible. Elegí otra.',
  forbidden: 'No tenés permiso para hacer esto.',
  consentRequired: 'Aceptá el consentimiento para seguir.',
} as const;

const FAMILY_ROLES: readonly Role[] = ['GUARDIAN', 'AUTHORIZED'];

/**
 * Lo que el conductor puede seguir haciendo en una empresa suspendida mientras tiene un viaje en curso,
 * para terminarlo (P-02). Iniciar uno nuevo no: no está acá.
 */
export const FINISHING_TRIP_ACTIONS: readonly Action[] = [
  'trip.read',
  'trip.mark',
  'trip.arrive',
  'trip.depart',
  'trip.pending',
  'trip.locate',
  'trip.finish',
  'trip.cancel',
];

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
  companyAccess: CompanyAccessRepository;
  terms: Pick<TermsRepository, 'currentConsent' | 'acceptedBy'>;
}): PermissionService {
  const { users, companyAccess, terms } = deps;

  /**
   * Lo que hace como familia (ningún otro rol suyo lo deja) pide aceptar la versión vigente del
   * consentimiento, si hay una publicada (F-02, RN-72, D-55). 403 CONSENT_REQUIRED: la app muestra
   * la pantalla de aceptar.
   */
  async function requireConsent(userId: bigint, roles: ReadonlySet<Role>, action: Action) {
    if (can(new Set([...roles].filter((role) => !FAMILY_ROLES.includes(role))), action)) return;
    const consent = await terms.currentConsent();
    if (consent === null || (await terms.acceptedBy(userId, [consent])).length > 0) return;
    throw new AppError(403, 'CONSENT_REQUIRED', permissionMessages.consentRequired);
  }

  /** Roles en una empresa, o el error que explica por qué no puede trabajar en ella. */
  async function companyRoles(
    user: Pick<UserRecord, 'id' | 'isSystemAdmin'>,
    companyId: bigint,
  ): Promise<{ roles: Set<Role>; asSystemAdmin: boolean; finishingTrip?: boolean } | AppError> {
    const access = await companyAccess.accessIn(user.id, companyId);
    if (!access) return noCompanyAccessError(false);
    // Una empresa suspendida o de baja no deja entrar a sus usuarios (RN-05).
    const open = OPEN_COMPANY_STATUSES.includes(access.companyStatus);
    // Suspendida con un viaje suyo en curso: lo termina como conductor (P-02). Solo viene en una suspendida.
    const finishingTrip = access.drivingTrip;
    const roles = new Set<Role>(open ? access.roles : finishingTrip ? ['DRIVER'] : []);
    if (user.isSystemAdmin) {
      // Entra a cualquier empresa y la usa como su administrador (RN-06, P-12).
      const asSystemAdmin = !roles.has('ADMIN');
      roles.add('SYSTEM_ADMIN').add('ADMIN');
      return { roles, asSystemAdmin };
    }
    if (roles.size > 0) return { roles, asSystemAdmin: false, finishingTrip };
    // Tiene roles ahí, pero la empresa está cerrada.
    return noCompanyAccessError(access.roles.length > 0);
  }

  return {
    async authorize(auth, action) {
      // La sesión es de un usuario de la base; si borró la cuenta, queda como DELETED (A-10).
      const user = (await users.findById(auth.userId))!;
      if (user.status !== 'ACTIVE') throw invalidSession();
      const base = { userId: user.id, sessionId: auth.sessionId };

      if (PERMISSIONS[action].scope === 'platform') {
        const roles = new Set<Role>();
        if (user.isSystemAdmin) roles.add('SYSTEM_ADMIN');
        if (!can(roles, action)) throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
        return { ...base, companyId: null, roles, asSystemAdmin: false };
      }

      if (auth.activeCompanyId === null) {
        throw new AppError(409, 'COMPANY_REQUIRED', permissionMessages.companyRequired);
      }
      const found = await companyRoles(user, auth.activeCompanyId);
      if (found instanceof AppError) throw found;
      const { finishingTrip, ...access } = found;
      if (finishingTrip && !FINISHING_TRIP_ACTIONS.includes(action)) throw noCompanyAccessError(true);
      if (!can(access.roles, action)) throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
      await requireConsent(user.id, access.roles, action);
      return { ...base, companyId: auth.activeCompanyId, ...access };
    },

    async resolveActiveCompany(user) {
      if (user.activeCompanyId !== null && !((await companyRoles(user, user.activeCompanyId)) instanceof AppError)) {
        return user.activeCompanyId;
      }
      const ids = await companyAccess.accessibleCompanyIds(user.id);
      const chosen = ids.length === 1 ? ids[0]! : null;
      if (chosen !== user.activeCompanyId) await users.setActiveCompany(user.id, chosen);
      return chosen;
    },
  };
}

/**
 * No puede trabajar en una empresa: no tiene vínculo con ella, o lo tiene pero la empresa está
 * suspendida o de baja (RN-05). Siempre 404, nunca 403 (RN-08). Si tiene vínculo con una empresa
 * cerrada, el código COMPANY_UNAVAILABLE le permite a la app decir que no está disponible (16/12).
 */
export function noCompanyAccessError(hasLink: boolean): AppError {
  return hasLink
    ? new AppError(404, 'COMPANY_UNAVAILABLE', permissionMessages.companyUnavailable)
    : new AppError(404, 'NOT_FOUND', permissionMessages.noCompanyAccess);
}

/** Para los services de una empresa: el Access trae siempre la empresa activa. */
export function companyScopeOf(access: Access): { companyId: bigint } {
  if (access.companyId === null) throw new Error('company action without an active company');
  return { companyId: access.companyId };
}
