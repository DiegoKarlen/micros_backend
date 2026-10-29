import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { avisarMarca, avisarViaje, revisarLlegando } from '../services/avisosService';
import {
  buscarViaje,
  detalleViaje,
  incluirViaje,
  posicionActual,
  viajeDelConductor,
  vistaDelUsuario,
  type ViajeCompleto,
} from '../services/viajesService';
import { filtroViajesVisibles } from '../services/visibilidadService';
import { emitirCambioViaje, emitirPosicion, guardarUltimaPosicion, olvidarPosicion } from '../tiempoReal/emisor';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { diasATexto, esquemaId, esquemaLatitud, esquemaLongitud } from '../utils/esquemas';
import { diaIso, hoyEnZona } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';
import { registro } from '../utils/registro';

// Un aviso que falla no hace fallar la acción del conductor
const sinFallar = (promesa: Promise<unknown>) =>
  promesa.catch((error: Error) => registro.error('No se pudieron mandar los avisos', { error: error.message }));

/**
 * Viaje en vivo. El conductor inicia el viaje de uno de sus recorridos del día, marca a los
 * pasajeros, manda posiciones cada pocos segundos y lo termina. Cada cambio sale por Socket.IO
 * a la sala del viaje y a la de la empresa (ver src/tiempoReal).
 */

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

const noEncontrado = () => new ErrorHttp(404, 'Viaje no encontrado', 'NO_ENCONTRADO');

// Viajes de la empresa activa; un padre ve solo aquellos en los que van sus hijos.
export async function listarViajes(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const viajes = await obtenerPrisma().viaje.findMany({
    where: filtroViajesVisibles(usuario, empresa),
    select: { id: true, recorridoId: true, fecha: true, estado: true, iniciadoEn: true, finalizadoEn: true },
    orderBy: { iniciadoEn: 'desc' },
    take: 100,
  });
  res.json(viajes);
}

export const esquemaIniciarViaje = z.object({ recorridoId: esquemaId });

/**
 * Inicia el viaje de hoy de un recorrido del conductor: copia conductor y camioneta, arma la
 * lista con los pasajeros activos (cada uno en su parada) y marca `no_viaja` a los que tienen
 * ausencia hoy. Un recorrido tiene como mucho un viaje en curso.
 */
export async function iniciarViaje(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { recorridoId } = req.body as z.infer<typeof esquemaIniciarViaje>;
  const hoy = hoyEnZona(new Date(), empresa.zonaHoraria);
  const fecha = new Date(`${hoy}T00:00:00Z`);
  const prisma = obtenerPrisma();

  const viajeId = await prisma.$transaction(async (tx) => {
    // Bloquea el recorrido: dos "Iniciar viaje" a la vez no crean dos viajes en curso
    await tx.$queryRaw`SELECT id FROM recorrido WHERE id = ${recorridoId} FOR UPDATE`;
    const recorrido = await tx.recorrido.findFirst({
      where: { id: recorridoId, empresaId: empresa.id, conductorId: usuario.id, activo: true },
      include: {
        pasajeros: { where: { activo: true, pasajero: { activo: true } }, select: { pasajeroId: true, paradaId: true } },
      },
    });
    if (!recorrido) throw new ErrorHttp(404, 'Recorrido no encontrado', 'NO_ENCONTRADO');
    if (!diasATexto(recorrido.diasSemana).includes(diaIso(hoy))) {
      throw new ErrorHttp(409, 'Este recorrido no se hace hoy', 'RECORRIDO_NO_ES_HOY');
    }
    const enCurso = await tx.viaje.findFirst({ where: { recorridoId, estado: 'en_curso' }, select: { id: true } });
    if (enCurso) throw new ErrorHttp(409, 'Este recorrido ya tiene un viaje en curso', 'VIAJE_EN_CURSO');

    const ausentes = await tx.ausencia.findMany({
      where: { fecha, pasajeroId: { in: recorrido.pasajeros.map((p) => p.pasajeroId) }, OR: [{ recorridoId }, { recorridoId: null }] },
      select: { pasajeroId: true },
    });
    const idsAusentes = new Set(ausentes.map((a) => a.pasajeroId));
    // Un pasajero asignado dos veces al mismo recorrido viaja una sola vez
    const asignaciones = [...new Map(recorrido.pasajeros.map((p) => [p.pasajeroId, p])).values()];

    const viaje = await tx.viaje.create({
      data: {
        recorridoId,
        conductorId: usuario.id,
        camionetaId: recorrido.camionetaId,
        fecha,
        pasajeros: {
          create: asignaciones.map((p) => ({
            pasajeroId: p.pasajeroId,
            paradaId: p.paradaId,
            estado: idsAusentes.has(p.pasajeroId) ? 'no_viaja' : 'pendiente',
          })),
        },
      },
    });
    return viaje.id;
  });

  const viaje = (await buscarViaje(viajeId)) as ViajeCompleto;
  emitirCambioViaje(viaje.id, empresa.id, { estado: viaje.estado, recorridoId });
  await sinFallar(avisarViaje(viaje, 'viaje_iniciado'));
  res.status(201).json(await detalleViaje(viaje, 'completa', usuario.id));
}

// Detalle del viaje: completo para la empresa y el conductor; para un padre, sin direcciones y solo sus hijos.
export async function obtenerViaje(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const viaje = await buscarViaje(String(req.params.id));
  if (!viaje || viaje.recorrido.empresaId !== empresa.id) throw noEncontrado();
  const vista = vistaDelUsuario(usuario, viaje);
  if (!vista) throw noEncontrado();
  res.json(await detalleViaje(viaje, vista, usuario.id));
}

// Resumen para los listados de viajes en curso (web "En vivo")
async function resumenViaje(viaje: ViajeCompleto & { recorrido: { empresa?: { id: string; razonSocial: string } } }) {
  const cuenta = (estado: string) => viaje.pasajeros.filter((p) => p.estado === estado).length;
  return {
    id: viaje.id,
    estado: viaje.estado,
    iniciadoEn: viaje.iniciadoEn,
    llegadaDestinoEn: viaje.llegadaDestinoEn,
    empresa: viaje.recorrido.empresa,
    recorrido: {
      id: viaje.recorrido.id,
      nombre: viaje.recorrido.nombre,
      sentido: viaje.recorrido.sentido,
      destino: viaje.recorrido.destino.nombre,
    },
    conductor: viaje.conductor,
    camioneta: viaje.camioneta,
    pasajeros: {
      total: viaje.pasajeros.length,
      pendiente: cuenta('pendiente'),
      subio: cuenta('subio'),
      bajo: cuenta('bajo'),
      noEstaba: cuenta('no_estaba'),
      noViaja: cuenta('no_viaja'),
    },
    posicion: await posicionActual(viaje.id),
  };
}

async function viajesEnCurso(where: Prisma.ViajeWhereInput) {
  const viajes = await obtenerPrisma().viaje.findMany({
    where: { ...where, estado: 'en_curso' },
    include: {
      ...incluirViaje,
      recorrido: { include: { ...incluirViaje.recorrido.include, empresa: { select: { id: true, razonSocial: true } } } },
    },
    orderBy: { iniciadoEn: 'asc' },
  });
  return Promise.all(viajes.map(resumenViaje));
}

// Empresa: sus viajes en curso
export async function listarViajesEnCurso(req: Request, res: Response) {
  const { empresa } = contexto(req);
  res.json(await viajesEnCurso({ recorrido: { empresaId: empresa.id } }));
}

// Admin del sistema: los viajes en curso de todas las empresas
export async function listarViajesEnCursoTodas(_req: Request, res: Response) {
  res.json(await viajesEnCurso({}));
}

// Conductor: el viaje tiene que ser suyo, de la empresa activa y estar en curso
async function viajeParaConductor(req: Request, opciones?: { enCurso?: boolean }) {
  const { usuario, empresa } = contexto(req);
  const viaje = await viajeDelConductor(usuario, String(req.params.id), opciones);
  if (viaje.recorrido.empresaId !== empresa.id) throw noEncontrado();
  return { usuario, empresa, viaje };
}

async function responderDetalle(res: Response, viajeId: string, usuarioId: string) {
  res.json(await detalleViaje((await buscarViaje(viajeId)) as ViajeCompleto, 'completa', usuarioId));
}

// Llegó al destino: queda registrado una vez; el viaje sigue en curso hasta terminarlo
export async function marcarLlegada(req: Request, res: Response) {
  const { usuario, empresa, viaje } = await viajeParaConductor(req);
  if (!viaje.llegadaDestinoEn) {
    const llegadaDestinoEn = new Date();
    await obtenerPrisma().viaje.update({ where: { id: viaje.id }, data: { llegadaDestinoEn } });
    emitirCambioViaje(viaje.id, empresa.id, { estado: 'en_curso', llegadaDestinoEn });
    await sinFallar(avisarViaje(viaje, 'llego_destino'));
  }
  await responderDetalle(res, viaje.id, usuario.id);
}

async function cerrarViaje(req: Request, res: Response, estado: 'finalizado' | 'cancelado') {
  const { usuario, empresa, viaje } = await viajeParaConductor(req);
  await obtenerPrisma().viaje.update({ where: { id: viaje.id }, data: { estado, finalizadoEn: new Date() } });
  olvidarPosicion(viaje.id);
  emitirCambioViaje(viaje.id, empresa.id, { estado });
  await responderDetalle(res, viaje.id, usuario.id);
}

export const terminarViaje = (req: Request, res: Response) => cerrarViaje(req, res, 'finalizado');
export const cancelarViaje = (req: Request, res: Response) => cerrarViaje(req, res, 'cancelado');

export const esquemaParamsPasajeroViaje = z.object({ id: esquemaId, pasajeroId: esquemaId });
export const esquemaMarcarPasajero = z.object({ estado: z.enum(['subio', 'no_estaba', 'bajo']) });

// Marca a un pasajero: subió, no estaba o bajó (con la hora)
export async function marcarPasajero(req: Request, res: Response) {
  const { usuario, empresa, viaje } = await viajeParaConductor(req);
  const { estado } = req.body as z.infer<typeof esquemaMarcarPasajero>;
  const pasajeroId = String(req.params.pasajeroId);
  if (!viaje.pasajeros.some((p) => p.pasajeroId === pasajeroId)) {
    throw new ErrorHttp(404, 'El pasajero no está en este viaje', 'NO_ENCONTRADO');
  }
  const marcadoEn = new Date();
  await obtenerPrisma().viajePasajero.update({
    where: { viajeId_pasajeroId: { viajeId: viaje.id, pasajeroId } },
    data: { estado, marcadoEn },
  });
  emitirCambioViaje(viaje.id, empresa.id, { pasajeroId, estadoPasajero: estado, marcadoEn });
  // Un segundo toque en el mismo botón no repite el aviso
  const anterior = viaje.pasajeros.find((p) => p.pasajeroId === pasajeroId)?.estado;
  if (anterior !== estado) await sinFallar(avisarMarca(viaje, pasajeroId, estado));
  await responderDetalle(res, viaje.id, usuario.id);
}

export const esquemaUbicaciones = z.object({
  puntos: z
    .array(
      z.object({
        lat: esquemaLatitud,
        lng: esquemaLongitud,
        velocidad: z.coerce.number().min(0).max(9999).nullish(),
        rumbo: z.coerce.number().min(0).max(360).nullish(),
        registradaEn: z.coerce.date(),
      }),
    )
    .min(1)
    .max(500),
});

/**
 * Lote de posiciones (la app manda cada 5–10 s, y al recuperar la señal lo que quedó en cola).
 * Se guardan todas; la más nueva queda en memoria y sale por Socket.IO. Un viaje ya
 * terminado acepta los puntos atrasados de la cola, pero no los reenvía.
 */
export async function recibirUbicaciones(req: Request, res: Response) {
  const { empresa, viaje } = await viajeParaConductor(req, { enCurso: false });
  if (viaje.estado === 'cancelado') throw new ErrorHttp(409, 'El viaje fue cancelado', 'VIAJE_TERMINADO');
  const { puntos } = req.body as z.infer<typeof esquemaUbicaciones>;

  await obtenerPrisma().ubicacion.createMany({
    data: puntos.map((p) => ({
      viajeId: viaje.id,
      lat: p.lat.toFixed(7),
      lng: p.lng.toFixed(7),
      velocidad: p.velocidad == null ? null : p.velocidad.toFixed(2),
      rumbo: p.rumbo == null ? null : Math.round(p.rumbo),
      registradaEn: p.registradaEn,
    })),
  });

  if (viaje.estado === 'en_curso') {
    const masNuevo = puntos.reduce((a, b) => (b.registradaEn > a.registradaEn ? b : a));
    const posicion = guardarUltimaPosicion(viaje.id, {
      lat: masNuevo.lat,
      lng: masNuevo.lng,
      velocidad: masNuevo.velocidad ?? null,
      rumbo: masNuevo.rumbo == null ? null : Math.round(masNuevo.rumbo),
      registradaEn: masNuevo.registradaEn.toISOString(),
    });
    emitirPosicion(viaje.id, empresa.id, posicion);
    await sinFallar(revisarLlegando(viaje, posicion));
  }
  res.json({ guardadas: puntos.length });
}
