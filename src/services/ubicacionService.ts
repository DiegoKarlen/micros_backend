import { geocodificar } from './geocodificacionService';
import { ErrorHttp } from '../utils/errores';

/**
 * Coordenadas de una dirección: las que mande el cliente (cargadas a mano o marcando
 * en el mapa) o, si no vienen, las de la geocodificación. Si no hay ninguna, 400.
 */
export async function resolverCoordenadas(datos: { direccion: string; lat?: number | null; lng?: number | null; pais?: string }) {
  if (datos.lat != null && datos.lng != null) return { lat: datos.lat, lng: datos.lng };
  const resultado = await geocodificar(datos.direccion, datos.pais);
  if (!resultado) {
    throw new ErrorHttp(
      400,
      'No se pudo ubicar la dirección. Marcala en el mapa o cargá latitud y longitud.',
      'UBICACION_REQUERIDA',
    );
  }
  return { lat: resultado.lat, lng: resultado.lng };
}
