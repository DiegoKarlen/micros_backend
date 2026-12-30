import type {
  CreatePassengerRequest,
  CreatePassengerResponse,
  FamilyMember,
  FamilyMemberList,
  ListPassengersQuery,
  Passenger,
  PassengerDetail,
  PassengerList,
  SetDocumentRequest,
  UpdatePassengerRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, messages, notFound } from '../lib/errors';
import type { AddressRepository } from '../repositories/address.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { DestinationRepository } from '../repositories/destination.repository';
import type { FamilyMemberRecord, FamilyMemberRepository } from '../repositories/family-member.repository';
import type { FamilyRepository } from '../repositories/family.repository';
import type { InvitationRepository } from '../repositories/invitation.repository';
import type { PassengerChanges, PassengerRecord, PassengerRepository } from '../repositories/passenger.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import { toAddressDto } from './address.service';
import type { ChangeLogService } from './change-log.service';
import type { MembershipService, TierUpgrade } from './membership.service';
import { isAdmin, passengerInactive, type FamilyAccess } from './family-access';
import { toInvitationDto, type InvitationService } from './invitation.service';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteStops } from './route-stops';

export const passengerMessages = {
  documentTaken:
    'Ese documento ya lo tiene otro pasajero de la empresa. Revisá el número; si está bien, hablá con la empresa.',
  destination: 'Elegí un destino activo de la empresa.',
  family: 'Elegí una familia de la empresa.',
  rides: 'Elegí si viaja a la ida, a la vuelta o las dos.',
  onlyCompanyRemovesGuardian: 'Solo la empresa puede quitar a un responsable.',
} as const;

/** Cuántas invitaciones muestra la ficha (E-15). */
const DETAIL_INVITATIONS = 50;

/** PassengerService (doc 8, módulo 9): los pasajeros y su familia (E-04, E-12, E-15, E-16, E-19, F-14). */
export interface PassengerService {
  /** La empresa ve a todos; la familia, solo a los suyos (E-12, F-03, RN-26). */
  list(access: Access, query: ListPassengersQuery): Promise<PassengerList>;
  /** La ficha (E-15). Un autorizado recibe solo los datos del pasajero (RN-25). */
  get(access: Access, id: bigint): Promise<PassengerDetail>;
  /** Alta, con una familia nueva y su invitación, o como hermano (E-04, E-06). */
  create(access: Access, input: CreatePassengerRequest): Promise<CreatePassengerResponse>;
  update(access: Access, id: bigint, input: UpdatePassengerRequest): Promise<Passenger>;
  /** Carga o cambia el documento, único en la empresa (RN-20). */
  setDocument(access: Access, id: bigint, input: SetDocumentRequest): Promise<Passenger>;
  /** Baja lógica: sale de sus recorridos (E-16). Si ya estaba, no hace nada. */
  deactivate(access: Access, id: bigint): Promise<void>;
  /** Vuelve el mismo pasajero, con su documento, familia e historial (E-19). Si estaba activo, no hace nada. */
  activate(access: Access, id: bigint): Promise<Passenger>;
  listFamilyMembers(access: Access, id: bigint): Promise<FamilyMemberList>;
  /** El responsable quita a un autorizado; la empresa, a cualquiera (F-14). */
  removeFamilyMember(access: Access, id: bigint, userId: bigint): Promise<void>;
}

export function toPassengerDto(passenger: PassengerRecord, withDocument: boolean): Passenger {
  return {
    id: passenger.id.toString(),
    familyId: passenger.familyId.toString(),
    firstName: passenger.firstName,
    lastName: passenger.lastName,
    status: passenger.status,
    destination: { id: passenger.destination.id.toString(), name: passenger.destination.name },
    ridesOutbound: passenger.ridesOutbound,
    ridesReturn: passenger.ridesReturn,
    ...(withDocument && { documentNumber: passenger.documentNumber }),
    deactivatedAt: passenger.deactivatedAt?.toISOString() ?? null,
    createdAt: passenger.createdAt.toISOString(),
  };
}

export const toFamilyMemberDto = (member: FamilyMemberRecord): FamilyMember => ({
  userId: member.userId.toString(),
  type: member.type,
  firstName: member.firstName,
  lastName: member.lastName,
  phone: member.phone,
});

/** Lo que se guarda en el registro de cambios. */
export const loggedPassenger = (passenger: PassengerRecord) => ({
  firstName: passenger.firstName,
  lastName: passenger.lastName,
  documentNumber: passenger.documentNumber,
  status: passenger.status,
  destinationId: passenger.destination.id.toString(),
  ridesOutbound: passenger.ridesOutbound,
  ridesReturn: passenger.ridesReturn,
});

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', messages.validation, { [field]: message });

export function createPassengerService(deps: {
  passengers: PassengerRepository;
  familyMembers: FamilyMemberRepository;
  families: FamilyRepository;
  addresses: AddressRepository;
  destinations: DestinationRepository;
  invitations: InvitationRepository;
  routes: RouteRepository;
  routeStops: RouteStops;
  invitationService: InvitationService;
  familyAccess: FamilyAccess;
  membershipTiers: Pick<MembershipService, 'recount' | 'announceUpgrade'>;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): PassengerService {
  const {
    passengers,
    familyMembers,
    families,
    addresses,
    destinations,
    invitations,
    familyAccess,
    routes,
    routeStops,
  } = deps;
  const { invitationService, membershipTiers, transactions, changeLog, clock } = deps;

  /** El destino tiene que ser uno activo de la empresa (R-14, RN-08). */
  async function destinationOf(scope: CompanyScope, id: string, tx: Tx) {
    const destination = await destinations.findById(scope, BigInt(id), tx);
    if (!destination?.active) throw invalid('destinationId', passengerMessages.destination);
    return destination.id;
  }

  /**
   * Aplica un cambio, acomoda las paradas de sus recorridos (R-02) y lo deja en el registro, en la
   * misma transacción (RN-71).
   */
  async function change(
    access: Access,
    id: bigint,
    build: (before: PassengerRecord, tx: Tx) => Promise<PassengerChanges>,
  ): Promise<PassengerRecord> {
    const scope = companyScopeOf(access);
    await familyAccess.guarded(access, id);
    let upgrade: TierUpgrade | null = null;
    const changed = await routeStops.keepingTimes(scope, async (tx) => {
      // Recién se comprobó que existe, y un pasajero nunca se borra.
      const before = (await passengers.findById(scope, id, tx))!;
      const changes = await build(before, tx);
      if (Object.keys(changes).length === 0) return { result: before };
      const after = await passengers.update(scope, id, changes, tx);
      if (after === 'DOCUMENT_TAKEN') {
        throw new AppError(409, 'DOCUMENT_TAKEN', passengerMessages.documentTaken, {
          documentNumber: passengerMessages.documentTaken,
        });
      }
      // La baja lo saca de todos sus recorridos (E-16).
      const left = changes.status === 'INACTIVE' ? await routes.unassign(scope, id, undefined, clock(), tx) : [];
      const moved = await routeStops.arrange(scope, [...left, ...(await routes.idsOfPassengers(scope, [id], tx))], tx);
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'passenger',
          entityId: id,
          passengerId: id,
          action: changes.status === 'INACTIVE' ? 'DEACTIVATE' : 'UPDATE',
          before: loggedPassenger(before),
          after: loggedPassenger(after),
        },
        tx,
      );
      // Volver a estar listo lo cuenta otra vez para la franja (RN-10).
      if (changes.activatedAt) upgrade = await membershipTiers.recount(scope, tx);
      return { result: after, moved };
    });
    await membershipTiers.announceUpgrade(scope, upgrade);
    return changed;
  }

  /**
   * Suma un hermano a los responsables de su familia (E-06). Devuelve a quién hay que invitar: a
   * nadie si ya hay responsables; si no, el contacto de la última invitación sin aceptar.
   */
  async function joinFamily(access: Access, familyId: bigint, passengerId: bigint, tx: Tx) {
    const scope = companyScopeOf(access);
    const siblings = await passengers.listByFamily(scope, familyId, tx);
    const siblingIds = siblings.map((sibling) => sibling.id);
    const members = await familyMembers.listActive(scope, siblingIds, tx);
    const guardians = new Set(members.filter((member) => member.type === 'GUARDIAN').map((member) => member.userId));
    for (const userId of guardians) {
      const link = { userId, passengerId, type: 'GUARDIAN' as const, invitedBy: access.userId };
      const id = await familyMembers.activate(scope, link, clock(), tx);
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'family_member',
          entityId: id,
          passengerId,
          action: 'CREATE',
          after: { type: 'GUARDIAN', userId: userId.toString(), active: true },
        },
        tx,
      );
    }
    if (guardians.size > 0) return null;
    const open = await invitations.findOpenForFamily(scope, familyId, tx);
    return open && { name: open.name, mobilePhone: open.mobilePhone, ...(open.email && { email: open.email }) };
  }

  /** La familia nueva, o la del hermano si es de la empresa (RN-08). */
  async function familyOf(scope: CompanyScope, input: CreatePassengerRequest, tx: Tx): Promise<bigint> {
    if (input.familyId === undefined) {
      return (await families.create(scope, `Familia ${input.lastName}`, clock(), tx)).id;
    }
    const family = await families.findById(scope, BigInt(input.familyId), tx);
    if (!family) throw invalid('familyId', passengerMessages.family);
    return family.id;
  }

  /** Sus recorridos, con su lugar («lo levantan 2º») y sus fechas (E-15, R-08). */
  async function routesOf(scope: CompanyScope, id: bigint) {
    const found = await Promise.all(
      (await routes.idsOfPassengers(scope, [id])).map((one) => routes.findById(scope, one)),
    );
    return found.map((route) => {
      const { assignments, stops, name, direction } = route!;
      const { startDate, endDate } = assignments.find((one) => one.passenger.id === id)!;
      return {
        id: route!.id.toString(),
        name,
        direction,
        startDate,
        endDate,
        stops: stops.flatMap((stop, index) =>
          stop.passengers.some((one) => one.id === id)
            ? [{ id: stop.id.toString(), name: stop.name, position: index + 1 }]
            : [],
        ),
      };
    });
  }

  return {
    async list(access, { status, destinationId, routeId, page, pageSize }) {
      const scope = companyScopeOf(access);
      const admin = isAdmin(access);
      const links = await familyMembers.activeLinks(scope, access.userId);
      const { data, total } = await passengers.list(scope, {
        status,
        destinationId: destinationId === undefined ? undefined : BigInt(destinationId),
        routeId: routeId === undefined ? undefined : BigInt(routeId),
        ids: admin ? undefined : links.map((link) => link.passengerId),
        page,
        pageSize,
      });
      const guarded = new Set(links.filter((link) => link.type === 'GUARDIAN').map((link) => link.passengerId));
      return {
        data: data.map((passenger) => toPassengerDto(passenger, admin || guarded.has(passenger.id))),
        total,
      };
    },

    async get(access, id) {
      const scope = companyScopeOf(access);
      const { passenger, as } = await familyAccess.passenger(access, id);
      if (as === 'AUTHORIZED') return toPassengerDto(passenger, false);
      const detail = {
        ...toPassengerDto(passenger, true),
        addresses: (await addresses.listByFamily(scope, passenger.familyId)).map(toAddressDto),
        familyMembers: (await familyMembers.listActive(scope, [id])).map(toFamilyMemberDto),
      };
      if (as === 'GUARDIAN') return detail;
      const now = clock();
      const sent = await invitations.list(scope, { passengerId: id, page: 1, pageSize: DETAIL_INVITATIONS }, now);
      return {
        ...detail,
        invitations: sent.data.map((invitation) => toInvitationDto(invitation, now)),
        routes: await routesOf(scope, id),
      };
    },

    async create(access, input) {
      const scope = companyScopeOf(access);
      const { passenger, deliver } = await transactions.run(async (tx) => {
        const destinationId = await destinationOf(scope, input.destinationId, tx);
        const familyId = await familyOf(scope, input, tx);
        const { firstName, lastName, ridesOutbound, ridesReturn } = input;
        const data = { familyId, firstName, lastName, destinationId, ridesOutbound, ridesReturn };
        const created = await passengers.create(scope, data, clock(), tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'passenger',
            entityId: created.id,
            passengerId: created.id,
            action: 'CREATE',
            after: { ...loggedPassenger(created), familyId: familyId.toString() },
          },
          tx,
        );
        const contact = input.guardian ?? (await joinFamily(access, familyId, created.id, tx));
        const invitation = contact && { role: 'GUARDIAN' as const, passengerId: created.id.toString(), ...contact };
        return { passenger: created, deliver: invitation && (await invitationService.issue(access, invitation, tx)) };
      });
      return {
        passenger: toPassengerDto(passenger, true),
        invitation: deliver && (await deliver()),
      };
    },

    async update(access, id, { destinationId, ...rest }) {
      const passenger = await change(access, id, async (before, tx) => {
        if (before.status === 'INACTIVE') throw passengerInactive();
        const rides = { ...before, ...rest };
        if (!rides.ridesOutbound && !rides.ridesReturn) throw invalid('ridesOutbound', passengerMessages.rides);
        // Puede seguir con el destino que tenía, aunque se haya desactivado (18/12).
        if (destinationId === undefined || BigInt(destinationId) === before.destination.id) return rest;
        return { ...rest, destinationId: await destinationOf(companyScopeOf(access), destinationId, tx) };
      });
      return toPassengerDto(passenger, true);
    },

    async setDocument(access, id, { documentNumber }) {
      const passenger = await change(access, id, async (before) => {
        if (before.status === 'INACTIVE') throw passengerInactive();
        return before.documentNumber === documentNumber ? {} : { documentNumber };
      });
      return toPassengerDto(passenger, true);
    },

    async deactivate(access, id) {
      await change(access, id, async (before) =>
        before.status === 'INACTIVE' ? {} : { status: 'INACTIVE', deactivatedAt: clock() },
      );
    },

    async activate(access, id) {
      const scope = companyScopeOf(access);
      const passenger = await change(access, id, async (before, tx) => {
        if (before.status !== 'INACTIVE') return {};
        const familyAddresses = await addresses.listByFamily(scope, before.familyId, tx);
        // Solo se activa con documento (activated_at lo prueba) y ninguno se lo puede sacar.
        const ready = before.activatedAt !== null && familyAddresses.some((one) => one.status === 'ACCEPTED');
        return {
          status: ready ? 'READY' : 'WAITING_FOR_FAMILY',
          deactivatedAt: null,
          // Cuenta otra vez para la membresía desde que vuelve a estar listo (RN-10).
          activatedAt: ready ? clock() : null,
        };
      });
      return toPassengerDto(passenger, true);
    },

    async listFamilyMembers(access, id) {
      await familyAccess.guarded(access, id);
      const data = (await familyMembers.listActive(companyScopeOf(access), [id])).map(toFamilyMemberDto);
      return { data, total: data.length };
    },

    async removeFamilyMember(access, id, userId) {
      const scope = companyScopeOf(access);
      await familyAccess.guarded(access, id);
      await transactions.run(async (tx) => {
        const member = (await familyMembers.listActive(scope, [id], tx)).find((one) => one.userId === userId);
        if (!member) throw notFound();
        if (member.type === 'GUARDIAN' && !isAdmin(access)) {
          throw new AppError(403, 'FORBIDDEN', passengerMessages.onlyCompanyRemovesGuardian);
        }
        await familyMembers.deactivate(scope, member.id, clock(), tx);
        const logged = { type: member.type, userId: userId.toString() };
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'family_member',
            entityId: member.id,
            passengerId: id,
            action: 'DEACTIVATE',
            before: { ...logged, active: true },
            after: { ...logged, active: false },
          },
          tx,
        );
      });
    },
  };
}
