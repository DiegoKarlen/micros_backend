import type { Logger } from './logger';

/**
 * Búsqueda de lugares para elegir en el mapa un destino o un domicilio (R-14, F-16, D-17): no hay catálogo, se busca
 * por nombre o dirección en un proveedor de mapas. Los proveedores se cambian por configuración
 * (PLACES_PROVIDER): Google Places o OpenStreetMap (Nominatim y Photon, gratis). En los tests se
 * usa `MemoryPlaceFinder` y nunca se sale a internet.
 */

/** Un lugar que coincide con la búsqueda. */
export interface Place {
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
}

export interface PlaceQuery {
  text: string;
  /** País de la empresa (ISO 3166-1 alfa-2): se buscan primero lugares de ahí. */
  country: string;
  /** Cerca de dónde buscar primero. */
  near?: { lat: number; lng: number };
}

export interface PlaceFinder {
  suggest(query: PlaceQuery): Promise<Place[]>;
}

/** Como mucho, cuántos lugares se sugieren. */
export const MAX_PLACES = 6;
/** Dos resultados a menos de esto son el mismo lugar. */
export const SAME_PLACE_METERS = 100;
/** Cuánto se espera a un proveedor antes de seguir sin él. */
export const PLACES_TIMEOUT_MS = 5000;
/** Nominatim pide como mucho un pedido por segundo. */
export const NOMINATIM_GAP_MS = 1000;
/** Radio de la búsqueda cercana de Google, en metros. */
export const NEAR_RADIUS_METERS = 20_000;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Seis decimales, como las columnas DECIMAL(9,6): unos 10 cm. */
export const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

const EARTH_RADIUS_METERS = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Distancia en línea recta entre dos puntos (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

/** Junta las listas en orden, sin repetir un lugar (a menos de 100 m de otro ya elegido), hasta 6. */
export function mergePlaces(lists: Place[][]): Place[] {
  const merged: Place[] = [];
  for (const place of lists.flat()) {
    if (merged.length === MAX_PLACES) break;
    if (merged.every((other) => distanceMeters(place, other) >= SAME_PLACE_METERS)) merged.push(place);
  }
  return merged;
}

/**
 * Corre los pedidos separados por `gapMs`: reserva el turno al llamar, así dos búsquedas a la
 * vez no salen juntas.
 */
export function spacedOut(
  gapMs: number,
  deps: { now?: () => number; wait?: (ms: number) => Promise<void> } = {},
): <T>(work: () => Promise<T>) => Promise<T> {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let nextAt = 0;
  return async (work) => {
    const at = Math.max(now(), nextAt);
    nextAt = at + gapMs;
    const delay = at - now();
    if (delay > 0) await wait(delay);
    return work();
  };
}

export async function readJson(response: Response, provider: string): Promise<unknown> {
  if (!response.ok) throw new Error(`${provider} responded ${response.status}`);
  return response.json();
}

/** Google Places API (New), búsqueda por texto: sesgada al país y, si viene, a un punto cercano. */
export function googlePlaces(deps: { apiKey: string; fetch: Fetch }): PlaceFinder {
  return {
    async suggest({ text, country, near }) {
      const response = await deps.fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': deps.apiKey,
          'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location',
        },
        body: JSON.stringify({
          textQuery: text,
          regionCode: country,
          languageCode: 'es',
          pageSize: MAX_PLACES,
          ...(near && {
            locationBias: {
              circle: { center: { latitude: near.lat, longitude: near.lng }, radius: NEAR_RADIUS_METERS },
            },
          }),
        }),
        signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
      });
      const body = (await readJson(response, 'google')) as {
        places?: {
          displayName?: { text?: string };
          formattedAddress?: string;
          location: { latitude: number; longitude: number };
        }[];
      };
      return (body.places ?? []).map((place) => ({
        name: place.displayName?.text ?? place.formattedAddress ?? '',
        addressLine: place.formattedAddress ?? '',
        lat: place.location.latitude,
        lng: place.location.longitude,
      }));
    },
  };
}

/** Nominatim (OpenStreetMap): bueno con direcciones con número de puerta. Solo en el país de la empresa. */
export function nominatimPlaces(deps: {
  url: string;
  userAgent: string;
  fetch: Fetch;
  turn: <T>(work: () => Promise<T>) => Promise<T>;
}): PlaceFinder {
  return {
    suggest: ({ text, country }) =>
      deps.turn(async () => {
        const params = new URLSearchParams({
          q: text,
          format: 'jsonv2',
          limit: String(MAX_PLACES),
          countrycodes: country.toLowerCase(),
          'accept-language': 'es',
        });
        const response = await deps.fetch(`${deps.url}/search?${params}`, {
          headers: { 'User-Agent': deps.userAgent },
          signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
        });
        const rows = (await readJson(response, 'nominatim')) as {
          name?: string;
          display_name: string;
          lat: string;
          lon: string;
        }[];
        return rows.map((row) => ({
          // Sin nombre propio (una dirección), el nombre es la primera parte de la dirección.
          name: row.name || row.display_name.split(',')[0]!,
          addressLine: row.display_name,
          lat: Number(row.lat),
          lng: Number(row.lon),
        }));
      }),
  };
}

/** Photon (OpenStreetMap): busca por nombre mientras se escribe, con algo de tolerancia a errores. */
export function photonPlaces(deps: { url: string; userAgent: string; fetch: Fetch }): PlaceFinder {
  return {
    async suggest({ text, country, near }) {
      const params = new URLSearchParams({ q: text, limit: String(MAX_PLACES * 2) });
      if (near) {
        params.set('lat', String(near.lat));
        params.set('lon', String(near.lng));
      }
      const response = await deps.fetch(`${deps.url}/api/?${params}`, {
        headers: { 'User-Agent': deps.userAgent },
        signal: AbortSignal.timeout(PLACES_TIMEOUT_MS),
      });
      const body = (await readJson(response, 'photon')) as {
        features: {
          geometry: { coordinates: [number, number] };
          properties: { name?: string; street?: string; housenumber?: string; city?: string; countrycode?: string };
        }[];
      };
      return body.features
        .filter((feature) => feature.properties.countrycode === country.toUpperCase())
        .map(({ geometry, properties }) => {
          const street = [properties.street, properties.housenumber].filter(Boolean).join(' ');
          const addressLine = [street, properties.city].filter(Boolean).join(', ');
          return {
            name: properties.name ?? street,
            addressLine,
            lat: geometry.coordinates[1],
            lng: geometry.coordinates[0],
          };
        })
        .filter((place) => place.name !== '');
    },
  };
}

/**
 * Pregunta a todos a la vez y junta lo que respondan. Un proveedor que falla o tarda deja el error
 * en el log y no corta la búsqueda: sin ninguno, la lista sale vacía.
 */
export function combinedPlaces(finders: Record<string, PlaceFinder>, logger: Logger): PlaceFinder {
  return {
    async suggest(query) {
      const lists = await Promise.all(
        Object.entries(finders).map(async ([provider, finder]) => {
          try {
            return await finder.suggest(query);
          } catch (err) {
            logger.warn({ provider, err }, 'places provider failed');
            return [];
          }
        }),
      );
      return mergePlaces(lists);
    },
  };
}

/** Para los tests y para PLACES_PROVIDER=none: responde los lugares cargados que contienen el texto. */
export class MemoryPlaceFinder implements PlaceFinder {
  readonly places: Place[] = [];
  readonly queries: PlaceQuery[] = [];

  async suggest(query: PlaceQuery): Promise<Place[]> {
    this.queries.push(query);
    const text = query.text.toLowerCase();
    return mergePlaces([
      this.places.filter((place) => `${place.name} ${place.addressLine}`.toLowerCase().includes(text)),
    ]);
  }
}

export interface PlacesConfig {
  PLACES_PROVIDER: 'auto' | 'google' | 'openstreetmap' | 'none';
  GOOGLE_MAPS_API_KEY?: string | undefined;
  NOMINATIM_URL: string;
  PHOTON_URL: string;
  PLACES_USER_AGENT: string;
}

/** El proveedor de la configuración. `auto`: Google si hay clave, si no OpenStreetMap. */
export function createPlaceFinder(config: PlacesConfig, deps: { fetch: Fetch; logger: Logger }): PlaceFinder {
  const provider = config.PLACES_PROVIDER === 'auto' && config.GOOGLE_MAPS_API_KEY ? 'google' : config.PLACES_PROVIDER;
  if (provider === 'none') return new MemoryPlaceFinder();
  if (provider === 'google') {
    // La configuración no deja elegir google sin clave.
    return combinedPlaces(
      { google: googlePlaces({ apiKey: config.GOOGLE_MAPS_API_KEY!, fetch: deps.fetch }) },
      deps.logger,
    );
  }
  const userAgent = config.PLACES_USER_AGENT;
  return combinedPlaces(
    {
      nominatim: nominatimPlaces({
        url: config.NOMINATIM_URL,
        userAgent,
        fetch: deps.fetch,
        turn: spacedOut(NOMINATIM_GAP_MS),
      }),
      photon: photonPlaces({ url: config.PHOTON_URL, userAgent, fetch: deps.fetch }),
    },
    deps.logger,
  );
}
