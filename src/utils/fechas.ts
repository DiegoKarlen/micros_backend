import { configuracion } from './configuracion';

/**
 * Fecha de hoy ("AAAA-MM-DD") en una zona horaria: la de cada empresa (`empresaActiva.zonaHoraria`)
 * o, para tareas globales, la de ZONA_HORARIA. A las 22 h en Montevideo el servidor en UTC ya
 * está en el día siguiente.
 */
export function hoyEnZona(ahora = new Date(), zona = configuracion.ZONA_HORARIA): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
}

// Día ISO (1 = lunes … 7 = domingo) de una fecha "AAAA-MM-DD"
export function diaIso(fecha: string): number {
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return dia === 0 ? 7 : dia;
}

// ¿Es una zona horaria IANA válida? ("America/Montevideo")
export function esZonaHoraria(zona: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}
