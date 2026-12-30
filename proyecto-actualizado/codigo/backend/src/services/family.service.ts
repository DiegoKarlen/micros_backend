import type { Family } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError } from '../lib/errors';
import type { AddressRepository } from '../repositories/address.repository';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { PassengerRepository } from '../repositories/passenger.repository';
import type { Transactions } from '../repositories/transaction';
import { toAddressDto } from './address.service';
import type { ChangeLogService } from './change-log.service';
import type { MembershipService } from './membership.service';
import type { FamilyAccess } from './family-access';
import { loggedPassenger, toFamilyMemberDto, toPassengerDto } from './passenger.service';
import { companyScopeOf, type Access } from './permission.service';

export const familyMessages = {
  missingDocument: (names: string) => `Falta el documento de ${names}.`,
  missingAddress: 'Falta al menos un domicilio aceptado.',
} as const;

/** FamilyService (doc 8, módulo 10): la familia y el final del asistente (F-16). */
export interface FamilyService {
  /** La empresa ve a todos los hermanos; un responsable, solo a los suyos (RN-26). */
  get(access: Access, id: bigint): Promise<Family>;
  /** Confirma los datos: los que esperaban a la familia quedan Listos para asignar (F-16, E-12, RN-20). */
  confirmDetails(access: Access, id: bigint): Promise<Family>;
}

export function createFamilyService(deps: {
  familyAccess: FamilyAccess;
  passengers: PassengerRepository;
  familyMembers: FamilyMemberRepository;
  addresses: AddressRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  membershipTiers: Pick<MembershipService, 'recount' | 'announceUpgrade'>;
  clock: Clock;
}): FamilyService {
  const { familyAccess, passengers, familyMembers, addresses, transactions, changeLog, membershipTiers, clock } = deps;

  async function get(access: Access, id: bigint): Promise<Family> {
    const scope = companyScopeOf(access);
    const { family, passengers: visible } = await familyAccess.family(access, id);
    const visibleIds = visible.map((passenger) => passenger.id);
    const members = await familyMembers.listActive(scope, visibleIds);
    return {
      id: family.id.toString(),
      name: family.name,
      passengers: visible.map((passenger) => ({
        ...toPassengerDto(passenger, true),
        familyMembers: members.filter((member) => member.passengerId === passenger.id).map(toFamilyMemberDto),
      })),
      addresses: (await addresses.listByFamily(scope, id)).map(toAddressDto),
    };
  }

  return {
    get,

    async confirmDetails(access, id) {
      const scope = companyScopeOf(access);
      const { passengers: visible } = await familyAccess.family(access, id);
      const upgrade = await transactions.run(async (tx) => {
        const waiting = visible.filter((passenger) => passenger.status === 'WAITING_FOR_FAMILY');
        const undocumented = waiting.filter((passenger) => passenger.documentNumber === null);
        const familyAddresses = await addresses.listByFamily(scope, id, tx);
        // Lo que falta para pasar a Listo para asignar (RN-20, RN-22).
        const fields: Record<string, string> = {};
        if (undocumented.length > 0) {
          const names = undocumented.map((passenger) => passenger.firstName).join(', ');
          fields.documentNumber = familyMessages.missingDocument(names);
        }
        if (!familyAddresses.some((one) => one.status === 'ACCEPTED')) {
          fields.addresses = familyMessages.missingAddress;
        }
        if (Object.keys(fields).length > 0) {
          throw new AppError(409, 'DETAILS_INCOMPLETE', Object.values(fields).join(' '), fields);
        }
        for (const before of waiting) {
          const changes = { status: 'READY' as const, activatedAt: clock() };
          await passengers.update(scope, before.id, changes, tx);
          await changeLog.record(
            {
              companyId: scope.companyId,
              userId: access.userId,
              entity: 'passenger',
              entityId: before.id,
              passengerId: before.id,
              action: 'UPDATE',
              before: loggedPassenger(before),
              after: loggedPassenger({ ...before, ...changes }),
            },
            tx,
          );
        }
        // Cada pasajero que pasa a listo cuenta para la franja (RN-10).
        return waiting.length > 0 ? membershipTiers.recount(scope, tx) : null;
      });
      await membershipTiers.announceUpgrade(scope, upgrade);
      return get(access, id);
    },
  };
}
