import { describe, expect, it, vi } from 'vitest';
import { createParameterService, PARAMETER_CACHE_MS } from '../src/services/parameter.service';

function setup(value: string | null) {
  let now = new Date('2026-12-16T12:00:00Z');
  const getValue = vi.fn(async () => value);
  // Acá solo se lee: listar y cambiar se prueban con los repositories en memoria (tests/parameters.test.ts).
  const unused = () => {
    throw new Error('not used');
  };
  const service = createParameterService({
    parameters: { getValue, list: unused, save: unused },
    transactions: { run: unused },
    changeLog: { record: unused, list: unused },
    clock: () => now,
  });
  const advance = (ms: number) => (now = new Date(now.getTime() + ms));
  return { service, getValue, advance };
}

describe('ParameterService (P-09)', () => {
  it('[P-09] keeps a value for a while before reading the database again', async () => {
    const { service, getValue, advance } = setup('15');
    expect(await service.get('trial_days')).toBe('15');
    expect(await service.get('trial_days')).toBe('15');
    expect(getValue).toHaveBeenCalledTimes(1);

    advance(PARAMETER_CACHE_MS);
    await service.get('trial_days');
    expect(getValue).toHaveBeenCalledTimes(2);
  });

  it('[P-09] forgets the saved values when asked', async () => {
    const { service, getValue } = setup('15');
    await service.get('trial_days');
    await service.get('billing_day');
    service.invalidate('trial_days');
    await service.get('trial_days');
    // Solo se olvidó ese: el otro sigue guardado.
    await service.get('billing_day');
    expect(getValue).toHaveBeenCalledTimes(3);
    service.invalidate();
    await service.get('trial_days');
    await service.get('billing_day');
    expect(getValue).toHaveBeenCalledTimes(5);
  });

  it.each([
    ['10', 10],
    ['0', 0],
    [null, 30],
    ['', 30],
    ['  ', 30],
    ['-1', 30],
    ['1.5', 30],
    ['abc', 30],
  ])('[P-14] reads %j as a non-negative integer, or the fallback', async (stored, expected) => {
    const { service } = setup(stored);
    expect(await service.getNonNegativeInteger('trial_days', 30)).toBe(expected);
  });
});
