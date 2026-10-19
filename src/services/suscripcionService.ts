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

// Mes anterior al de una fecha "AAAA-MM-DD" (o "AAAA-MM"): "2026-11-03" → "2026-10"
export function periodoAnterior(fecha: string) {
  const [anio, mes] = fecha.split('-').map(Number);
  return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`;
}

// Último día del periodo, a medianoche UTC (como las fechas DATE de Prisma)
export function ultimoDiaDe(periodo: string) {
  const [anio, mes] = periodo.split('-').map(Number);
  return new Date(Date.UTC(anio, mes, 0));
}

export type ResultadoCierre = {
  periodo: string;
  registrados: { empresaId: string; pasajerosActivos: number; monto: string }[];
  yaCerrados: number;
  sinFranja: { empresaId: string; pasajerosActivos: number }[];
};

/**
 * Cierre de un mes: registra en `periodo_suscripcion`, para cada empresa que no está de baja
 * y todavía no tiene el periodo, los pasajeros activos (al momento del cierre, que corre
 * apenas termina el mes), la franja vigente el último día del mes y el monto. Lo ya
 * registrado (por ejemplo, marcado pagado a mano) no se toca. Una empresa sin franja que
 * la cubra queda sin registrar y se informa.
 */
export async function cerrarPeriodo(periodo: string): Promise<ResultadoCierre> {
  const prisma = obtenerPrisma();
  const empresas = await prisma.empresa.findMany({
    where: { estado: { not: 'baja' }, creadaEn: { lte: new Date(ultimoDiaDe(periodo).getTime() + 24 * 60 * 60 * 1000) } },
    select: { id: true, periodosSuscripcion: { where: { periodo }, select: { id: true } } },
  });
  const resultado: ResultadoCierre = { periodo, registrados: [], yaCerrados: 0, sinFranja: [] };
  for (const empresa of empresas) {
    if (empresa.periodosSuscripcion.length) {
      resultado.yaCerrados += 1;
      continue;
    }
    const pasajerosActivos = await contarPasajerosActivos(empresa.id);
    const franja = await franjaVigente(pasajerosActivos, ultimoDiaDe(periodo));
    if (!franja) {
      resultado.sinFranja.push({ empresaId: empresa.id, pasajerosActivos });
      continue;
    }
    await prisma.periodoSuscripcion.upsert({
      where: { empresaId_periodo: { empresaId: empresa.id, periodo } },
      update: {},
      create: { empresaId: empresa.id, periodo, pasajerosActivos, franjaId: franja.id, monto: franja.precioMensual },
    });
    resultado.registrados.push({ empresaId: empresa.id, pasajerosActivos, monto: franja.precioMensual.toString() });
  }
  return resultado;
}
