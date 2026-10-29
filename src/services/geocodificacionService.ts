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

async function buscarEnNominatim(direccion: string, pais?: string) {
  const url = new URL('/search', configuracion.NOMINATIM_URL);
  url.searchParams.set('q', direccion);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('accept-language', 'es');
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
  return (await respuesta.json()) as { lat: string; lon: string; display_name: string }[];
}

async function conNominatim(direccion: string, pais?: string): Promise<ResultadoGeocodificacion | null> {
  // Primero en el país de la empresa; si no aparece, en cualquier país
  let resultados = await buscarEnNominatim(direccion, pais);
  if (!resultados.length && pais) resultados = await buscarEnNominatim(direccion);
  const [primero] = resultados;
  if (!primero) return null;
  return { lat: Number(primero.lat), lng: Number(primero.lon), direccion: primero.display_name };
}
