import type { Parameter, ParameterList } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { PARAMETERS, parameterDefinition, type ParameterDefinition } from '../lib/parameters';
import type { ParameterRepository, StoredParameterRecord } from '../repositories/parameter.repository';
import type { Transactions } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';

export const parameterMessages = {
  outOfRange: (min: number, max: number) => `Tiene que ser un número entero entre ${min} y ${max}.`,
} as const;

/** Cuánto vale un valor leído antes de volver a la base. */
export const PARAMETER_CACHE_MS = 60_000;

/** ParameterService (doc 8, transversal): lee los parámetros configurables, con caché (P-09). */
export interface ParameterService {
  /** El valor actual, o null si el parámetro no está cargado. */
  get(key: string): Promise<string | null>;
  /** Un número entero no negativo; si no está cargado o no es válido, `fallback`. */
  getNonNegativeInteger(key: string, fallback: number): Promise<number>;
  /** Olvida lo guardado (para cuando se cambie un parámetro, P-09). */
  invalidate(key?: string): void;
  /** Los de la tabla del doc 5, con el valor actual y el de por defecto (P-09). */
  list(): Promise<ParameterList>;
  /**
   * Cambia uno, si está en la tabla (si no, 404) y el valor entra en su rango (si no, 400). El cambio
   * queda en el registro de cambios, con quién y cuándo (P-09, D-56).
   */
  set(userId: bigint, key: string, value: number): Promise<Parameter>;
}

/** Lo guardado, si es un entero; si no, el de por defecto. */
const valueOf = (definition: ParameterDefinition, stored: StoredParameterRecord | undefined): Parameter => {
  const value = Number(stored?.value);
  return {
    ...definition,
    value: Number.isInteger(value) ? value : definition.defaultValue,
    updatedAt: stored?.updatedAt.toISOString() ?? null,
    updatedBy: stored?.updatedBy ? { ...stored.updatedBy, id: stored.updatedBy.id.toString() } : null,
  };
};

export function createParameterService(deps: {
  parameters: ParameterRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): ParameterService {
  const cache = new Map<string, { value: string | null; until: number }>();

  async function get(key: string): Promise<string | null> {
    const now = deps.clock().getTime();
    const cached = cache.get(key);
    if (cached && cached.until > now) return cached.value;
    const value = await deps.parameters.getValue(key);
    cache.set(key, { value, until: now + PARAMETER_CACHE_MS });
    return value;
  }

  return {
    get,

    async getNonNegativeInteger(key, fallback) {
      const stored = await get(key);
      const value = stored === null || stored.trim() === '' ? NaN : Number(stored);
      return Number.isInteger(value) && value >= 0 ? value : fallback;
    },

    invalidate(key) {
      if (key === undefined) cache.clear();
      else cache.delete(key);
    },

    async list() {
      const stored = await deps.parameters.list();
      return {
        data: PARAMETERS.map((one) =>
          valueOf(
            one,
            stored.find((row) => row.key === one.key),
          ),
        ),
      };
    },

    async set(userId, key, value) {
      const definition = parameterDefinition(key);
      if (!definition) throw notFound();
      if (value < definition.min || value > definition.max) {
        const message = parameterMessages.outOfRange(definition.min, definition.max);
        throw new AppError(400, 'VALIDATION_ERROR', message, { value: message });
      }
      await deps.transactions.run(async (tx) => {
        const before = await deps.parameters.save(
          {
            key,
            value: String(value),
            defaultValue: String(definition.defaultValue),
            description: definition.description,
            updatedBy: userId,
            updatedAt: deps.clock(),
          },
          tx,
        );
        await deps.changeLog.record(
          {
            companyId: null,
            userId,
            entity: 'parameter',
            entityId: 0n,
            action: 'UPDATE',
            before: { key, value: before },
            after: { key, value: String(value) },
          },
          tx,
        );
      });
      cache.delete(key);
      const stored = (await deps.parameters.list()).find((row) => row.key === key);
      return valueOf(definition, stored);
    },
  };
}
