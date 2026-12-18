import { describe, expect, it } from 'vitest';
import { distanceMeters, type Fetch } from '../src/lib/places';
import {
  CACHED_ROUTES,
  createRouteDistances,
  GOOGLE_MAX_POINTS,
  googleRoutes,
  inParts,
  MemoryRouteDistances,
  minutesAlong,
  OSRM_MAX_POINTS,
  osrmRoutes,
  remembered,
  straightLine,
  type Point,
  type RoutesConfig,
} from '../src/lib/route-distances';
import { memoryLogger } from './helpers/app';

/** Un fetch falso: guarda cada pedido y responde siempre lo mismo. Nunca sale a internet. */
function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { fetch, calls };
}

const points: Point[] = [
  { lat: -34.9, lng: -56.2 },
  { lat: -34.91, lng: -56.17 },
  { lat: -34.92, lng: -56.1 },
];
const line = (count: number): Point[] => Array.from({ length: count }, (_, index) => ({ lat: 0, lng: index }));

describe('distancia por las calles (R-06)', () => {
  it('[R-06] adds up the minutes along the route, rounding only at the end', () => {
    expect(minutesAlong([])).toEqual([0]);
    const legs = [100, 100, 100].map((seconds) => ({ meters: 1, seconds }));
    expect(minutesAlong(legs)).toEqual([0, 2, 3, 5]);
  });

  it('[R-06] estimates a straight line at 20 km/h', async () => {
    const legs = await straightLine.legs(points);
    expect(legs).toHaveLength(2);
    const meters = distanceMeters(points[0]!, points[1]!);
    expect(legs[0]).toEqual({ meters, seconds: expect.closeTo((meters / 20_000) * 3600, 6) });
    expect(await straightLine.legs([])).toEqual([]);
  });

  it('[R-06] asks Google for the stops in the order of the route', async () => {
    const legs = [{ distanceMeters: 1200, duration: '181s' }, { duration: '0s' }];
    const { fetch, calls } = fakeFetch({ routes: [{ legs }] });
    expect(await googleRoutes({ apiKey: 'k', fetch }).legs(points)).toEqual([
      { meters: 1200, seconds: 181 },
      { meters: 0, seconds: 0 },
    ]);
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes');
    expect(init).toMatchObject({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': 'k',
        'X-Goog-FieldMask': 'routes.legs.distanceMeters,routes.legs.duration',
      },
      signal: expect.any(AbortSignal),
    });
    const at = (latitude: number, longitude: number) => ({ location: { latLng: { latitude, longitude } } });
    expect(JSON.parse(init.body as string)).toEqual({
      origin: at(-34.9, -56.2),
      intermediates: [at(-34.91, -56.17)],
      destination: at(-34.92, -56.1),
      travelMode: 'DRIVE',
    });
  });

  it('[R-06] asks OSRM, with longitude first', async () => {
    const legs = [
      { distance: 1200.5, duration: 181.2 },
      { distance: 10, duration: 3 },
    ];
    const { fetch, calls } = fakeFetch({ routes: [{ legs }] });
    expect(await osrmRoutes({ url: 'http://osrm.test', fetch }).legs(points)).toEqual([
      { meters: 1200.5, seconds: 181.2 },
      { meters: 10, seconds: 3 },
    ]);
    const path = '-56.2,-34.9;-56.17,-34.91;-56.1,-34.92';
    expect(calls[0]!.url).toBe(`http://osrm.test/route/v1/driving/${path}?overview=false`);
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('[R-06] splits a long route, and each part starts where the other ended', async () => {
    const memory = new MemoryRouteDistances();
    const provider = inParts(3, memory);
    const asked = () => memory.requests.splice(0).map((part) => part.map((point) => point.lng));
    expect(await provider.legs(line(6))).toHaveLength(5);
    expect(asked()).toEqual([
      [0, 1, 2],
      [2, 3, 4],
      [4, 5],
    ]);
    expect(await provider.legs(line(5))).toHaveLength(4);
    expect(asked()).toEqual([
      [0, 1, 2],
      [2, 3, 4],
    ]);
  });

  it('[R-06] remembers what was answered, up to a limit, but not the errors', async () => {
    const memory = new MemoryRouteDistances();
    let fail = true;
    const provider = remembered({
      legs: async (asked) => {
        if (fail) throw new Error('down');
        return memory.legs(asked);
      },
    });
    await expect(provider.legs(points)).rejects.toThrow('down');
    fail = false;
    const first = await provider.legs(points);
    expect(await provider.legs(points)).toEqual(first);
    expect(memory.requests).toHaveLength(1);
    // Otro orden es otro recorrido.
    await provider.legs([...points].reverse());
    expect(memory.requests).toHaveLength(2);
    for (let index = 2; index < CACHED_ROUTES; index++) await provider.legs([{ lat: 1, lng: index }]);
    await provider.legs(points);
    expect(memory.requests).toHaveLength(CACHED_ROUTES);
    // Uno más saca al más viejo, y solo a ese.
    await provider.legs([{ lat: 2, lng: 0 }]);
    await provider.legs([...points].reverse());
    expect(memory.requests).toHaveLength(CACHED_ROUTES + 1);
    await provider.legs(points);
    expect(memory.requests).toHaveLength(CACHED_ROUTES + 2);
  });
});

describe('proveedor de distancias por configuración (R-06, RNF-20)', () => {
  const build = (config: Partial<RoutesConfig>, body: unknown, status = 200) => {
    const { fetch, calls } = fakeFetch(body, status);
    const { logger, lines } = memoryLogger();
    const distances = createRouteDistances({ ROUTES_PROVIDER: 'auto', ...config }, { fetch, logger });
    return { distances, calls, lines };
  };
  const google = (count: number) => ({ routes: [{ legs: Array(count).fill({ distanceMeters: 1, duration: '60s' }) }] });
  const osrm = (count: number) => ({ routes: [{ legs: Array(count).fill({ distance: 1, duration: 60 }) }] });
  const GOOGLE = { GOOGLE_MAPS_API_KEY: 'k' };
  const OSRM = { OSRM_URL: 'http://osrm.test' };

  it('[R-06] picks Google, OSRM or the straight line', async () => {
    const used = async (config: Partial<RoutesConfig>) => {
      const { distances, calls } = build(config, google(2));
      await distances.legs(points);
      return calls[0] ? new URL(calls[0].url).host : 'none';
    };
    expect(await used({ ...GOOGLE, ...OSRM })).toBe('routes.googleapis.com');
    expect(await used(OSRM)).toBe('osrm.test');
    expect(await used({})).toBe('none');
    expect(await used({ ...GOOGLE, ...OSRM, ROUTES_PROVIDER: 'osrm' })).toBe('osrm.test');
    expect(await used({ ...GOOGLE, ...OSRM, ROUTES_PROVIDER: 'google' })).toBe('routes.googleapis.com');
    expect(await used({ ...GOOGLE, ...OSRM, ROUTES_PROVIDER: 'none' })).toBe('none');
  });

  it('[R-06] uses the answer of the provider, asking only once for the same route', async () => {
    for (const [config, answer] of [
      [GOOGLE, google(2)],
      [OSRM, osrm(2)],
    ] as const) {
      const { distances, calls, lines } = build(config, answer);
      expect(await distances.legs(points)).toEqual([
        { meters: 1, seconds: 60 },
        { meters: 1, seconds: 60 },
      ]);
      await distances.legs(points);
      expect(calls).toHaveLength(1);
      expect(lines).toEqual([]);
      // Con un solo punto no hay nada que preguntar.
      expect(await distances.legs([points[0]!])).toEqual([]);
      expect(await distances.legs([])).toEqual([]);
      expect(calls).toHaveLength(1);
      expect(lines).toEqual([]);
    }
  });

  it('[R-06] splits by the limit of each provider', async () => {
    const first = build(GOOGLE, google(GOOGLE_MAX_POINTS - 1));
    expect(await first.distances.legs(line(2 * GOOGLE_MAX_POINTS - 1))).toHaveLength(2 * GOOGLE_MAX_POINTS - 2);
    expect(first.calls).toHaveLength(2);
    const second = build(OSRM, osrm(OSRM_MAX_POINTS - 1));
    expect(await second.distances.legs(line(2 * OSRM_MAX_POINTS - 1))).toHaveLength(2 * OSRM_MAX_POINTS - 2);
    expect(second.calls).toHaveLength(2);
  });

  it('[R-06] falls back to the straight line if the provider fails, and logs it without the places', async () => {
    const expected = await straightLine.legs(points);
    for (const [config, body, status, message] of [
      [GOOGLE, { error: 'no' }, 403, 'google routes responded 403'],
      [OSRM, { code: 'NoRoute' }, 400, 'osrm responded 400'],
      [OSRM, osrm(1), 200, 'expected 2 legs, got 1'],
    ] as const) {
      const { distances, lines } = build(config, body, status);
      expect(await distances.legs(points)).toEqual(expected);
      expect(lines).toEqual([
        expect.objectContaining({
          msg: 'routes provider failed, using straight line',
          err: expect.objectContaining({ message }),
        }),
      ]);
      expect(JSON.stringify(lines)).not.toContain('56.17');
    }
  });
});
