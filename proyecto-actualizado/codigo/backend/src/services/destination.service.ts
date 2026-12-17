import type {
  CreateDestinationRequest,
  Destination,
  DestinationList,
  ListDestinationsQuery,
  PlaceList,
  SearchPlacesQuery,
  UpdateDestinationRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { notFound } from '../lib/errors';
import type { PlaceFinder } from '../lib/places';
import type { CompanyRepository } from '../repositories/company.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type {
  DestinationChanges,
  DestinationRecord,
  DestinationRepository,
} from '../repositories/destination.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

/** DestinationService (doc 8, módulo 8): escuelas y clubes de la empresa, elegidos en el mapa (R-14, RN-33). */
export interface DestinationService {
  list(access: Access, query: ListDestinationsQuery): Promise<DestinationList>;
  /** Crea un destino con el lugar elegido en el mapa (R-14). */
  create(access: Access, input: CreateDestinationRequest): Promise<Destination>;
  /** Cambia nombre o ubicación (R-14). */
  update(access: Access, id: bigint, input: UpdateDestinationRequest): Promise<Destination>;
  /** Lo desactiva o lo vuelve a activar: nunca se borra (RN-33). Sin cambio, no hace nada. */
  setActive(access: Access, id: bigint, active: boolean): Promise<Destination>;
  /** Lugares por nombre o dirección, para elegir en el mapa: no hay catálogo (R-14, D-17). */
  searchPlaces(access: Access, query: SearchPlacesQuery): Promise<PlaceList>;
}

/** Seis decimales, como la columna DECIMAL(9,6): unos 10 cm. */
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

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
  companies: CompanyRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  places: PlaceFinder;
  clock: Clock;
}): DestinationService {
  const { destinations, companies, transactions, changeLog, places, clock } = deps;

  async function find(scope: CompanyScope, id: bigint, tx?: Tx): Promise<DestinationRecord> {
    // Uno de otra empresa no existe para esta (RN-08).
    const destination = await destinations.findById(scope, id, tx);
    if (!destination) throw notFound();
    return destination;
  }

  async function change(access: Access, id: bigint, build: (before: DestinationRecord) => DestinationChanges) {
    const scope = companyScopeOf(access);
    await find(scope, id);
    const destination = await transactions.run(async (tx) => {
      const before = await find(scope, id, tx);
      const changes = build(before);
      if (Object.keys(changes).length === 0) return before;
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
      return after;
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

    async searchPlaces(access, { search, lat, lng }) {
      // authorize ya comprobó que la empresa activa existe.
      const { country } = (await companies.findCurrent(companyScopeOf(access)))!;
      const found = await places.suggest({
        text: search,
        country,
        // El esquema deja lat y lng juntos o ninguno.
        ...(lat !== undefined && { near: { lat, lng: lng! } }),
      });
      return { data: found.map((place) => ({ ...place, lat: round6(place.lat), lng: round6(place.lng) })) };
    },
  };
}
