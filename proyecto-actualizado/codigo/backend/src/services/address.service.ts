import type {
  Address,
  AddressChange,
  AddressChangeList,
  AddressList,
  CreateAddressRequest,
  ListAddressChangesQuery,
  UpdateAddressRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { dateInZone } from '../lib/dates';
import { AppError, notFound } from '../lib/errors';
import { round6 } from '../lib/places';
import type {
  AddressLocation,
  AddressRecord,
  AddressRepository,
  PendingChangeRecord,
} from '../repositories/address.repository';
import type { ChangeLogEntry } from '../repositories/change-log.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { CompanyRepository } from '../repositories/company.repository';
import type { FamilyRepository } from '../repositories/family.repository';
import type { PassengerRepository } from '../repositories/passenger.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { isAdmin, type FamilyAccess } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteStops } from './route-stops';

export const addressMessages = {
  inUse: 'Ese domicilio está en uso. Cambiá primero el plan semanal y los días que lo usan.',
  last: 'Es el único domicilio de la familia. Agregá otro antes de quitarlo.',
} as const;

/** AddressService (doc 8, módulo 10): los domicilios de la familia y su aprobación (E-05, E-14, RN-21, RN-23). */
export interface AddressService {
  list(access: Access, familyId: bigint): Promise<AddressList>;
  /** Si lo agrega la familia con un pasajero ya asignado, espera a la empresa (RN-23). */
  create(access: Access, familyId: bigint, input: CreateAddressRequest): Promise<Address>;
  /** El nombre corto cambia enseguida; la ubicación, igual que en el alta, puede esperar a la empresa. */
  update(access: Access, id: bigint, input: UpdateAddressRequest): Promise<Address>;
  /** Lo desactiva, si nada lo usa (E-05). */
  deactivate(access: Access, id: bigint): Promise<void>;
  /** Lo que espera a la empresa, del más viejo al más nuevo (E-14). */
  listPendingChanges(access: Access, query: ListAddressChangesQuery): Promise<AddressChangeList>;
  /** Acepta: el domicilio queda con la ubicación pedida (E-14). */
  accept(access: Access, changeId: bigint): Promise<Address>;
  /** Rechaza: queda como estaba; si era nuevo, no se usa (E-14). */
  reject(access: Access, changeId: bigint): Promise<void>;
}

export function toAddressDto(address: AddressRecord): Address {
  const { pendingChange } = address;
  return {
    ...address,
    id: address.id.toString(),
    familyId: address.familyId.toString(),
    // Si el domicilio entero es nuevo, ya lo dice su estado.
    pendingChange:
      pendingChange && address.status === 'ACCEPTED' ? { ...pendingChange, id: pendingChange.id.toString() } : null,
    createdAt: address.createdAt.toISOString(),
  };
}

const locationOf = ({ addressLine, lat, lng }: AddressLocation): AddressLocation => ({ addressLine, lat, lng });

/** La ubicación que manda el cliente, con los decimales que guarda la base. */
const rounded = ({ addressLine, lat, lng }: AddressLocation) => ({ addressLine, lat: round6(lat), lng: round6(lng) });

const sameLocation = (a: AddressLocation, b: AddressLocation) =>
  a.addressLine === b.addressLine && a.lat === b.lat && a.lng === b.lng;

const toChangeDto = ({ address, ...change }: PendingChangeRecord): AddressChange => ({
  id: change.id.toString(),
  addressId: address.id.toString(),
  family: { ...change.family, id: change.family.id.toString() },
  shortName: address.shortName,
  current: address.status === 'PENDING' ? null : locationOf(address),
  requested: change.requested,
  requestedBy: { ...change.requestedBy, id: change.requestedBy.id.toString() },
  createdAt: change.createdAt.toISOString(),
});

/** Lo que se guarda en el registro de cambios. `requested`: la ubicación que espera a la empresa. */
const logged = (address: AddressRecord) => ({
  shortName: address.shortName,
  ...locationOf(address),
  status: address.status,
  requested: address.pendingChange && locationOf(address.pendingChange),
});

export function createAddressService(deps: {
  addresses: AddressRepository;
  families: FamilyRepository;
  passengers: PassengerRepository;
  companies: CompanyRepository;
  familyAccess: FamilyAccess;
  transactions: Transactions;
  routes: RouteRepository;
  routeStops: RouteStops;
  changeLog: ChangeLogService;
  clock: Clock;
}): AddressService {
  const {
    addresses,
    families,
    passengers,
    companies,
    familyAccess,
    transactions,
    routes,
    routeStops,
    changeLog,
    clock,
  } = deps;

  /** Hoy, en la zona de la empresa (RNF-19). */
  async function today(scope: CompanyScope) {
    // authorize ya comprobó que la empresa activa existe.
    return dateInZone(clock(), (await companies.findCurrent(scope))!.timeZone);
  }

  async function find(scope: CompanyScope, id: bigint, tx?: Tx): Promise<AddressRecord> {
    const address = await addresses.findById(scope, id, tx);
    if (!address) throw notFound();
    return address;
  }

  /** Comprueba que quien pide llegue a la familia del domicilio (RN-08, RN-26). */
  async function assertReach(access: Access, id: bigint) {
    const { familyId } = await find(companyScopeOf(access), id);
    await familyAccess.family(access, familyId);
  }

  /** Lo que hace la familia con un pasajero ya asignado espera a la empresa; lo demás se aplica (RN-23, E-13). */
  async function needsApproval(access: Access, familyId: bigint, tx: Tx) {
    const scope = companyScopeOf(access);
    return !isAdmin(access) && (await families.isAssigned(scope, familyId, await today(scope), tx));
  }

  /** Una fila por cada hermano activo: el domicilio es de todos y cada uno tiene su historial (E-09, RN-71). */
  async function record(
    access: Access,
    { id, familyId }: AddressRecord,
    entry: Pick<ChangeLogEntry, 'action' | 'before' | 'after'>,
    tx: Tx,
  ) {
    const { companyId } = companyScopeOf(access);
    const siblings = await passengers.listByFamily({ companyId }, familyId, tx);
    const active = siblings.filter((sibling) => sibling.status !== 'INACTIVE').map((sibling) => sibling.id);
    for (const passengerId of active.length > 0 ? active : [null]) {
      const row = { companyId, userId: access.userId, entity: 'address', entityId: id, passengerId, ...entry };
      await changeLog.record(row, tx);
    }
  }

  /** Lleva las paradas de los hermanos a donde quedó el domicilio, desde el próximo viaje (E-14, R-02). */
  async function moveStops(scope: CompanyScope, familyId: bigint, tx: Tx) {
    const siblings = await passengers.listByFamily(scope, familyId, tx);
    const ids = siblings.map((sibling) => sibling.id);
    return routeStops.arrange(scope, await routes.idsOfPassengers(scope, ids, tx), tx);
  }

  const resolution = (access: Access) => ({ resolvedBy: access.userId, resolvedAt: clock() });

  /** Cierra el pedido que estaba esperando, si había uno. */
  async function closePending(access: Access, address: AddressRecord, status: 'ACCEPTED' | 'REJECTED', tx: Tx) {
    if (!address.pendingChange) return;
    const result = { status, ...resolution(access) };
    await addresses.resolveChange(companyScopeOf(access), address.pendingChange.id, result, tx);
  }

  async function changeLocation(access: Access, before: AddressRecord, location: AddressLocation, tx: Tx) {
    const scope = companyScopeOf(access);
    const isNew = before.status === 'PENDING';
    if (!(await needsApproval(access, before.familyId, tx))) {
      await closePending(access, before, isNew ? 'ACCEPTED' : 'REJECTED', tx);
      const accepted = isNew && { status: 'ACCEPTED' as const, ...resolution(access) };
      await addresses.update(scope, before.id, { ...location, ...accepted }, tx);
      return;
    }
    // El pedido nuevo reemplaza al anterior: la empresa nunca acepta algo distinto de lo que vio.
    await closePending(access, before, 'REJECTED', tx);
    if (isNew) await addresses.update(scope, before.id, location, tx);
    // Volver a la ubicación de hoy solo retira el pedido.
    else if (sameLocation(before, location)) return;
    await addresses.requestChange(scope, before.id, location, access.userId, clock(), tx);
  }

  /** Cierra el pedido, si todavía espera; si otro lo resolvió recién, ya no existe. */
  async function resolve(access: Access, changeId: bigint, status: 'ACCEPTED' | 'REJECTED', tx: Tx) {
    const scope = companyScopeOf(access);
    const change = await addresses.findPendingChange(scope, changeId, tx);
    const result = { status, ...resolution(access) };
    if (!change || !(await addresses.resolveChange(scope, changeId, result, tx))) throw notFound();
    return change;
  }

  return {
    async list(access, familyId) {
      await familyAccess.family(access, familyId);
      const data = (await addresses.listByFamily(companyScopeOf(access), familyId)).map(toAddressDto);
      return { data, total: data.length };
    },

    async create(access, familyId, { shortName, ...input }) {
      const scope = companyScopeOf(access);
      await familyAccess.family(access, familyId);
      const location = rounded(input);
      const address = await routeStops.keepingTimes(scope, async (tx) => {
        const status = (await needsApproval(access, familyId, tx)) ? 'PENDING' : 'ACCEPTED';
        const data = { shortName, ...location, status, createdBy: access.userId } as const;
        const { id } = await addresses.create(scope, familyId, data, clock(), tx);
        if (status === 'PENDING') await addresses.requestChange(scope, id, location, access.userId, clock(), tx);
        const created = await find(scope, id, tx);
        await record(access, created, { action: 'CREATE', after: logged(created) }, tx);
        return { result: created, moved: [] };
      });
      return toAddressDto(address);
    },

    async update(access, id, { shortName, location }) {
      const scope = companyScopeOf(access);
      await assertReach(access, id);
      const address = await routeStops.keepingTimes(scope, async (tx) => {
        const before = await find(scope, id, tx);
        if (shortName !== undefined) await addresses.update(scope, id, { shortName }, tx);
        if (location) await changeLocation(access, before, rounded(location), tx);
        const after = await find(scope, id, tx);
        const entry = { action: 'UPDATE' as const, before: logged(before), after: logged(after) };
        // Guardar sin cambiar nada no deja fila.
        if (JSON.stringify(entry.before) !== JSON.stringify(entry.after)) await record(access, after, entry, tx);
        return { result: after, moved: await moveStops(scope, after.familyId, tx) };
      });
      return toAddressDto(address);
    },

    async deactivate(access, id) {
      const scope = companyScopeOf(access);
      await assertReach(access, id);
      await transactions.run(async (tx) => {
        const address = await find(scope, id, tx);
        if (await addresses.isInUse(scope, id, await today(scope), tx)) {
          throw new AppError(409, 'ADDRESS_IN_USE', addressMessages.inUse);
        }
        // Un pasajero Listo para asignar tiene siempre un domicilio aceptado (RN-22, E-12).
        const familyAddresses = await addresses.listByFamily(scope, address.familyId, tx);
        const another = familyAddresses.some((one) => one.id !== id && one.status === 'ACCEPTED');
        const siblings = await passengers.listByFamily(scope, address.familyId, tx);
        if (!another && siblings.some((sibling) => sibling.status === 'READY')) {
          throw new AppError(409, 'LAST_ADDRESS', addressMessages.last);
        }
        await closePending(access, address, 'REJECTED', tx);
        await addresses.update(scope, id, { active: false }, tx);
        const before = { ...logged(address), active: true };
        await record(access, address, { action: 'DEACTIVATE', before, after: { ...before, active: false } }, tx);
      });
    },

    async listPendingChanges(access, query) {
      const { data, total } = await addresses.listPendingChanges(companyScopeOf(access), query);
      return { data: data.map(toChangeDto), total };
    },

    async accept(access, changeId) {
      const scope = companyScopeOf(access);
      const address = await routeStops.keepingTimes(scope, async (tx) => {
        const { address: before, requested } = await resolve(access, changeId, 'ACCEPTED', tx);
        const accepted = before.status === 'PENDING' && { status: 'ACCEPTED' as const, ...resolution(access) };
        await addresses.update(scope, before.id, { ...requested, ...accepted }, tx);
        const after = await find(scope, before.id, tx);
        await record(access, after, { action: 'UPDATE', before: logged(before), after: logged(after) }, tx);
        return { result: after, moved: await moveStops(scope, after.familyId, tx) };
      });
      return toAddressDto(address);
    },

    async reject(access, changeId) {
      const scope = companyScopeOf(access);
      await transactions.run(async (tx) => {
        const { address } = await resolve(access, changeId, 'REJECTED', tx);
        const before = logged(address);
        const after = { ...before, requested: null };
        if (address.status === 'PENDING') {
          after.status = 'REJECTED';
          await addresses.update(scope, address.id, { status: 'REJECTED', active: false, ...resolution(access) }, tx);
        }
        await record(access, address, { action: 'UPDATE', before, after }, tx);
      });
    },
  };
}
