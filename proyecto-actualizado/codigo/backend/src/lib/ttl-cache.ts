import type { Clock } from './clock';

/** Valores que sirven un rato. Al guardar uno, se van los vencidos, así no crece sin fin. */
export interface TtlCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  readonly size: number;
}

export function createTtlCache<T>(ttlMs: number, clock: Clock): TtlCache<T> {
  const entries = new Map<string, { value: T; until: number }>();
  return {
    get(key) {
      const entry = entries.get(key);
      return entry && entry.until > clock().getTime() ? entry.value : undefined;
    },
    set(key, value) {
      const now = clock().getTime();
      for (const [other, entry] of entries) if (entry.until <= now) entries.delete(other);
      entries.set(key, { value, until: now + ttlMs });
    },
    get size() {
      return entries.size;
    },
  };
}
