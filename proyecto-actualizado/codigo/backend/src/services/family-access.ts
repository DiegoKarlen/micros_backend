import { AppError, notFound } from '../lib/errors';
import type { FamilyMemberRepository, FamilyMemberType } from '../repositories/family-member.repository';
import type { FamilyRecord, FamilyRepository } from '../repositories/family.repository';
import type { PassengerRecord, PassengerRepository } from '../repositories/passenger.repository';
import { companyScopeOf, type Access } from './permission.service';

export const PASSENGER_INACTIVE_MESSAGE = 'Ese pasajero está dado de baja. Reactivalo para poder cambiarlo.';

export const passengerInactive = () => new AppError(409, 'PASSENGER_INACTIVE', PASSENGER_INACTIVE_MESSAGE);

/** Si quien pide es administrador (o el del sistema que entró, P-12), ve a toda la empresa. */
export const isAdmin = (access: Access) => access.roles.has('ADMIN');

/**
 * A qué pasajeros y familias llega cada persona (RN-25, RN-26). El administrador, a todos los de su
 * empresa; la familia, solo a los suyos que no estén dados de baja. Lo que no es suyo no existe: 404.
 */
export interface FamilyAccess {
  /** El pasajero y qué es de él quien pide. */
  passenger(access: Access, id: bigint): Promise<{ passenger: PassengerRecord; as: 'ADMIN' | FamilyMemberType }>;
  /** Lo mismo, pero no para un autorizado: no ve ni cambia domicilios, plan ni documento (F-14, RN-25). */
  guarded(access: Access, id: bigint): Promise<PassengerRecord>;
  /** La familia con los pasajeros que puede ver: el responsable, solo los suyos (RN-26). */
  family(access: Access, id: bigint): Promise<{ family: FamilyRecord; passengers: PassengerRecord[] }>;
}

export function createFamilyAccess(deps: {
  passengers: PassengerRepository;
  familyMembers: FamilyMemberRepository;
  families: FamilyRepository;
}): FamilyAccess {
  const { passengers, familyMembers, families } = deps;

  async function passenger(access: Access, id: bigint) {
    const scope = companyScopeOf(access);
    const found = await passengers.findById(scope, id);
    if (!found) throw notFound();
    if (isAdmin(access)) return { passenger: found, as: 'ADMIN' as const };
    const link = (await familyMembers.activeLinks(scope, access.userId)).find((mine) => mine.passengerId === id);
    if (!link) throw notFound();
    return { passenger: found, as: link.type };
  }

  return {
    passenger,

    async guarded(access, id) {
      const found = await passenger(access, id);
      if (found.as === 'AUTHORIZED') throw notFound();
      return found.passenger;
    },

    async family(access, id) {
      const scope = companyScopeOf(access);
      const family = await families.findById(scope, id);
      if (!family) throw notFound();
      const siblings = await passengers.listByFamily(scope, id);
      if (isAdmin(access)) return { family, passengers: siblings };
      const links = await familyMembers.activeLinks(scope, access.userId);
      const guarded = new Set(links.filter((link) => link.type === 'GUARDIAN').map((link) => link.passengerId));
      const mine = siblings.filter((sibling) => guarded.has(sibling.id));
      if (mine.length === 0) throw notFound();
      return { family, passengers: mine };
    },
  };
}
