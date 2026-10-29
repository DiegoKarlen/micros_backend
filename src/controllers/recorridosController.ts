import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { Sentido, TipoParada } from '../generated/prisma/enums';
import { resolverCoordenadas } from '../services/ubicacionService';
import { filtroRecorridosVisibles } from '../services/visibilidadService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import {
  diasATexto,
  esquemaDiasSemana,
  esquemaHora,
  esquemaId,
  esquemaLatitud,
  esquemaLongitud,
  horaATexto,
} from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaRecorrido = z.object({
  nombre: z.string().trim().min(2, 'Ingresá el nombre').max(150),
  sentido: z.enum(Sentido),
  destinoId: esquemaId,
  conductorId: esquemaId.nullable().optional(),
  camionetaId: esquemaId.nullable().optional(),
  horaAproximada: esquemaHora,
  diasSemana: esquemaDiasSemana,
  activo: z.boolean().default(true),
});

export const esquemaParada = z.object({
  tipo: z.enum(TipoParada),
  direccion: z.string().trim().min(3, 'Ingresá la dirección').max(255),
  lat: esquemaLatitud.nullable().optional(),
  lng: esquemaLongitud.nullable().optional(),
  horaEstimada: esquemaHora.nullable().optional(),
});

export const esquemaOrdenParadas = z.object({ paradaIds: z.array(esquemaId).min(1) });
export const esquemaParamsParada = z.object({ id: esquemaId, paradaId: esquemaId });

const incluirDetalle = {
  destino: { select: { id: true, nombre: true, tipo: true, direccion: true, lat: true, lng: true } },
  conductor: { select: { id: true, nombre: true, apellido: true } },
  camioneta: { select: { id: true, patente: true, capacidad: true } },
  paradas: { orderBy: { orden: 'asc' as const } },
  pasajeros: {
    where: { activo: true },
    include: { pasajero: { select: { id: true, nombre: true, apellido: true, activo: true } } },
  },
} satisfies Prisma.RecorridoInclude;

type RecorridoDetalle = Prisma.RecorridoGetPayload<{ include: typeof incluirDetalle }>;
type ParadaGuardada = RecorridoDetalle['paradas'][number];

const datosParada = (parada: ParadaGuardada) => ({
  id: parada.id,
  orden: parada.orden,
  tipo: parada.tipo,
  direccion: parada.direccion,
  lat: Number(parada.lat),
  lng: Number(parada.lng),
  horaEstimada: horaATexto(parada.horaEstimada),
});

function datosRecorrido(recorrido: RecorridoDetalle) {
  return {
    id: recorrido.id,
    nombre: recorrido.nombre,
    sentido: recorrido.sentido,
    horaAproximada: horaATexto(recorrido.horaAproximada),
    diasSemana: diasATexto(recorrido.diasSemana),
    activo: recorrido.activo,
    destino: { ...recorrido.destino, lat: Number(recorrido.destino.lat), lng: Number(recorrido.destino.lng) },
    conductor: recorrido.conductor,
    camioneta: recorrido.camioneta,
    paradas: recorrido.paradas.map(datosParada),
    pasajeros: recorrido.pasajeros.map((asignacion) => ({
      asignacionId: asignacion.id,
      paradaId: asignacion.paradaId,
      ...asignacion.pasajero,
    })),
  };
}

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

async function buscarRecorrido(req: Request, id: string) {
  const { usuario, empresa } = contexto(req);
  const recorrido = await obtenerPrisma().recorrido.findFirst({
    where: { AND: [{ id }, filtroRecorridosVisibles(usuario, empresa)] },
    include: incluirDetalle,
  });
  if (!recorrido) throw new ErrorHttp(404, 'Recorrido no encontrado', 'NO_ENCONTRADO');
  return recorrido;
}

// Destino, conductor y camioneta tienen que ser de la misma empresa (y el conductor estar activo).
async function verificarReferencias(empresaId: string, datos: z.infer<typeof esquemaRecorrido>) {
  const prisma = obtenerPrisma();
  const destino = await prisma.destino.findFirst({ where: { id: datos.destinoId, empresaId } });
  if (!destino) throw new ErrorHttp(400, 'El destino no es de esta empresa', 'REFERENCIA_INVALIDA');
  if (datos.camionetaId) {
    const camioneta = await prisma.camioneta.findFirst({ where: { id: datos.camionetaId, empresaId } });
    if (!camioneta) throw new ErrorHttp(400, 'La camioneta no es de esta empresa', 'REFERENCIA_INVALIDA');
  }
  if (datos.conductorId) {
    const membresia = await prisma.membresia.findFirst({
      where: { usuarioId: datos.conductorId, empresaId, rol: 'conductor', activa: true },
    });
    if (!membresia) throw new ErrorHttp(400, 'El conductor no es de esta empresa', 'REFERENCIA_INVALIDA');
  }
  return destino;
}

export async function listarRecorridos(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const busqueda = typeof req.query.busqueda === 'string' ? req.query.busqueda.trim() : '';
  const recorridos = await obtenerPrisma().recorrido.findMany({
    where: {
      AND: [filtroRecorridosVisibles(usuario, empresa), ...(busqueda ? [{ nombre: { contains: busqueda } }] : [])],
    },
    include: {
      destino: { select: { id: true, nombre: true } },
      conductor: { select: { id: true, nombre: true, apellido: true } },
      camioneta: { select: { id: true, patente: true } },
      _count: { select: { paradas: true, pasajeros: { where: { activo: true } } } },
    },
    orderBy: [{ nombre: 'asc' }, { sentido: 'asc' }],
  });
  res.json(
    recorridos.map(({ _count, horaAproximada, diasSemana, ...recorrido }) => ({
      ...recorrido,
      horaAproximada: horaATexto(horaAproximada),
      diasSemana: diasATexto(diasSemana),
      cantidadParadas: _count.paradas,
      cantidadPasajeros: _count.pasajeros,
    })),
  );
}

export async function obtenerRecorrido(req: Request, res: Response) {
  res.json(datosRecorrido(await buscarRecorrido(req, req.params.id as string)));
}

// Al crearlo se agrega el destino como parada: última en la ida, primera en la vuelta.
export async function crearRecorrido(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const datos = req.body as z.infer<typeof esquemaRecorrido>;
  const destino = await verificarReferencias(empresa.id, datos);
  const recorrido = await obtenerPrisma().recorrido.create({
    data: {
      ...datos,
      empresaId: empresa.id,
      paradas: {
        create: { orden: 1, tipo: 'destino', direccion: destino.direccion, lat: destino.lat, lng: destino.lng },
      },
    },
  });
  res.status(201).json(datosRecorrido(await buscarRecorrido(req, recorrido.id)));
}

export async function actualizarRecorrido(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const id = req.params.id as string;
  await buscarRecorrido(req, id);
  const datos = req.body as z.infer<typeof esquemaRecorrido>;
  await verificarReferencias(empresa.id, datos);
  await obtenerPrisma().recorrido.update({ where: { id }, data: datos });
  res.json(datosRecorrido(await buscarRecorrido(req, id)));
}

// Con viajes, mensajes o ausencias registradas no se borra: se desactiva.
export async function eliminarRecorrido(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarRecorrido(req, id);
  const prisma = obtenerPrisma();
  const historial =
    (await prisma.viaje.count({ where: { recorridoId: id } })) +
    (await prisma.mensaje.count({ where: { recorridoId: id } })) +
    (await prisma.ausencia.count({ where: { recorridoId: id } }));
  if (historial > 0) {
    throw new ErrorHttp(409, 'El recorrido tiene viajes registrados; desactivalo en lugar de borrarlo', 'EN_USO');
  }
  await prisma.$transaction([
    prisma.pasajeroRecorrido.deleteMany({ where: { recorridoId: id } }),
    prisma.recorrido.delete({ where: { id } }),
  ]);
  res.status(204).end();
}

// ---------- Paradas ----------

async function paradasDe(recorridoId: string) {
  const paradas = await obtenerPrisma().parada.findMany({ where: { recorridoId }, orderBy: { orden: 'asc' } });
  return paradas.map(datosParada);
}

/**
 * Deja las paradas en el orden indicado (1, 2, 3…). Como (recorrido_id, orden) es único,
 * primero se corren todas a un rango libre y después se numeran.
 */
async function numerar(tx: Prisma.TransactionClient, recorridoId: string, paradaIds: string[]) {
  await tx.parada.updateMany({ where: { recorridoId }, data: { orden: { increment: 10_000 } } });
  for (const [indice, id] of paradaIds.entries()) {
    await tx.parada.update({ where: { id }, data: { orden: indice + 1 } });
  }
}

async function buscarParada(recorridoId: string, paradaId: string) {
  const parada = await obtenerPrisma().parada.findFirst({ where: { id: paradaId, recorridoId } });
  if (!parada) throw new ErrorHttp(404, 'Parada no encontrada', 'NO_ENCONTRADO');
  return parada;
}

export async function agregarParada(req: Request, res: Response) {
  const recorrido = await buscarRecorrido(req, req.params.id as string);
  const { lat, lng, ...datos } = req.body as z.infer<typeof esquemaParada>;
  const coordenadas = await resolverCoordenadas({ direccion: datos.direccion, lat, lng, pais: req.empresaActiva?.pais });
  const ultima = recorrido.paradas.at(-1)?.orden ?? 0;
  await obtenerPrisma().parada.create({
    data: { ...datos, ...coordenadas, recorridoId: recorrido.id, orden: ultima + 1 },
  });
  res.status(201).json(await paradasDe(recorrido.id));
}

export async function actualizarParada(req: Request, res: Response) {
  const { id, paradaId } = req.params as z.infer<typeof esquemaParamsParada>;
  await buscarRecorrido(req, id);
  const actual = await buscarParada(id, paradaId);
  const { lat, lng, ...datos } = req.body as z.infer<typeof esquemaParada>;
  const coordenadas =
    lat == null && lng == null && datos.direccion === actual.direccion
      ? { lat: actual.lat, lng: actual.lng }
      : await resolverCoordenadas({ direccion: datos.direccion, lat, lng, pais: req.empresaActiva?.pais });
  await obtenerPrisma().parada.update({ where: { id: paradaId }, data: { ...datos, ...coordenadas } });
  res.json(await paradasDe(id));
}

export async function eliminarParada(req: Request, res: Response) {
  const { id, paradaId } = req.params as z.infer<typeof esquemaParamsParada>;
  await buscarRecorrido(req, id);
  await buscarParada(id, paradaId);
  const prisma = obtenerPrisma();
  const usos =
    (await prisma.pasajeroRecorrido.count({ where: { paradaId } })) +
    (await prisma.viajePasajero.count({ where: { paradaId } }));
  if (usos > 0) {
    throw new ErrorHttp(409, 'Hay pasajeros asignados a esta parada; cambiales la parada antes de borrarla', 'EN_USO');
  }
  await prisma.$transaction(async (tx) => {
    await tx.parada.delete({ where: { id: paradaId } });
    const restantes = await tx.parada.findMany({ where: { recorridoId: id }, orderBy: { orden: 'asc' } });
    await numerar(tx, id, restantes.map((p) => p.id));
  });
  res.json(await paradasDe(id));
}

// Recibe todas las paradas del recorrido en el orden nuevo.
export async function reordenarParadas(req: Request, res: Response) {
  const recorrido = await buscarRecorrido(req, req.params.id as string);
  const { paradaIds } = req.body as z.infer<typeof esquemaOrdenParadas>;
  const actuales = new Set(recorrido.paradas.map((p) => p.id));
  if (paradaIds.length !== actuales.size || new Set(paradaIds).size !== paradaIds.length || !paradaIds.every((p) => actuales.has(p))) {
    throw new ErrorHttp(400, 'Mandá todas las paradas del recorrido, sin repetir', 'ORDEN_INVALIDO');
  }
  await obtenerPrisma().$transaction((tx) => numerar(tx, recorrido.id, paradaIds));
  res.json(await paradasDe(recorrido.id));
}
