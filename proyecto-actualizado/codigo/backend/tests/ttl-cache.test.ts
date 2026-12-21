import { describe, expect, it } from 'vitest';
import { createTtlCache } from '../src/lib/ttl-cache';

describe('caché con vencimiento', () => {
  const clockAt = () => {
    let now = Date.UTC(2026, 11, 16, 12);
    const clock = () => new Date(now);
    return Object.assign(clock, { advance: (ms: number) => (now += ms) });
  };

  it('[F-07] keeps a value until its time is up, to the millisecond', () => {
    const clock = clockAt();
    const cache = createTtlCache<number>(1000, clock);
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 1);
    clock.advance(999);
    expect(cache.get('a')).toBe(1);
    clock.advance(1);
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 2);
    expect(cache.get('a')).toBe(2);
  });

  it('[F-07] saving a value drops the expired ones, so it does not grow forever', () => {
    const clock = clockAt();
    const cache = createTtlCache<number>(1000, clock);
    cache.set('a', 1);
    clock.advance(500);
    cache.set('b', 2);
    expect(cache.size).toBe(2);
    clock.advance(499);
    cache.set('c', 3);
    expect(cache.size).toBe(3);
    clock.advance(1); // «a» vence justo ahora
    cache.set('d', 4);
    expect(cache.size).toBe(3);
    expect([cache.get('a'), cache.get('b'), cache.get('c'), cache.get('d')]).toEqual([undefined, 2, 3, 4]);
  });
});
