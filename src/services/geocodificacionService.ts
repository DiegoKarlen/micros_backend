import { configuracion } from '../utils/configuracion';
import { registro } from '../utils/registro';

export type ResultadoGeocodificacion = { lat: number; lng: number; direccion: string };

const URL_GEOCODIFICACION = 'https://maps.googleapis.com/maps/api/geocode/json';

export const geocodificacionDisponible = () => Boolean(configuracion.GOOGLE_MAPS_API_KEY);

/**
 * Busca las coordenadas de una dirección con la API de Geocoding de Google.
 * Devuelve null si no hay GOOGLE_MAPS_API_KEY (desarrollo y tests), si no encuentra
 * la dirección o si la API falla: en esos casos lat/lng se cargan a mano o desde el mapa.
 */
export async function geocodificar(direccion: string): Promise<ResultadoGeocodificacion | null> {
  const clave = configuracion.GOOGLE_MAPS_API_KEY;
  if (!clave) return null;

  const url = new URL(URL_GEOCODIFICACION);
  url.searchParams.set('address', direccion);
  url.searchParams.set('key', clave);
  url.searchParams.set('language', 'es');
  url.searchParams.set('region', 'ar');

  try {
    const respuesta = await fetch(url, { signal: AbortSignal.timeout(5000) });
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
  } catch (error) {
    registro.advertencia('Geocodificación falló', { mensaje: error instanceof Error ? error.message : String(error) });
    return null;
  }
}
