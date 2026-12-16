import type { Clock } from '../lib/clock';
import type { ParameterRepository } from '../repositories/parameter.repository';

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
}

export function createParameterService(deps: { parameters: ParameterRepository; clock: Clock }): ParameterService {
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
  };
}
