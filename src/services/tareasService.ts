import { hoyEnZona } from '../utils/fechas';
import { registro } from '../utils/registro';
import { limpiar } from './limpiezaService';
import { cerrarPeriodo, periodoAnterior } from './suscripcionService';

/**
 * Tareas automáticas del servidor: al arrancar y después cada 6 horas.
 * - Limpieza de 30 días (ver limpiezaService).
 * - Cierre de la suscripción del mes anterior: si alguna empresa no lo tiene registrado,
 *   se registra (las que ya lo tienen no se tocan, así que correrlo varias veces no cambia nada).
 */
const CADA_HORAS = 6;

export async function correrTareas(ahora = new Date()) {
  const limpieza = await limpiar(ahora).catch((error: Error) => registro.error('Falló la limpieza', { error: error.message }));
  const cierre = await cerrarPeriodo(periodoAnterior(hoyEnZona(ahora))).catch((error: Error) =>
    registro.error('Falló el cierre del mes', { error: error.message }),
  );
  if (cierre && (cierre.registrados.length || cierre.sinFranja.length)) {
    registro.info('Cierre de suscripciones', {
      periodo: cierre.periodo,
      registrados: cierre.registrados.length,
      sinFranja: cierre.sinFranja,
    });
  }
  return { limpieza, cierre };
}

export function programarTareas() {
  void correrTareas();
  return setInterval(() => void correrTareas(), CADA_HORAS * 60 * 60 * 1000).unref();
}
