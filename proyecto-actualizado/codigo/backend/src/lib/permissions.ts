/**
 * Matriz de permisos (A-11): qué rol puede hacer cada acción. Es el único lugar donde se decide;
 * las rutas declaran la acción con `authorize(...)` y los services consultan `can(...)`.
 * No hay rutas por rol (doc 8, regla 2).
 *
 * - `company`: se hace dentro de la empresa activa del token. Valen los roles que la persona tiene
 *   en ESA empresa (A-02). El administrador del sistema que entró a una empresa (P-12) cuenta
 *   como su administrador.
 * - `platform`: no depende de una empresa. Hoy solo el administrador del sistema.
 *
 * Una acción nueva se suma acá, con su test en tests/permissions.test.ts (RNF-18).
 */

/** Roles de la matriz: el del sistema y los de cada empresa (A-03, doc 8 «Roles»). */
export type Role = 'SYSTEM_ADMIN' | 'ADMIN' | 'DRIVER' | 'GUARDIAN' | 'AUTHORIZED';

export const ROLES: readonly Role[] = ['SYSTEM_ADMIN', 'ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'];

interface Permission {
  scope: 'company' | 'platform';
  roles: readonly Role[];
}

const company = (...roles: Role[]): Permission => ({ scope: 'company', roles });
const platform = (...roles: Role[]): Permission => ({ scope: 'platform', roles });

export const PERMISSIONS = {
  // 4. Empresas (E-01)
  'company.read': company('ADMIN', 'DRIVER'),
  'company.update': company('ADMIN'),
  // 5. Miembros (E-02)
  'member.list': company('ADMIN'),
  'member.read': company('ADMIN'),
  'member.update': company('ADMIN'),
  'member.deactivate': company('ADMIN'),
  'member.driveMyself': company('ADMIN'),
  // 19. Administración del sistema (P-12)
  'admin.company.enter': platform('SYSTEM_ADMIN'),
} as const satisfies Record<string, Permission>;

export type Action = keyof typeof PERMISSIONS;

export const ACTIONS = Object.keys(PERMISSIONS) as Action[];

/** Si alguno de los roles alcanza para la acción (A-02: se suman los roles de la empresa activa). */
export function can(roles: Iterable<Role>, action: Action): boolean {
  const allowed: readonly Role[] = PERMISSIONS[action].roles;
  for (const role of roles) if (allowed.includes(role)) return true;
  return false;
}
