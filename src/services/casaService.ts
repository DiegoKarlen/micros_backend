import type { Prisma } from '../generated/prisma/client';
import { ErrorHttp } from '../utils/errores';

/**
 * La parada de cada chico sale de su casa: quien carga los datos solo dice dónde vive el chico y
 * en qué recorridos va, y las paradas se crean, se comparten y se mueven solas.
 * - En cada recorrido, el chico va a la parada de su casa (en la vuelta, a la de su dirección de
 *   vuelta si tiene). Si ya hay una a menos de MISMO_LUGAR_M (hermanos, vecinos del mismo
 *   edificio), la comparte; si no, se crea en el hueco del recorrido que agrega menos camino (antes
 *   del destino en la ida, después en la vuelta). El orden se puede cambiar a mano después.
 * - Una parada que queda sin chicos se borra si nunca se usó en un viaje (si se usó, queda para
 *   el historial).
 */

type Tx = Prisma.TransactionClient;
type Punto = { lat: number; lng: number };

// Dos puntos a menos de esto son la misma parada
export const MISMO_LUGAR_M = 30;

export function metros(a: Punto, b: Punto) {
  const rad = (g: number) => (g * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

const aPunto = (p: { lat: Prisma.Decimal | number; lng: Prisma.Decimal | number }) => ({ lat: Number(p.lat), lng: Number(p.lng) });

// Índice del hueco que agrega menos camino, sin pasar al otro lado del destino
export function posicionMasCorta(paradas: (Punto & { tipo: string })[], nueva: Punto, sentido: 'ida' | 'vuelta') {
  const destino = paradas.findIndex((p) => p.tipo === 'destino');
  const desde = sentido === 'vuelta' && destino >= 0 ? destino + 1 : 0;
  const hasta = sentido === 'ida' && destino >= 0 ? destino : paradas.length;
  let mejor = hasta;
  let menor = Infinity;
  for (let i = desde; i <= hasta; i++) {
    const antes = paradas[i - 1];
    const despues = i < paradas.length ? paradas[i] : undefined;
    const extra = (antes ? metros(antes, nueva) : 0) + (despues ? metros(nueva, despues) : 0) - (antes && despues ? metros(antes, despues) : 0);
    if (extra < menor) {
      menor = extra;
      mejor = i;
    }
  }
  return mejor;
}

// Vuelve a numerar las paradas de un recorrido en el orden dado (1, 2, 3...)
export async function numerarParadas(tx: Tx, recorridoId: string, paradaIds: string[]) {
  await tx.parada.updateMany({ where: { recorridoId }, data: { orden: { increment: 10_000 } } });
  for (const [indice, id] of paradaIds.entries()) {
    await tx.parada.update({ where: { id }, data: { orden: indice + 1 } });
  }
}

type Chico = {
  direccion: string | null;
  lat: Prisma.Decimal | null;
  lng: Prisma.Decimal | null;
  direccionVuelta: string | null;
  latVuelta: Prisma.Decimal | null;
  lngVuelta: Prisma.Decimal | null;
};

// Dónde se lo levanta o se lo deja en ese sentido (null si no tiene casa cargada)
export function lugarDelChico(chico: Chico, sentido: 'ida' | 'vuelta') {
  if (sentido === 'vuelta' && chico.direccionVuelta && chico.latVuelta != null && chico.lngVuelta != null) {
    return { direccion: chico.direccionVuelta, lat: Number(chico.latVuelta), lng: Number(chico.lngVuelta) };
  }
  if (chico.direccion && chico.lat != null && chico.lng != null) return { direccion: chico.direccion, lat: Number(chico.lat), lng: Number(chico.lng) };
  return null;
}

/** La parada para ese lugar en el recorrido: la que ya está ahí (compartida) o una nueva en el mejor hueco. */
export async function paradaPara(tx: Tx, recorridoId: string, lugar: { direccion: string; lat: number; lng: number }) {
  const recorrido = await tx.recorrido.findUniqueOrThrow({ where: { id: recorridoId }, include: { paradas: { orderBy: { orden: 'asc' } } } });
  const existente = recorrido.paradas.find((p) => p.tipo === 'casa' && metros(aPunto(p), lugar) <= MISMO_LUGAR_M);
  if (existente) return existente.id;

  const paradas = recorrido.paradas.map((p) => ({ ...aPunto(p), id: p.id, tipo: p.tipo }));
  const indice = posicionMasCorta(paradas, lugar, recorrido.sentido);
  const nueva = await tx.parada.create({
    data: { recorridoId, tipo: 'casa', direccion: lugar.direccion, lat: lugar.lat, lng: lugar.lng, orden: 10_000 + paradas.length + 1 },
  });
  const ids = paradas.map((p) => p.id);
  ids.splice(indice, 0, nueva.id);
  await numerarParadas(tx, recorridoId, ids);
  return nueva.id;
}

// Borra la parada si quedó sin nadie y nunca se usó en un viaje; renumera el recorrido
export async function limpiarParada(tx: Tx, paradaId: string) {
  const parada = await tx.parada.findUnique({ where: { id: paradaId } });
  if (!parada || parada.tipo !== 'casa') return;
  const usos = (await tx.pasajeroRecorrido.count({ where: { paradaId } })) + (await tx.viajePasajero.count({ where: { paradaId } }));
  if (usos > 0) return;
  await tx.parada.delete({ where: { id: paradaId } });
  const quedan = await tx.parada.findMany({ where: { recorridoId: parada.recorridoId }, orderBy: { orden: 'asc' }, select: { id: true } });
  await numerarParadas(tx, parada.recorridoId, quedan.map((p) => p.id));
}

/**
 * Pone al chico en estos recorridos (y lo saca de los que ya no están): en cada uno, en la parada
 * de su casa. Sin casa cargada no se puede (`400 CASA_REQUERIDA`).
 */
export async function fijarRecorridos(tx: Tx, pasajeroId: string, recorridoIds: string[]) {
  const chico = await tx.pasajero.findUniqueOrThrow({ where: { id: pasajeroId }, include: { recorridos: { where: { activo: true } } } });
  const hoy = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

  for (const asignacion of chico.recorridos.filter((a) => !recorridoIds.includes(a.recorridoId))) {
    // Se cierra (no se borra): los viajes ya hechos la referencian
    await tx.pasajeroRecorrido.update({ where: { id: asignacion.id }, data: { activo: false, hasta: hoy } });
    if ((await tx.viajePasajero.count({ where: { paradaId: asignacion.paradaId } })) === 0) {
      await tx.pasajeroRecorrido.delete({ where: { id: asignacion.id } });
      await limpiarParada(tx, asignacion.paradaId);
    }
  }

  const nuevos = recorridoIds.filter((id) => !chico.recorridos.some((a) => a.recorridoId === id));
  for (const recorridoId of nuevos) {
    const recorrido = await tx.recorrido.findUniqueOrThrow({ where: { id: recorridoId }, select: { sentido: true } });
    const lugar = lugarDelChico(chico, recorrido.sentido);
    if (!lugar) throw new ErrorHttp(400, 'Cargá la casa del chico antes de sumarlo a un recorrido', 'CASA_REQUERIDA');
    const paradaId = await paradaPara(tx, recorridoId, lugar);
    await tx.pasajeroRecorrido.create({ data: { pasajeroId, recorridoId, paradaId } });
  }
}

/**
 * Después de cambiar la casa (o la dirección de vuelta) del chico: en cada recorrido en que va,
 * si su parada ya no está en ese lugar, pasa a la del lugar nuevo y la vieja se limpia si quedó vacía.
 */
export async function moverACasa(tx: Tx, pasajeroId: string) {
  const chico = await tx.pasajero.findUniqueOrThrow({
    where: { id: pasajeroId },
    include: { recorridos: { where: { activo: true }, include: { parada: true, recorrido: { select: { sentido: true } } } } },
  });
  for (const asignacion of chico.recorridos) {
    const lugar = lugarDelChico(chico, asignacion.recorrido.sentido);
    if (!lugar || metros(aPunto(asignacion.parada), lugar) <= MISMO_LUGAR_M) continue;
    const vieja = asignacion.paradaId;
    // Si en la parada vieja no queda nadie más, se mueve ella misma (conserva su lugar en el orden)
    const otros = await tx.pasajeroRecorrido.count({ where: { paradaId: vieja, activo: true, id: { not: asignacion.id } } });
    const enUso = await tx.viajePasajero.count({ where: { paradaId: vieja } });
    if (!otros && !enUso) {
      await tx.parada.update({ where: { id: vieja }, data: { direccion: lugar.direccion, lat: lugar.lat, lng: lugar.lng } });
      continue;
    }
    const paradaId = await paradaPara(tx, asignacion.recorridoId, lugar);
    await tx.pasajeroRecorrido.update({ where: { id: asignacion.id }, data: { paradaId } });
    await limpiarParada(tx, vieja);
  }
}
