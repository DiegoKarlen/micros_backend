import type { Request, Response } from 'express';
import { z } from 'zod';
import { diasATexto, horaATexto } from '../utils/esquemas';
import { noAutenticado } from '../utils/errores';
import { diaIso, hoyEnZona } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';
import { detalleViaje, incluirViaje } from '../services/viajesService';

/**
 * Vistas para la app del celular. Cada una devuelve solo lo que ese rol tiene que ver:
 * el padre, sus hijos y la parada de cada uno (nunca las de otros chicos); el conductor,
 * sus recorridos del día con las paradas y los pasajeros.
 */

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

const coordenada = (valor: unknown) => Number(valor);

// Padre: sus hijos en la empresa activa, cada uno con sus recorridos activos y SU parada.
export async function misHijos(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const hijos = await obtenerPrisma().pasajero.findMany({
    where: { empresaId: empresa.id, activo: true, padres: { some: { padreId: usuario.id } } },
    include: {
      recorridos: {
        where: { activo: true, recorrido: { activo: true } },
        include: {
          parada: true,
          recorrido: {
            include: {
              destino: { select: { nombre: true, direccion: true, lat: true, lng: true } },
              conductor: { select: { nombre: true, apellido: true, telefono: true } },
              camioneta: { select: { patente: true, marcaModelo: true } },
            },
          },
        },
      },
    },
    orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
  });

  res.json(
    hijos.map((hijo) => ({
      id: hijo.id,
      nombre: hijo.nombre,
      apellido: hijo.apellido,
      recorridos: hijo.recorridos
        .map(({ recorrido, parada }) => ({
          id: recorrido.id,
          nombre: recorrido.nombre,
          sentido: recorrido.sentido,
          horaAproximada: horaATexto(recorrido.horaAproximada),
          diasSemana: diasATexto(recorrido.diasSemana),
          destino: {
            nombre: recorrido.destino.nombre,
            direccion: recorrido.destino.direccion,
            lat: coordenada(recorrido.destino.lat),
            lng: coordenada(recorrido.destino.lng),
          },
          conductor: recorrido.conductor,
          camioneta: recorrido.camioneta,
          parada: {
            orden: parada.orden,
            direccion: parada.direccion,
            horaEstimada: horaATexto(parada.horaEstimada),
            lat: coordenada(parada.lat),
            lng: coordenada(parada.lng),
          },
        }))
        .sort((a, b) => (a.horaAproximada ?? '').localeCompare(b.horaAproximada ?? '')),
    })),
  );
}

export const esquemaRecorridosDelDia = z.object({
  fecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)')
    .optional(),
});

/**
 * Conductor: sus recorridos activos que se hacen ese día (por defecto hoy), con las paradas
 * en orden y los pasajeros de cada una. Marca ausentes a los que tienen una ausencia ese día.
 */
export async function recorridosDelDia(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { fecha = hoyEnZona(new Date(), empresa.zonaHoraria) } = esquemaRecorridosDelDia.parse(req.query);
  const dia = diaIso(fecha);
  const fechaDb = new Date(`${fecha}T00:00:00Z`);

  const recorridos = await obtenerPrisma().recorrido.findMany({
    where: { empresaId: empresa.id, conductorId: usuario.id, activo: true },
    include: {
      destino: { select: { nombre: true, direccion: true } },
      camioneta: { select: { patente: true, capacidad: true } },
      // El viaje de ese día: el que está en curso o el último que se hizo
      viajes: { where: { fecha: fechaDb }, orderBy: { iniciadoEn: 'desc' }, select: { id: true, estado: true, iniciadoEn: true } },
      paradas: {
        orderBy: { orden: 'asc' },
        include: {
          pasajeros: {
            where: { activo: true, pasajero: { activo: true } },
            include: {
              pasajero: {
                include: {
                  padres: { include: { padre: { select: { nombre: true, apellido: true, telefono: true } } } },
                  ausencias: { where: { fecha: fechaDb } },
                },
              },
            },
          },
        },
      },
    },
    orderBy: { horaAproximada: 'asc' },
  });

  const delDia = recorridos.filter((r) => diasATexto(r.diasSemana).includes(dia));

  res.json({
    fecha,
    recorridos: delDia.map((recorrido) => ({
      id: recorrido.id,
      nombre: recorrido.nombre,
      sentido: recorrido.sentido,
      horaAproximada: horaATexto(recorrido.horaAproximada),
      destino: recorrido.destino,
      camioneta: recorrido.camioneta,
      viaje: recorrido.viajes.find((v) => v.estado === 'en_curso') ?? recorrido.viajes[0] ?? null,
      cantidadPasajeros: recorrido.paradas.reduce((total, p) => total + p.pasajeros.length, 0),
      paradas: recorrido.paradas.map((parada) => ({
        id: parada.id,
        orden: parada.orden,
        tipo: parada.tipo,
        direccion: parada.direccion,
        horaEstimada: horaATexto(parada.horaEstimada),
        lat: coordenada(parada.lat),
        lng: coordenada(parada.lng),
        pasajeros: parada.pasajeros.map(({ pasajero }) => ({
          id: pasajero.id,
          nombre: pasajero.nombre,
          apellido: pasajero.apellido,
          observaciones: pasajero.observaciones,
          ausente: pasajero.ausencias.some((a) => a.recorridoId === null || a.recorridoId === recorrido.id),
          padres: pasajero.padres.map((v) => ({ ...v.padre, parentesco: v.parentesco })),
        })),
      })),
    })),
  });
}

/**
 * Padre: los viajes en curso en los que va alguno de sus hijos, con el recorrido completo
 * (paradas sin dirección, la suya marcada), sus hijos y la posición actual.
 */
export async function viajesEnCursoDelPadre(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const viajes = await obtenerPrisma().viaje.findMany({
    where: {
      estado: 'en_curso',
      recorrido: { empresaId: empresa.id },
      pasajeros: { some: { pasajero: { activo: true, padres: { some: { padreId: usuario.id } } } } },
    },
    include: incluirViaje,
    orderBy: { iniciadoEn: 'asc' },
  });
  res.json(await Promise.all(viajes.map((viaje) => detalleViaje(viaje, 'padre', usuario.id))));
}
