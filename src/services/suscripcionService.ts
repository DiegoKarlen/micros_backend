import type { FranjaPrecio } from '../generated/prisma/client';
import { obtenerPrisma } from '../utils/prisma';

/**
 * La suscripción de cada mes se cobra según los pasajeros activos al cierre del mes.
 * Mientras el mes está abierto se muestra el valor "al momento": pasajeros activos hoy
 * y la franja vigente hoy para esa cantidad.
 */

export const contarPasajerosActivos = (empresaId: string) =>
  obtenerPrisma().pasajero.count({ where: { empresaId, activo: true } });

export async function franjaVigente(pasajeros: number, fecha = new Date()): Promise<FranjaPrecio | null> {
  return obtenerPrisma().franjaPrecio.findFirst({
    where: {
      desdePasajeros: { lte: pasajeros },
      OR: [{ hastaPasajeros: null }, { hastaPasajeros: { gte: pasajeros } }],
      vigenteDesde: { lte: fecha },
      AND: [{ OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: fecha } }] }],
    },
    orderBy: { vigenteDesde: 'desc' },
  });
}

export const periodoActual = (fecha = new Date()) => fecha.toISOString().slice(0, 7);

export async function estadoActual(empresaId: string) {
  const pasajerosActivos = await contarPasajerosActivos(empresaId);
  const franja = await franjaVigente(pasajerosActivos);
  return {
    pasajerosActivos,
    franja: franja && {
      id: franja.id,
      desdePasajeros: franja.desdePasajeros,
      hastaPasajeros: franja.hastaPasajeros,
      precioMensual: franja.precioMensual.toString(),
      moneda: franja.moneda,
    },
    monto: franja ? franja.precioMensual.toString() : null,
  };
}
