import { describe, expect, it } from 'vitest';
import {
  combinedPlaces,
  createPlaceFinder,
  distanceMeters,
  googlePlaces,
  MAX_PLACES,
  MemoryPlaceFinder,
  mergePlaces,
  nominatimPlaces,
  photonPlaces,
  spacedOut,
  type Fetch,
  type Place,
  type PlacesConfig,
} from '../src/lib/places';
import { memoryLogger } from './helpers/app';

/** Un fetch falso: guarda cada pedido y responde lo que le toca a esa URL. Nunca sale a internet. */
function fakeFetch(answer: (url: string) => { status?: number; body: unknown } | Error) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    const result = answer(url);
    if (result instanceof Error) throw result;
    return new Response(JSON.stringify(result.body), { status: result.status ?? 200 });
  };
  return { fetch, calls };
}

const place = (name: string, lat: number, lng = -56.16): Place => ({
  name,
  addressLine: `${name}, Montevideo`,
  lat,
  lng,
});
const immediate = <T>(work: () => Promise<T>) => work();

describe('lugares: distancias y mezcla (D-17)', () => {
  it('[D-17] measures the straight distance between two points', () => {
    expect(distanceMeters({ lat: -34.9, lng: -56.16 }, { lat: -34.9, lng: -56.16 })).toBe(0);
    // Un grado de latitud son unos 111,2 km.
    expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195, 0);
    expect(distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195, 0);
    // A la latitud de Montevideo un grado de longitud mide menos.
    expect(distanceMeters({ lat: -34.9, lng: 0 }, { lat: -34.9, lng: 1 })).toBeCloseTo(91_196, 0);
    expect(distanceMeters({ lat: -34.9, lng: -56.16 }, { lat: -34.91, lng: -56.17 })).toBeCloseTo(1_440, -1);
  });

  it('[D-17] merges lists in order, without repeating a place within 100 m, up to 6', () => {
    // 0,0009 grados de latitud son unos 100 m.
    const a = place('A', -34.9);
    const near = place('A cerca', -34.9 + 0.0008);
    const far = place('B', -34.9 + 0.00091);
    expect(mergePlaces([[a], [near, far]])).toEqual([a, far]);
    // A 100 m justos (el punto exacto en coma flotante) ya son dos lugares.
    const origin = { name: 'O', addressLine: 'O', lat: 0, lng: 0 };
    const at100 = { name: 'C', addressLine: 'C', lat: 0.0008993216059187306, lng: 0 };
    expect(distanceMeters(origin, at100)).toBe(100);
    expect(mergePlaces([[origin, at100]])).toEqual([origin, at100]);
    const many = Array.from({ length: 8 }, (_, i) => place(`P${i}`, -34 - i));
    expect(mergePlaces([many.slice(0, 3), many.slice(3)])).toEqual(many.slice(0, MAX_PLACES));
    expect(mergePlaces([])).toEqual([]);
  });
});

describe('lugares: turnos de Nominatim', () => {
  it('spaces out the calls by the gap, also when they come at the same time', async () => {
    let clock = 10_000;
    const waits: number[] = [];
    const turn = spacedOut(1000, {
      now: () => clock,
      wait: async (ms) => {
        waits.push(ms);
      },
    });
    expect(await turn(async () => 'a')).toBe('a');
    await turn(async () => 'b');
    await turn(async () => 'c');
    expect(waits).toEqual([1000, 2000]);
    // Pasado el último turno, no espera.
    clock = 13_000;
    await turn(async () => 'd');
    clock = 13_999;
    await turn(async () => 'e');
    expect(waits).toEqual([1000, 2000, 1]);
  });

  it('by default waits for real', async () => {
    const turn = spacedOut(40);
    const start = Date.now();
    await turn(async () => undefined);
    await turn(async () => undefined);
    expect(Date.now() - start).toBeGreaterThanOrEqual(35);
  });
});

describe('lugares: Google Places', () => {
  it('[D-17] searches by text in the country of the company and near the point', async () => {
    const { fetch, calls } = fakeFetch(() => ({
      body: {
        places: [
          {
            displayName: { text: 'Colegio Alemán' },
            formattedAddress: 'Av. Ricaldoni 2421, Montevideo',
            location: { latitude: -34.88, longitude: -56.16 },
          },
          { formattedAddress: 'Bv. Artigas 1, Montevideo', location: { latitude: -34.9, longitude: -56.15 } },
          { displayName: {}, location: { latitude: -34.91, longitude: -56.14 } },
        ],
      },
    }));
    const google = googlePlaces({ apiKey: 'clave', fetch });

    const found = await google.suggest({ text: 'colegio', country: 'UY', near: { lat: -34.9, lng: -56.16 } });

    expect(found).toEqual([
      { name: 'Colegio Alemán', addressLine: 'Av. Ricaldoni 2421, Montevideo', lat: -34.88, lng: -56.16 },
      { name: 'Bv. Artigas 1, Montevideo', addressLine: 'Bv. Artigas 1, Montevideo', lat: -34.9, lng: -56.15 },
      { name: '', addressLine: '', lat: -34.91, lng: -56.14 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(calls[0]!.init).toMatchObject({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': 'clave',
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
      },
    });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      textQuery: 'colegio',
      regionCode: 'UY',
      languageCode: 'es',
      pageSize: 6,
      locationBias: { circle: { center: { latitude: -34.9, longitude: -56.16 }, radius: 20_000 } },
    });
  });

  it('without a point there is no bias, and no places is an empty list', async () => {
    const { fetch, calls } = fakeFetch(() => ({ body: {} }));
    expect(await googlePlaces({ apiKey: 'k', fetch }).suggest({ text: 'club', country: 'AR' })).toEqual([]);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      textQuery: 'club',
      regionCode: 'AR',
      languageCode: 'es',
      pageSize: 6,
    });
  });

  it('an error answer is an error', async () => {
    const { fetch } = fakeFetch(() => ({ status: 403, body: { error: 'no' } }));
    await expect(googlePlaces({ apiKey: 'k', fetch }).suggest({ text: 'club', country: 'UY' })).rejects.toThrow(
      'google responded 403',
    );
  });
});

describe('lugares: OpenStreetMap', () => {
  it('[D-17] Nominatim searches only in the country, in Spanish, identified, by turns', async () => {
    const { fetch, calls } = fakeFetch(() => ({
      body: [
        {
          name: 'Colegio Alemán',
          display_name: 'Colegio Alemán, Av. Ricaldoni, Montevideo, Uruguay',
          lat: '-34.88',
          lon: '-56.16',
        },
        { name: '', display_name: 'Bulevar Artigas 1, Montevideo, Uruguay', lat: '-34.9', lon: '-56.15' },
        { display_name: 'Avenida Brasil 2800, Montevideo', lat: '-34.91', lon: '-56.14' },
      ],
    }));
    let turns = 0;
    const nominatim = nominatimPlaces({
      url: 'https://osm.test',
      userAgent: 'MICROS/test',
      fetch,
      turn: (work) => {
        turns++;
        return work();
      },
    });

    const found = await nominatim.suggest({ text: 'colegio alemán', country: 'UY', near: { lat: 0, lng: 0 } });

    expect(found).toEqual([
      {
        name: 'Colegio Alemán',
        addressLine: 'Colegio Alemán, Av. Ricaldoni, Montevideo, Uruguay',
        lat: -34.88,
        lng: -56.16,
      },
      { name: 'Bulevar Artigas 1', addressLine: 'Bulevar Artigas 1, Montevideo, Uruguay', lat: -34.9, lng: -56.15 },
      { name: 'Avenida Brasil 2800', addressLine: 'Avenida Brasil 2800, Montevideo', lat: -34.91, lng: -56.14 },
    ]);
    expect(turns).toBe(1);
    const url = new URL(calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://osm.test/search');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'colegio alemán',
      format: 'jsonv2',
      limit: '6',
      countrycodes: 'uy',
      'accept-language': 'es',
    });
    expect(calls[0]!.init.headers).toEqual({ 'User-Agent': 'MICROS/test' });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('Nominatim: an error answer is an error', async () => {
    const { fetch } = fakeFetch(() => ({ status: 429, body: [] }));
    const nominatim = nominatimPlaces({ url: 'https://osm.test', userAgent: 'u', fetch, turn: immediate });
    await expect(nominatim.suggest({ text: 'x', country: 'UY' })).rejects.toThrow('nominatim responded 429');
  });

  it('[D-17] Photon searches by name near the point and keeps only the country of the company', async () => {
    const { fetch, calls } = fakeFetch(() => ({
      body: {
        features: [
          {
            geometry: { coordinates: [-56.16, -34.88] },
            properties: {
              name: 'Colegio Alemán',
              street: 'Av. Ricaldoni',
              housenumber: '2421',
              city: 'Montevideo',
              countrycode: 'UY',
            },
          },
          {
            geometry: { coordinates: [-58.4, -34.6] },
            properties: { name: 'Colegio de Buenos Aires', city: 'Buenos Aires', countrycode: 'AR' },
          },
          { geometry: { coordinates: [-56.15, -34.9] }, properties: { street: 'Bv. Artigas', countrycode: 'UY' } },
          { geometry: { coordinates: [-56.14, -34.91] }, properties: { name: 'Plaza', countrycode: 'UY' } },
          { geometry: { coordinates: [-56.13, -34.92] }, properties: { city: 'Montevideo', countrycode: 'UY' } },
        ],
      },
    }));
    const photon = photonPlaces({ url: 'https://photon.test', userAgent: 'MICROS/test', fetch });

    const found = await photon.suggest({ text: 'colegio', country: 'uy', near: { lat: -34.9, lng: -56.16 } });

    expect(found).toEqual([
      { name: 'Colegio Alemán', addressLine: 'Av. Ricaldoni 2421, Montevideo', lat: -34.88, lng: -56.16 },
      { name: 'Bv. Artigas', addressLine: 'Bv. Artigas', lat: -34.9, lng: -56.15 },
      { name: 'Plaza', addressLine: '', lat: -34.91, lng: -56.14 },
    ]);
    const url = new URL(calls[0]!.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://photon.test/api/');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'colegio', limit: '12', lat: '-34.9', lon: '-56.16' });
    expect(calls[0]!.init.headers).toEqual({ 'User-Agent': 'MICROS/test' });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('Photon without a point has no bias; an error answer is an error', async () => {
    const { fetch, calls } = fakeFetch(() => ({ body: { features: [] } }));
    await photonPlaces({ url: 'https://photon.test', userAgent: 'u', fetch }).suggest({ text: 'club', country: 'UY' });
    expect(Object.fromEntries(new URL(calls[0]!.url).searchParams)).toEqual({ q: 'club', limit: '12' });
    const failing = fakeFetch(() => ({ status: 500, body: {} }));
    await expect(
      photonPlaces({ url: 'https://photon.test', userAgent: 'u', fetch: failing.fetch }).suggest({
        text: 'x',
        country: 'UY',
      }),
    ).rejects.toThrow('photon responded 500');
  });
});

describe('lugares: varios proveedores', () => {
  it('[D-17] asks every provider and merges the answers; a provider that fails is logged and skipped', async () => {
    const { logger, lines } = memoryLogger();
    const first = new MemoryPlaceFinder();
    first.places.push(place('Colegio', -34.9));
    const second = new MemoryPlaceFinder();
    second.places.push(place('Colegio repetido', -34.9), place('Colegio lejos', -34.8));
    const broken = { suggest: async () => Promise.reject(new Error('timeout')) };

    const combined = combinedPlaces({ first, broken, second }, logger);
    const found = await combined.suggest({ text: 'colegio', country: 'UY' });

    expect(found.map((p) => p.name)).toEqual(['Colegio', 'Colegio lejos']);
    expect(lines).toEqual([
      expect.objectContaining({
        level: 40,
        provider: 'broken',
        msg: 'places provider failed',
        err: expect.objectContaining({ message: 'timeout' }),
      }),
    ]);
  });

  it('the memory finder answers the loaded places that contain the text, and keeps the queries', async () => {
    const memory = new MemoryPlaceFinder();
    expect(memory.places).toEqual([]);
    expect(memory.queries).toEqual([]);
    memory.places.push(place('Club Biguá', -34.9), {
      name: 'Plaza',
      addressLine: 'Av. Brasil 1',
      lat: -34.8,
      lng: -56,
    });
    expect((await memory.suggest({ text: 'BRASIL', country: 'UY' })).map((p) => p.name)).toEqual(['Plaza']);
    expect((await memory.suggest({ text: 'biguá', country: 'UY' })).map((p) => p.name)).toEqual(['Club Biguá']);
    expect(memory.queries).toEqual([
      { text: 'BRASIL', country: 'UY' },
      { text: 'biguá', country: 'UY' },
    ]);
  });
});

describe('lugares: proveedor según la configuración', () => {
  const config = (overrides: Partial<PlacesConfig>): PlacesConfig => ({
    PLACES_PROVIDER: 'auto',
    NOMINATIM_URL: 'https://osm.test',
    PHOTON_URL: 'https://photon.test',
    PLACES_USER_AGENT: 'MICROS/test',
    ...overrides,
  });
  const hosts = async (overrides: Partial<PlacesConfig>) => {
    const { fetch, calls } = fakeFetch((url) =>
      url.startsWith('https://places')
        ? { body: { places: [] } }
        : url.includes('photon')
          ? { body: { features: [] } }
          : { body: [] },
    );
    const finder = createPlaceFinder(config(overrides), { fetch, logger: memoryLogger().logger });
    const found = await finder.suggest({ text: 'club', country: 'UY' });
    return { found, hosts: calls.map((call) => new URL(call.url).host).sort(), calls, finder };
  };

  it('auto uses Google with a key, and OpenStreetMap without one', async () => {
    expect((await hosts({ GOOGLE_MAPS_API_KEY: 'k' })).hosts).toEqual(['places.googleapis.com']);
    expect((await hosts({})).hosts).toEqual(['osm.test', 'photon.test']);
    expect((await hosts({ GOOGLE_MAPS_API_KEY: '' })).hosts).toEqual(['osm.test', 'photon.test']);
  });

  it('a provider can be chosen; none never goes to the network', async () => {
    const google = await hosts({ PLACES_PROVIDER: 'google', GOOGLE_MAPS_API_KEY: 'mi-clave' });
    expect(google.hosts).toEqual(['places.googleapis.com']);
    expect(google.calls[0]!.init.headers).toMatchObject({ 'X-Goog-Api-Key': 'mi-clave' });
    const osm = await hosts({ PLACES_PROVIDER: 'openstreetmap', GOOGLE_MAPS_API_KEY: 'k' });
    expect(osm.hosts).toEqual(['osm.test', 'photon.test']);
    expect(osm.calls.map((call) => call.init.headers)).toEqual([
      { 'User-Agent': 'MICROS/test' },
      { 'User-Agent': 'MICROS/test' },
    ]);
    const none = await hosts({ PLACES_PROVIDER: 'none', GOOGLE_MAPS_API_KEY: 'k' });
    expect(none).toMatchObject({ found: [], hosts: [] });
    expect(none.finder).toBeInstanceOf(MemoryPlaceFinder);
  });

  it('a provider that fails leaves an empty list, not an error', async () => {
    const { fetch } = fakeFetch(() => new Error('network down'));
    const { logger, lines } = memoryLogger();
    const finder = createPlaceFinder(config({ GOOGLE_MAPS_API_KEY: 'k' }), { fetch, logger });
    expect(await finder.suggest({ text: 'club', country: 'UY' })).toEqual([]);
    expect(lines).toEqual([expect.objectContaining({ provider: 'google', msg: 'places provider failed' })]);
  });

  it('OpenStreetMap waits a second between two Nominatim searches', async () => {
    const { fetch, calls } = fakeFetch((url) => (url.includes('photon') ? { body: { features: [] } } : { body: [] }));
    const finder = createPlaceFinder(config({}), { fetch, logger: memoryLogger().logger });
    const start = Date.now();
    await Promise.all([finder.suggest({ text: 'a', country: 'UY' }), finder.suggest({ text: 'b', country: 'UY' })]);
    expect(Date.now() - start).toBeGreaterThanOrEqual(950);
    expect(calls.filter((call) => call.url.includes('osm.test'))).toHaveLength(2);
  });
});
