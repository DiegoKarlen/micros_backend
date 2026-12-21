import type { Logger } from './logger';
import { distanceMeters, readJson, type Fetch } from './places';

/**
 * Cuánto hay entre cada punto de un recorrido, por las calles y en su orden (R-06). El proveedor se
 * elige por configuración (ROUTES_PROVIDER): Google Routes u OSRM. Si falla o no hay ninguno, se
 * estima en línea recta. En los tests se usa `MemoryRouteDistances` y nunca se sale a internet.
 */

export interface Point {
  lat: number;
  lng: number;
}

/** Un tramo: de un punto al siguiente. */
export interface Leg {
  meters: number;
  seconds: number;
}

export interface RouteDistances {
  /** Los tramos entre los puntos, en orden: uno menos que los puntos. */
  legs(points: Point[]): Promise<Leg[]>;
}

/** Cuánto se espera al proveedor antes de estimar en línea recta. */
export const ROUTES_TIMEOUT_MS = 5000;
/** Velocidad con la que se estima en línea recta. */
export const STRAIGHT_LINE_KMH = 20;
/** Google acepta 25 paradas intermedias: 27 puntos. */
export const GOOGLE_MAX_POINTS = 27;
/** Tope por defecto de un servidor OSRM. */
export const OSRM_MAX_POINTS = 100;
/** Cuántos recorridos se recuerdan, para no volver a pedir lo mismo. */
export const CACHED_ROUTES = 500;

/** A cuántos minutos de la salida queda cada punto: el primero, a cero. */
export function minutesAlong(legs: Leg[]): number[] {
  let seconds = 0;
  return [0, ...legs.map((leg) => Math.round((seconds += leg.seconds) / 60))];
}

export const straightLine: RouteDistances = {
  legs: async (points) =>
    points.slice(1).map((point, index) => {
      const meters = distanceMeters(points[index]!, point);
      return { meters, seconds: (meters / 1000 / STRAIGHT_LINE_KMH) * 3600 };
    }),
};

/** Google Routes API: las paradas intermedias van en el orden que se mandan. */
export function googleRoutes(deps: { apiKey: string; fetch: Fetch }): RouteDistances {
  const waypoint = ({ lat, lng }: Point) => ({ location: { latLng: { latitude: lat, longitude: lng } } });
  return {
    async legs(points) {
      const response = await deps.fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': deps.apiKey,
          'X-Goog-FieldMask': 'routes.legs.distanceMeters,routes.legs.duration',
        },
        body: JSON.stringify({
          origin: waypoint(points[0]!),
          intermediates: points.slice(1, -1).map(waypoint),
          destination: waypoint(points.at(-1)!),
          travelMode: 'DRIVE',
        }),
        signal: AbortSignal.timeout(ROUTES_TIMEOUT_MS),
      });
      const body = (await readJson(response, 'google routes')) as {
        routes: { legs: { distanceMeters?: number; duration: string }[] }[];
      };
      // La duración viene como «123s»; un tramo de cero metros viene sin distancia.
      return body.routes[0]!.legs.map((leg) => ({
        meters: leg.distanceMeters ?? 0,
        seconds: Number(leg.duration.slice(0, -1)),
      }));
    },
  };
}

/** OSRM (OpenStreetMap), en un servidor propio o contratado. */
export function osrmRoutes(deps: { url: string; fetch: Fetch }): RouteDistances {
  return {
    async legs(points) {
      const path = points.map(({ lat, lng }) => `${lng},${lat}`).join(';');
      const response = await deps.fetch(`${deps.url}/route/v1/driving/${path}?overview=false`, {
        signal: AbortSignal.timeout(ROUTES_TIMEOUT_MS),
      });
      const body = (await readJson(response, 'osrm')) as {
        routes: { legs: { distance: number; duration: number }[] }[];
      };
      return body.routes[0]!.legs.map((leg) => ({ meters: leg.distance, seconds: leg.duration }));
    },
  };
}

/** Parte un recorrido largo en pedidos de hasta `max` puntos: el último de uno es el primero del otro. */
export function inParts(max: number, provider: RouteDistances): RouteDistances {
  return {
    async legs(points) {
      const parts: Promise<Leg[]>[] = [];
      for (let start = 0; start < points.length - 1; start += max - 1) {
        parts.push(provider.legs(points.slice(start, start + max)));
      }
      return (await Promise.all(parts)).flat();
    },
  };
}

/** Recuerda lo que ya contestó el proveedor (no los errores). */
export function remembered(provider: RouteDistances): RouteDistances {
  const known = new Map<string, Leg[]>();
  return {
    async legs(points) {
      const key = JSON.stringify(points.map(({ lat, lng }) => [lat, lng]));
      const before = known.get(key);
      if (before) return before;
      const legs = await provider.legs(points);
      if (known.size === CACHED_ROUTES) known.delete(known.keys().next().value!);
      known.set(key, legs);
      return legs;
    },
  };
}

/** Si el proveedor falla, tarda o contesta de menos, línea recta: el error queda en el log. */
export function withStraightLine(provider: RouteDistances, logger: Logger): RouteDistances {
  return {
    async legs(points) {
      if (points.length === 0) return [];
      try {
        const legs = await provider.legs(points);
        if (legs.length === points.length - 1) return legs;
        throw new Error(`expected ${points.length - 1} legs, got ${legs.length}`);
      } catch (err) {
        logger.warn({ err }, 'routes provider failed, using straight line');
        return straightLine.legs(points);
      }
    },
  };
}

/** Para los tests: cada tramo tarda `minutes`, y guarda lo que se le pidió. */
export class MemoryRouteDistances implements RouteDistances {
  readonly requests: Point[][] = [];
  minutes = 5;

  async legs(points: Point[]): Promise<Leg[]> {
    this.requests.push(points.map(({ lat, lng }) => ({ lat, lng })));
    return points.slice(1).map(() => ({ meters: 1000, seconds: this.minutes * 60 }));
  }
}

export interface RoutesConfig {
  ROUTES_PROVIDER: 'auto' | 'google' | 'osrm' | 'none';
  GOOGLE_MAPS_API_KEY?: string | undefined;
  OSRM_URL?: string | undefined;
}

/** El proveedor de la configuración. `auto`: Google si hay clave; si no, OSRM si hay URL; si no, línea recta. */
export function createRouteDistances(
  { ROUTES_PROVIDER, GOOGLE_MAPS_API_KEY: apiKey, OSRM_URL: url }: RoutesConfig,
  deps: { fetch: Fetch; logger: Logger },
): RouteDistances {
  const allows = (provider: 'google' | 'osrm') => ROUTES_PROVIDER === 'auto' || ROUTES_PROVIDER === provider;
  if (apiKey && allows('google')) {
    const google = inParts(GOOGLE_MAX_POINTS, googleRoutes({ apiKey, fetch: deps.fetch }));
    return withStraightLine(remembered(google), deps.logger);
  }
  if (url && allows('osrm')) {
    const osrm = inParts(OSRM_MAX_POINTS, osrmRoutes({ url, fetch: deps.fetch }));
    return withStraightLine(remembered(osrm), deps.logger);
  }
  return straightLine;
}
