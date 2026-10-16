import { configuracion } from './configuracion';

/**
 * Fecha de hoy ("AAAA-MM-DD") en la zona horaria de la operación (por defecto Argentina):
 * a las 22 h en Buenos Aires el servidor en UTC ya está en el día siguiente.
 */
export function hoyEnZona(ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: configuracion.ZONA_HORARIA,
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
