import type {
  CreateVehicleRequest,
  ListVehiclesQuery,
  UpdateVehicleRequest,
  Vehicle,
  VehicleList,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, messages, notFound } from '../lib/errors';
import type { CompanyScope } from '../repositories/company-scope';
import type { Transactions, Tx } from '../repositories/transaction';
import type { VehicleChanges, VehicleRecord, VehicleRepository } from '../repositories/vehicle.repository';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

export const vehicleMessages = {
  plateTaken: 'Ya hay un vehículo con esa matrícula en la empresa.',
  notADriver: 'Elegí un conductor activo de la empresa.',
} as const;

/** VehicleService (doc 8, módulo 7): los vehículos de la empresa (E-03, RN-33). */
export interface VehicleService {
  list(access: Access, query: ListVehiclesQuery): Promise<VehicleList>;
  get(access: Access, id: bigint): Promise<Vehicle>;
  /** Crea un vehículo, desde Vehículos o desde el asistente de recorrido (E-03). */
  create(access: Access, input: CreateVehicleRequest): Promise<Vehicle>;
  /** Cambia matrícula, lugares o conductor habitual (E-03). */
  update(access: Access, id: bigint, input: UpdateVehicleRequest): Promise<Vehicle>;
  /** Lo desactiva o lo vuelve a activar: nunca se borra (RN-33). Sin cambio, no hace nada. */
  setActive(access: Access, id: bigint, active: boolean): Promise<Vehicle>;
}

export function toVehicleDto(vehicle: VehicleRecord): Vehicle {
  return {
    ...vehicle,
    id: vehicle.id.toString(),
    regularDriver: vehicle.regularDriver && { ...vehicle.regularDriver, id: vehicle.regularDriver.id.toString() },
    createdAt: vehicle.createdAt.toISOString(),
  };
}

/** Lo que se guarda en el registro de cambios. */
const logged = (vehicle: VehicleRecord) => ({
  licensePlate: vehicle.licensePlate,
  seats: vehicle.seats,
  regularDriverId: vehicle.regularDriver?.id.toString() ?? null,
  active: vehicle.active,
});

export function createVehicleService(deps: {
  vehicles: VehicleRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): VehicleService {
  const { vehicles, transactions, changeLog, clock } = deps;

  async function find(scope: CompanyScope, id: bigint, tx?: Tx): Promise<VehicleRecord> {
    // Uno de otra empresa no existe para esta (RN-08).
    const vehicle = await vehicles.findById(scope, id, tx);
    if (!vehicle) throw notFound();
    return vehicle;
  }

  /** El conductor habitual tiene que ser un conductor activo de la empresa (E-03). */
  async function driverOf(scope: CompanyScope, id: string | null | undefined, tx: Tx) {
    if (id === undefined || id === null) return id;
    const driverId = BigInt(id);
    if (!(await vehicles.isActiveDriver(scope, driverId, tx))) {
      throw new AppError(400, 'VALIDATION_ERROR', messages.validation, { regularDriverId: vehicleMessages.notADriver });
    }
    return driverId;
  }

  const saved = (result: VehicleRecord | 'PLATE_TAKEN') => {
    if (result === 'PLATE_TAKEN') {
      throw new AppError(409, 'LICENSE_PLATE_TAKEN', vehicleMessages.plateTaken, {
        licensePlate: vehicleMessages.plateTaken,
      });
    }
    return result;
  };

  async function change(access: Access, id: bigint, build: (before: VehicleRecord, tx: Tx) => Promise<VehicleChanges>) {
    const scope = companyScopeOf(access);
    await find(scope, id);
    const vehicle = await transactions.run(async (tx) => {
      const before = await find(scope, id, tx);
      const changes = await build(before, tx);
      if (Object.keys(changes).length === 0) return before;
      const after = saved(await vehicles.update(scope, id, changes, tx));
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'vehicle',
          entityId: id,
          action: changes.active === false ? 'DEACTIVATE' : 'UPDATE',
          before: logged(before),
          after: logged(after),
        },
        tx,
      );
      return after;
    });
    return toVehicleDto(vehicle);
  }

  return {
    async list(access, query) {
      const { data, total } = await vehicles.list(companyScopeOf(access), query);
      return { data: data.map(toVehicleDto), total };
    },

    get: async (access, id) => toVehicleDto(await find(companyScopeOf(access), id)),

    async create(access, input) {
      const scope = companyScopeOf(access);
      const vehicle = await transactions.run(async (tx) => {
        const data = {
          licensePlate: input.licensePlate,
          seats: input.seats,
          regularDriverId: (await driverOf(scope, input.regularDriverId, tx)) ?? null,
        };
        const created = saved(await vehicles.create(scope, data, clock(), tx));
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'vehicle',
            entityId: created.id,
            action: 'CREATE',
            after: logged(created),
          },
          tx,
        );
        return created;
      });
      return toVehicleDto(vehicle);
    },

    update: (access, id, input) =>
      change(access, id, async (_before, tx) => {
        const regularDriverId = await driverOf(companyScopeOf(access), input.regularDriverId, tx);
        return {
          ...(input.licensePlate !== undefined && { licensePlate: input.licensePlate }),
          ...(input.seats !== undefined && { seats: input.seats }),
          ...(regularDriverId !== undefined && { regularDriverId }),
        };
      }),

    setActive: (access, id, active) =>
      change(access, id, async (before) => (before.active === active ? {} : { active })),
  };
}
