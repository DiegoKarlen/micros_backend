import { configuracion } from '../utils/configuracion';
import { registro } from '../utils/registro';

/**
 * Búsqueda de direcciones con dos proveedores intercambiables (GEOCODIFICACION_PROVEEDOR):
 * - `google`: API de Geocoding de Google (necesita GOOGLE_MAPS_API_KEY; la más precisa).
 * - `nominatim`: OpenStreetMap, gratis y sin cuenta (menos preciso con la altura de la calle;
 *   el servidor público permite una búsqueda por segundo).
 * - `auto` (por defecto): Google si hay clave; si no, OpenStreetMap.
 * La búsqueda no se limita a un país: se prioriza el de la empresa.
 * En tests nunca se sale a internet (devuelve null, salvo que el test reemplace `fetch`).
 * Si no encuentra o el proveedor falla devuelve null: la parada se marca en el mapa o con lat/lng.
 */

export type ResultadoGeocodificacion = { lat: number; lng: number; direccion: string };
export type ProveedorGeocodificacion = 'google' | 'nominatim';

const URL_GOOGLE = 'https://maps.googleapis.com/maps/api/geocode/json';
const TIEMPO_MAXIMO_MS = 5000;

export function proveedorGeocodificacion(): ProveedorGeocodificacion {
  const elegido = configuracion.GEOCODIFICACION_PROVEEDOR;
  if (elegido === 'google' && configuracion.GOOGLE_MAPS_API_KEY) return 'google';
  if (elegido === 'auto' && configuracion.GOOGLE_MAPS_API_KEY) return 'google';
  return 'nominatim';
}

// En tests no hay búsqueda real (no se depende de internet)
export const geocodificacionDisponible = () => configuracion.NODE_ENV !== 'test';

export async function geocodificar(direccion: string, pais?: string): Promise<ResultadoGeocodificacion | null> {
  if (!geocodificacionDisponible()) return null;
  return geocodificarCon(proveedorGeocodificacion(), direccion, pais);
}

// Con un proveedor dado (lo usan geocodificar y los tests)
export async function geocodificarCon(proveedor: ProveedorGeocodificacion, direccion: string, pais?: string) {
  try {
    return proveedor === 'google' ? await conGoogle(direccion, pais) : await conNominatim(direccion, pais);
  } catch (error) {
    registro.advertencia('Geocodificación falló', { mensaje: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

async function conGoogle(direccion: string, pais?: string): Promise<ResultadoGeocodificacion | null> {
  const url = new URL(URL_GOOGLE);
  url.searchParams.set('address', direccion);
  url.searchParams.set('key', configuracion.GOOGLE_MAPS_API_KEY ?? '');
  url.searchParams.set('language', 'es');
  if (pais) url.searchParams.set('region', pais.toLowerCase());

  const respuesta = await fetch(url, { signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS) });
  const datos = (await respuesta.json()) as {
    status: string;
    results?: { formatted_address: string; geometry: { location: { lat: number; lng: number } } }[];
  };
  const primero = datos.results?.[0];
  if (datos.status !== 'OK' || !primero) {
    if (datos.status !== 'ZERO_RESULTS') registro.advertencia('Geocodificación sin resultado', { estado: datos.status });
    return null;
  }
  return { ...primero.geometry.location, direccion: primero.formatted_address };
}

// Nominatim pide como mucho una búsqueda por segundo: las búsquedas van en fila
let ultimaBusqueda = 0;
let fila: Promise<unknown> = Promise.resolve();
const ESPERA_MS = 1100;

function enFila<T>(tarea: () => Promise<T>): Promise<T> {
  const resultado = fila.then(async () => {
    const espera = ultimaBusqueda + ESPERA_MS - Date.now();
    if (espera > 0) await new Promise((listo) => setTimeout(listo, espera));
    ultimaBusqueda = Date.now();
    return tarea();
  });
  fila = resultado.catch(() => undefined);
  return resultado;
}

type LugarNominatim = {
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  type?: string;
  // Con addressdetails=1
  address?: { road?: string; house_number?: string; suburb?: string; neighbourhood?: string; city?: string; town?: string; village?: string; state?: string; country?: string };
};

async function buscarEnNominatim(direccion: string, pais?: string, limite = 1) {
  const url = new URL('/search', configuracion.NOMINATIM_URL);
  url.searchParams.set('q', direccion);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', String(limite));
  url.searchParams.set('accept-language', 'es');
  url.searchParams.set('addressdetails', '1');
  if (pais) url.searchParams.set('countrycodes', pais.toLowerCase());
  const respuesta = await enFila(() =>
    fetch(url, {
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      // Nominatim exige identificar la aplicación
      headers: { 'user-agent': `MicrosEscolares/1.0 (${configuracion.FRONTEND_URL})` },
    }),
  );
  if (!respuesta.ok) {
    registro.advertencia('Nominatim respondió con error', { status: respuesta.status });
    return [];
  }
  return (await respuesta.json()) as LugarNominatim[];
}

async function conNominatim(direccion: string, pais?: string): Promise<ResultadoGeocodificacion | null> {
  // Primero en el país de la empresa; si no aparece, en cualquier país
  let resultados = await buscarEnNominatim(direccion, pais);
  if (!resultados.length && pais) resultados = await buscarEnNominatim(direccion);
  const [primero] = resultados;
  if (!primero) return null;
  return { lat: Number(primero.lat), lng: Number(primero.lon), direccion: primero.display_name };
}

/**
 * Sugerencias de lugares mientras se escribe ("escuela salesiana de la costa", "Club Nacional",
 * "18 de Julio 1360"): nombre, dirección, ubicación y, si se sabe, si es una escuela o un club.
 * - Con clave de Google: Places API (New), búsqueda por texto (como el buscador de Google Maps).
 * - Sin clave, OpenStreetMap (gratis): Nominatim en el país de la empresa, que encuentra bien las
 *   direcciones con altura, y Photon, que encuentra lugares por nombre y tolera algunos errores de
 *   tipeo (pero tiene muchos menos lugares que Google). Se juntan sin repetir.
 * Prioriza el país de la empresa y lo que está cerca de `cerca` (por ejemplo, el centro del mapa).
 */
export type TipoLugar = 'escuela' | 'club';
export type SugerenciaLugar = { nombre: string; direccion: string; lat: number; lng: number; tipo: TipoLugar | null };
export type OpcionesSugerencias = { pais?: string; cerca?: { lat: number; lng: number } };

const MAXIMO_SUGERENCIAS = 6;
const URL_PLACES = 'https://places.googleapis.com/v1/places:searchText';

export async function sugerirLugares(texto: string, opciones: OpcionesSugerencias = {}): Promise<SugerenciaLugar[]> {
  if (!geocodificacionDisponible()) return [];
  return sugerirLugaresCon(proveedorGeocodificacion(), texto, opciones);
}

// Con un proveedor dado (lo usan sugerirLugares y los tests)
export async function sugerirLugaresCon(proveedor: ProveedorGeocodificacion, texto: string, opciones: OpcionesSugerencias = {}) {
  try {
    return proveedor === 'google' ? await lugaresConGoogle(texto, opciones) : await lugaresConOpenStreetMap(texto, opciones);
  } catch (error) {
    registro.advertencia('Búsqueda de lugares falló', { mensaje: error instanceof Error ? error.message : String(error) });
    return [];
  }
}

// Tipos de Google Places y de OpenStreetMap que se toman como escuela o club
const TIPOS_ESCUELA = ['school', 'primary_school', 'secondary_school', 'preschool', 'kindergarten', 'college', 'university'];
const TIPOS_CLUB = ['sports_club', 'sports_complex', 'sports_centre', 'stadium', 'gym', 'fitness_centre', 'club', 'swimming_pool'];

function tipoDeLugar(tipos: string[]): TipoLugar | null {
  if (tipos.some((t) => TIPOS_ESCUELA.includes(t))) return 'escuela';
  if (tipos.some((t) => TIPOS_CLUB.includes(t))) return 'club';
  return null;
}

type LugarGoogle = {
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  types?: string[];
};

async function lugaresConGoogle(texto: string, { pais, cerca }: OpcionesSugerencias): Promise<SugerenciaLugar[]> {
  const respuesta = await fetch(URL_PLACES, {
    method: 'POST',
    signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': configuracion.GOOGLE_MAPS_API_KEY ?? '',
      'x-goog-fieldmask': 'places.displayName,places.formattedAddress,places.location,places.types',
    },
    body: JSON.stringify({
      textQuery: texto,
      languageCode: 'es',
      maxResultCount: MAXIMO_SUGERENCIAS,
      ...(pais ? { regionCode: pais } : {}),
      ...(cerca ? { locationBias: { circle: { center: { latitude: cerca.lat, longitude: cerca.lng }, radius: 50000 } } } : {}),
    }),
  });
  if (!respuesta.ok) {
    registro.advertencia('Google Places respondió con error', { status: respuesta.status });
    return [];
  }
  const { places = [] } = (await respuesta.json()) as { places?: LugarGoogle[] };
  return places.flatMap((lugar) =>
    lugar.location
      ? [
          {
            nombre: lugar.displayName?.text ?? lugar.formattedAddress ?? texto,
            direccion: lugar.formattedAddress ?? '',
            lat: lugar.location.latitude,
            lng: lugar.location.longitude,
            tipo: tipoDeLugar(lugar.types ?? []),
          },
        ]
      : [],
  );
}

type LugarPhoton = {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    osm_value?: string;
    countrycode?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    county?: string;
    state?: string;
    country?: string;
  };
};

async function lugaresConPhoton(texto: string, { pais, cerca }: OpcionesSugerencias): Promise<SugerenciaLugar[]> {
  const url = new URL('/api/', configuracion.PHOTON_URL);
  url.searchParams.set('q', texto);
  // Se piden de más para quedarse primero con los del país de la empresa
  url.searchParams.set('limit', String(MAXIMO_SUGERENCIAS * 3));
  if (cerca) {
    url.searchParams.set('lat', String(cerca.lat));
    url.searchParams.set('lon', String(cerca.lng));
  }
  const respuesta = await fetch(url, {
    signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    headers: { 'user-agent': `MicrosEscolares/1.0 (${configuracion.FRONTEND_URL})` },
  });
  if (!respuesta.ok) {
    registro.advertencia('Photon respondió con error', { status: respuesta.status });
    return [];
  }
  const { features = [] } = (await respuesta.json()) as { features?: LugarPhoton[] };
  const delPais = (lugar: LugarPhoton) => (pais && lugar.properties.countrycode?.toUpperCase() === pais.toUpperCase() ? 0 : 1);
  return [...features]
    .sort((a, b) => delPais(a) - delPais(b))
    .slice(0, MAXIMO_SUGERENCIAS)
    .map(({ geometry, properties: p }) => {
      const calle = [p.street, p.housenumber].filter(Boolean).join(' ');
      const direccion = [calle, p.city ?? p.district ?? p.county ?? p.state, p.country].filter(Boolean).join(', ');
      return {
        nombre: p.name ?? (calle || direccion),
        direccion,
        lat: geometry.coordinates[1],
        lng: geometry.coordinates[0],
        tipo: tipoDeLugar([p.osm_value ?? '']),
      };
    });
}

// Nominatim primero (en el país de la empresa; si falla, sigue solo con Photon), después Photon
async function lugaresConOpenStreetMap(texto: string, opciones: OpcionesSugerencias): Promise<SugerenciaLugar[]> {
  const [deNominatim, dePhoton] = await Promise.all([
    opciones.pais ? buscarEnNominatim(texto, opciones.pais, 3).catch(() => []) : Promise.resolve([]),
    lugaresConPhoton(texto, opciones),
  ]);
  const juntos: SugerenciaLugar[] = deNominatim.map((lugar) => {
    // "Avenida Italia 2390, Tres Cruces, Montevideo, Uruguay" (sin el código postal ni el resto)
    const a = lugar.address ?? {};
    const calle = [a.road, a.house_number].filter(Boolean).join(' ');
    const partes = [calle, a.suburb ?? a.neighbourhood, a.city ?? a.town ?? a.village ?? a.state, a.country].filter(Boolean);
    return {
      nombre: lugar.name || calle || lugar.display_name.split(',')[0],
      direccion: partes.length > 1 ? partes.join(', ') : lugar.display_name,
      lat: Number(lugar.lat),
      lng: Number(lugar.lon),
      tipo: tipoDeLugar([lugar.type ?? '']),
    };
  });
  // El mismo lugar en los dos: a menos de 100 m
  for (const lugar of dePhoton) {
    if (!juntos.some((otro) => Math.abs(otro.lat - lugar.lat) < 0.001 && Math.abs(otro.lng - lugar.lng) < 0.001)) juntos.push(lugar);
  }
  return juntos.slice(0, MAXIMO_SUGERENCIAS);
}
