import type {
  CreateDestinationRequest,
  Destination,
  DestinationList,
  ListDestinationsQuery,
  UpdateDestinationRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { notFound } from '../lib/errors';
import { round6 } from '../lib/places';
import type { CompanyScope } from '../repositories/company-scope';
import type {
  DestinationChanges,
  DestinationRecord,
  DestinationRepository,
} from '../repositories/destination.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteStops } from './route-stops';

/** DestinationService (doc 8, módulo 8): escuelas y clubes de la empresa, elegidos en el mapa (R-14, RN-33). */
export interface DestinationService {
  list(access: Access, query: ListDestinationsQuery): Promise<DestinationList>;
  /** Crea un destino con el lugar elegido en el mapa (R-14). */
  create(access: Access, input: CreateDestinationRequest): Promise<Destination>;
  /** Cambia nombre o ubicación (R-14). */
  update(access: Access, id: bigint, input: UpdateDestinationRequest): Promise<Destination>;
  /** Lo desactiva o lo vuelve a activar: nunca se borra (RN-33). Sin cambio, no hace nada. */
  setActive(access: Access, id: bigint, active: boolean): Promise<Destination>;
}

export function toDestinationDto(destination: DestinationRecord): Destination {
  return { ...destination, id: destination.id.toString(), createdAt: destination.createdAt.toISOString() };
}

const logged = ({ name, addressLine, lat, lng, active }: DestinationRecord) => ({
  name,
  addressLine,
  lat,
  lng,
  active,
});

export function createDestinationService(deps: {
  destinations: DestinationRepository;
  routes: RouteRepository;
  routeStops: RouteStops;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): DestinationService {
  const { destinations, routes, routeStops, transactions, changeLog, clock } = deps;

  async function find(scope: CompanyScope, id: bigint, tx?: Tx): Promise<DestinationRecord> {
    // Uno de otra empresa no existe para esta (RN-08).
    const destination = await destinations.findById(scope, id, tx);
    if (!destination) throw notFound();
    return destination;
  }

  async function change(access: Access, id: bigint, build: (before: DestinationRecord) => DestinationChanges) {
    const scope = companyScopeOf(access);
    await find(scope, id);
    const destination = await routeStops.keepingTimes(scope, async (tx) => {
      const before = await find(scope, id, tx);
      const changes = build(before);
      if (Object.keys(changes).length === 0) return { result: before, moved: [] };
      const after = await destinations.update(scope, id, changes, tx);
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'destination',
          entityId: id,
          action: changes.active === false ? 'DEACTIVATE' : 'UPDATE',
          before: logged(before),
          after: logged(after),
        },
        tx,
      );
      // Si cambió de lugar, cambian las horas de los recorridos que van ahí (R-06).
      const moved = changes.lat === undefined ? [] : await routes.idsOfDestination(scope, id, tx);
      return { result: after, moved };
    });
    return toDestinationDto(destination);
  }

  return {
    async list(access, query) {
      const { data, total } = await destinations.list(companyScopeOf(access), query);
      return { data: data.map(toDestinationDto), total };
    },

    async create(access, input) {
      const scope = companyScopeOf(access);
      const destination = await transactions.run(async (tx) => {
        const created = await destinations.create(
          scope,
          { ...input, lat: round6(input.lat), lng: round6(input.lng) },
          clock(),
          tx,
        );
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'destination',
            entityId: created.id,
            action: 'CREATE',
            after: logged(created),
          },
          tx,
        );
        return created;
      });
      return toDestinationDto(destination);
    },

    update: (access, id, input) =>
      change(access, id, () => ({
        ...(input.name !== undefined && { name: input.name }),
        // El esquema deja la ubicación entera o nada.
        ...(input.addressLine !== undefined && {
          addressLine: input.addressLine,
          lat: round6(input.lat!),
          lng: round6(input.lng!),
        }),
      })),

    setActive: (access, id, active) => change(access, id, (before) => (before.active === active ? {} : { active })),
  };
}
