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
  'fee.settings.read': company('ADMIN'),
  'fee.settings.update': company('ADMIN'),
  'fee.family.list': company('ADMIN', 'DRIVER'),
  'fee.family.export': company('ADMIN'),
  'fee.family.read': company('ADMIN', 'DRIVER', 'GUARDIAN'),
  'fee.family.update': company('ADMIN'),
  'fee.payment.create': company('ADMIN', 'DRIVER'),
  'fee.payment.undo': company('ADMIN', 'DRIVER'),
  // 5. Miembros (E-02)
  'member.list': company('ADMIN'),
  'member.read': company('ADMIN'),
  'member.update': company('ADMIN'),
  'member.deactivate': company('ADMIN'),
  'member.driveMyself': company('ADMIN'),
  // 6. Invitaciones (A-01, E-08, F-15, RN-03). A quién puede invitar cada rol: INVITABLE_ROLES.
  'invitation.create': company('ADMIN', 'GUARDIAN'),
  'invitation.list': company('ADMIN'),
  'invitation.resend': company('ADMIN', 'GUARDIAN'),
  'invitation.cancel': company('ADMIN'),
  // 7. Vehículos (E-03, RN-33)
  'vehicle.list': company('ADMIN'),
  'vehicle.read': company('ADMIN'),
  'vehicle.create': company('ADMIN'),
  'vehicle.update': company('ADMIN'),
  'vehicle.deactivate': company('ADMIN'),
  'vehicle.activate': company('ADMIN'),
  // 8. Destinos (R-14, D-17, RN-33)
  'destination.list': company('ADMIN'),
  'destination.create': company('ADMIN'),
  'destination.update': company('ADMIN'),
  'destination.deactivate': company('ADMIN'),
  'destination.activate': company('ADMIN'),
  // 9. Pasajeros (E-04, E-12, E-15, E-16, E-19, F-03, F-14, R-09). De quién es cada uno: family-access.ts.
  'passenger.list': company('ADMIN', 'GUARDIAN', 'AUTHORIZED'),
  'passenger.read': company('ADMIN', 'GUARDIAN', 'AUTHORIZED'),
  'passenger.create': company('ADMIN'),
  'passenger.update': company('ADMIN'),
  'passenger.setDocument': company('ADMIN', 'GUARDIAN'),
  'passenger.deactivate': company('ADMIN'),
  'passenger.activate': company('ADMIN'),
  'passenger.listFamilyMembers': company('ADMIN', 'GUARDIAN'),
  'passenger.removeFamilyMember': company('ADMIN', 'GUARDIAN'),
  'passenger.readWeeklyPlan': company('ADMIN', 'GUARDIAN'),
  'passenger.setWeeklyPlan': company('ADMIN', 'GUARDIAN'),
  // Domicilio para una fecha (F-19): lo cambia el responsable; lo ve también el conductor del chico.
  'addressByDate.list': company('ADMIN', 'GUARDIAN', 'DRIVER'),
  'addressByDate.create': company('GUARDIAN'),
  'addressByDate.cancel': company('GUARDIAN'),
  // Ausencias (F-11, R-11): las ve también el conductor del chico (absence.service).
  'absence.list': company('ADMIN', 'GUARDIAN', 'AUTHORIZED', 'DRIVER'),
  'absence.create': company('ADMIN', 'GUARDIAN'),
  'absence.update': company('ADMIN', 'GUARDIAN'),
  'absence.cancel': company('ADMIN', 'GUARDIAN'),
  // Asistencia (H-03): solo la empresa.
  'passenger.attendance': company('ADMIN'),
  // 10. Familias y domicilios (E-05, E-13, E-14, F-16, RN-23)
  'family.read': company('ADMIN', 'GUARDIAN'),
  'family.confirmDetails': company('ADMIN', 'GUARDIAN'),
  'address.list': company('ADMIN', 'GUARDIAN'),
  'address.create': company('ADMIN', 'GUARDIAN'),
  'address.update': company('ADMIN', 'GUARDIAN'),
  'address.deactivate': company('ADMIN', 'GUARDIAN'),
  'address.listPendingChanges': company('ADMIN'),
  'address.acceptChange': company('ADMIN'),
  'address.rejectChange': company('ADMIN'),
  // 11. Recorridos (R-01 a R-17). El conductor ve solo los suyos (route.service).
  'route.list': company('ADMIN', 'DRIVER'),
  'route.read': company('ADMIN', 'DRIVER'),
  'route.readDay': company('ADMIN', 'DRIVER'),
  'route.create': company('ADMIN'),
  'route.update': company('ADMIN'),
  'route.setDestinations': company('ADMIN'),
  'route.listPassengers': company('ADMIN'),
  'route.assignPassengers': company('ADMIN'),
  'route.updateAssignment': company('ADMIN'),
  'route.removePassenger': company('ADMIN'),
  'route.setStopOrder': company('ADMIN'),
  'route.createStop': company('ADMIN'),
  'route.updateStop': company('ADMIN'),
  'route.removeStop': company('ADMIN'),
  'route.confirm': company('ADMIN'),
  'route.activate': company('ADMIN'),
  'route.deactivate': company('ADMIN'),
  'route.delete': company('ADMIN'),
  // 12. Viajes (V-01 a V-19). El conductor ve solo los suyos (trip.service).
  'trip.today': company('DRIVER'),
  'trip.start': company('DRIVER'),
  'trip.read': company('ADMIN', 'DRIVER'),
  'trip.list': company('ADMIN', 'DRIVER'),
  'trip.export': company('ADMIN'),
  'trip.fleet': company('ADMIN'),
  'trip.mark': company('DRIVER'),
  'trip.arrive': company('DRIVER'),
  'trip.depart': company('DRIVER'),
  'trip.pending': company('DRIVER'),
  'trip.finish': company('ADMIN', 'DRIVER'),
  'trip.cancel': company('ADMIN', 'DRIVER'),
  'trip.locate': company('DRIVER'),
  'trip.path': company('ADMIN'),
  // 13. Seguimiento (F-04 a F-10): la familia, solo de sus hijos (tracking.service).
  'tracking.read': company('GUARDIAN', 'AUTHORIZED'),
  // 14. Avisos (F-12): cada uno ve los suyos en la empresa activa.
  'notification.list': company('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'),
  'notification.markRead': company('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'),
  // 15. Mensajes rápidos (N-12, V-19).
  'membership.months': company('ADMIN'),
  'membership.plan': company('ADMIN'),
  'quickMessage.list': company('ADMIN', 'DRIVER'),
  'quickMessage.create': company('ADMIN'),
  'quickMessage.update': company('ADMIN'),
  'quickMessage.deactivate': company('ADMIN'),
  // 15. Mensajes (N-10 a N-20). A quién puede mandar cada uno lo decide MessageService (RN-55).
  'message.list': company('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'),
  'message.send': company('ADMIN', 'DRIVER', 'GUARDIAN'),
  'message.read': company('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'),
  'message.reply': company('ADMIN', 'GUARDIAN'),
  'message.markRead': company('ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'),
  // 20. Lugares del mapa, para destinos y domicilios (R-14, F-16, D-17)
  'place.search': company('ADMIN', 'GUARDIAN'),
  // 18. Registro de cambios (E-09)
  'changeLog.list': company('ADMIN'),
  // 19. Administración del sistema (P-12)
  'admin.company.list': platform('SYSTEM_ADMIN'),
  'admin.trip.fleet': platform('SYSTEM_ADMIN'),
  'admin.company.read': platform('SYSTEM_ADMIN'),
  'admin.company.setStatus': platform('SYSTEM_ADMIN'),
  'admin.company.enter': platform('SYSTEM_ADMIN'),
  'admin.priceTier.list': platform('SYSTEM_ADMIN'),
  'admin.priceTier.create': platform('SYSTEM_ADMIN'),
  'admin.priceTier.close': platform('SYSTEM_ADMIN'),
  'admin.membership.list': platform('SYSTEM_ADMIN'),
  'admin.membership.pay': platform('SYSTEM_ADMIN'),
  'admin.parameter.list': platform('SYSTEM_ADMIN'),
  'admin.push.list': platform('SYSTEM_ADMIN'),
  'admin.parameter.update': platform('SYSTEM_ADMIN'),
  'admin.terms.list': platform('SYSTEM_ADMIN'),
  'admin.terms.publish': platform('SYSTEM_ADMIN'),
  'admin.terms.acceptances': platform('SYSTEM_ADMIN'),
} as const satisfies Record<string, Permission>;

export type Action = keyof typeof PERMISSIONS;

export const ACTIONS = Object.keys(PERMISSIONS) as Action[];

/** Si alguno de los roles alcanza para la acción (A-02: se suman los roles de la empresa activa). */
export function can(roles: Iterable<Role>, action: Action): boolean {
  const allowed: readonly Role[] = PERMISSIONS[action].roles;
  for (const role of roles) if (allowed.includes(role)) return true;
  return false;
}

/** Roles a los que se puede invitar. */
export type InvitableRole = 'ADMIN' | 'DRIVER' | 'GUARDIAN' | 'AUTHORIZED';

/**
 * Quién invita a quién (RN-03, A-01): el administrador de la empresa invita a cualquier rol,
 * incluidos otros administradores; el responsable, solo a otro responsable o a un autorizado de su
 * hijo; el conductor y el autorizado no invitan (F-14).
 */
export const INVITABLE_ROLES: Partial<Record<Role, readonly InvitableRole[]>> = {
  ADMIN: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'],
  GUARDIAN: ['GUARDIAN', 'AUTHORIZED'],
};

/** Si alguno de los roles puede invitar a ese rol. */
export function canInvite(roles: Iterable<Role>, role: InvitableRole): boolean {
  for (const mine of roles) if (INVITABLE_ROLES[mine]?.includes(role)) return true;
  return false;
}
