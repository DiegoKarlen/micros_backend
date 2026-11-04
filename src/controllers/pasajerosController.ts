import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { fijarRecorridos, moverACasa } from '../services/casaService';
import { filtroPasajerosVisibles, filtroRecorridosVisibles, gestionaEmpresa } from '../services/visibilidadService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaFecha, esquemaId, esquemaLatitud, esquemaLongitud, esquemaTextoOpcional, fechaATexto } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

const esquemaAsignacion = z.object({
  recorridoId: esquemaId,
  paradaId: esquemaId,
  desde: esquemaFecha.nullable().optional(),
});

// Un lugar con su dirección y su punto en el mapa
const esquemaLugar = z.object({
  direccion: z.string().trim().min(3, 'Ingresá la dirección').max(255),
  lat: esquemaLatitud,
  lng: esquemaLongitud,
});

const camposPasajero = {
  nombre: z.string().trim().min(1, 'Ingresá el nombre').max(100),
  apellido: z.string().trim().max(100).default(''),
  fechaNacimiento: esquemaFecha.nullable().optional(),
  observaciones: esquemaTextoOpcional(2000),
  // Su casa (de acá salen sus paradas) y, si en la vuelta se lo deja en otro lado, esa dirección
  casa: esquemaLugar.nullable().optional(),
  casaVuelta: esquemaLugar.nullable().optional(),
};

// Al crear se lo puede sumar a recorridos (con su casa) o, como antes, asignar a una parada;
// para el conductor es obligatorio (y a uno suyo).
export const esquemaCrearPasajero = z.object({
  ...camposPasajero,
  asignacion: esquemaAsignacion.optional(),
  recorridoIds: z.array(esquemaId).max(20).optional(),
});
export const esquemaActualizarPasajero = z.object({ ...camposPasajero, activo: z.boolean().default(true) });
export const esquemaFijarRecorridos = z.object({ recorridoIds: z.array(esquemaId).max(20) });

// casa / casaVuelta del body → columnas (undefined: no se toca; null: se borra)
function columnasDeCasa(datos: { casa?: z.infer<typeof esquemaLugar> | null; casaVuelta?: z.infer<typeof esquemaLugar> | null }) {
  return {
    ...(datos.casa !== undefined
      ? { direccion: datos.casa?.direccion ?? null, lat: datos.casa?.lat ?? null, lng: datos.casa?.lng ?? null }
      : {}),
    ...(datos.casaVuelta !== undefined
      ? { direccionVuelta: datos.casaVuelta?.direccion ?? null, latVuelta: datos.casaVuelta?.lat ?? null, lngVuelta: datos.casaVuelta?.lng ?? null }
      : {}),
  };
}
export const esquemaListarPasajeros = z.object({
  busqueda: z.string().trim().max(100).optional(),
  recorridoId: esquemaId.optional(),
  activo: z.enum(['true', 'false']).optional(),
});
export const esquemaVincularPadre = z.object({ padreId: esquemaId, parentesco: esquemaTextoOpcional(50) });
export const esquemaParamsPadre = z.object({ id: esquemaId, padreId: esquemaId });
export { esquemaAsignacion };
export const esquemaActualizarAsignacion = z.object({
  paradaId: esquemaId,
  activo: z.boolean().default(true),
  desde: esquemaFecha.nullable().optional(),
  hasta: esquemaFecha.nullable().optional(),
});
export const esquemaParamsAsignacion = z.object({ id: esquemaId, asignacionId: esquemaId });

const incluirDetalle = {
  // La familia que todavía no entró: invitaciones de padre pendientes para este chico
  invitaciones: { where: { rol: 'padre' as const, aceptadaEn: null }, orderBy: { creadaEn: 'asc' as const } },
  padres: {
    include: { padre: { select: { id: true, nombre: true, apellido: true, email: true, telefono: true } } },
  },
  recorridos: {
    include: {
      recorrido: { select: { id: true, nombre: true, sentido: true } },
      parada: { select: { id: true, orden: true, direccion: true } },
    },
    orderBy: { recorrido: { nombre: 'asc' as const } },
  },
} satisfies Prisma.PasajeroInclude;

type PasajeroDetalle = Prisma.PasajeroGetPayload<{ include: typeof incluirDetalle }>;

const datosPasajero = (pasajero: PasajeroDetalle) => ({
  id: pasajero.id,
  nombre: pasajero.nombre,
  apellido: pasajero.apellido,
  fechaNacimiento: fechaATexto(pasajero.fechaNacimiento),
  observaciones: pasajero.observaciones,
  activo: pasajero.activo,
  casa: pasajero.direccion && pasajero.lat != null && pasajero.lng != null ? { direccion: pasajero.direccion, lat: Number(pasajero.lat), lng: Number(pasajero.lng) } : null,
  casaVuelta:
    pasajero.direccionVuelta && pasajero.latVuelta != null && pasajero.lngVuelta != null
      ? { direccion: pasajero.direccionVuelta, lat: Number(pasajero.latVuelta), lng: Number(pasajero.lngVuelta) }
      : null,
  padres: pasajero.padres.map((v) => ({ ...v.padre, parentesco: v.parentesco })),
  familiaPendiente: pasajero.invitaciones.map((i) => ({
    invitacionId: i.id,
    nombre: i.nombre,
    telefono: i.telefono,
    email: i.email,
    parentesco: i.parentesco,
    vencida: i.venceEn <= new Date(),
  })),
  recorridos: pasajero.recorridos.map((a) => ({
    asignacionId: a.id,
    activo: a.activo,
    desde: fechaATexto(a.desde),
    hasta: fechaATexto(a.hasta),
    recorrido: a.recorrido,
    parada: a.parada,
  })),
});

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

async function buscarPasajero(req: Request, id: string) {
  const { usuario, empresa } = contexto(req);
  const pasajero = await obtenerPrisma().pasajero.findFirst({
    where: { AND: [{ id }, filtroPasajerosVisibles(usuario, empresa)] },
    include: incluirDetalle,
  });
  if (!pasajero) throw new ErrorHttp(404, 'Pasajero no encontrado', 'NO_ENCONTRADO');
  return pasajero;
}

// El recorrido tiene que ser visible para quien asigna (el conductor, solo los suyos) y la parada de ese recorrido.
async function verificarAsignacion(req: Request, recorridoId: string, paradaId: string) {
  const { usuario, empresa } = contexto(req);
  const prisma = obtenerPrisma();
  const recorrido = await prisma.recorrido.findFirst({
    where: { AND: [{ id: recorridoId }, filtroRecorridosVisibles(usuario, empresa)] },
  });
  if (!recorrido) throw new ErrorHttp(404, 'Recorrido no encontrado', 'NO_ENCONTRADO');
  const parada = await prisma.parada.findFirst({ where: { id: paradaId, recorridoId } });
  if (!parada) throw new ErrorHttp(400, 'La parada no es de ese recorrido', 'REFERENCIA_INVALIDA');
}

// Todos tienen que ser recorridos visibles para quien los elige (el conductor, solo los suyos)
async function verificarRecorridos(req: Request, recorridoIds: string[]) {
  const { usuario, empresa } = contexto(req);
  const visibles = await obtenerPrisma().recorrido.count({
    where: { AND: [{ id: { in: recorridoIds } }, filtroRecorridosVisibles(usuario, empresa)] },
  });
  if (visibles !== new Set(recorridoIds).size) throw new ErrorHttp(404, 'Recorrido no encontrado', 'NO_ENCONTRADO');
}

export async function listarPasajeros(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { busqueda, recorridoId, activo } = esquemaListarPasajeros.parse(req.query);
  const pasajeros = await obtenerPrisma().pasajero.findMany({
    where: {
      AND: [
        filtroPasajerosVisibles(usuario, empresa),
        ...(busqueda ? [{ OR: [{ nombre: { contains: busqueda } }, { apellido: { contains: busqueda } }] }] : []),
        ...(recorridoId ? [{ recorridos: { some: { recorridoId, activo: true } } }] : []),
        ...(activo ? [{ activo: activo === 'true' }] : []),
      ],
    },
    include: incluirDetalle,
    orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
  });
  res.json(pasajeros.map(datosPasajero));
}

export async function obtenerPasajero(req: Request, res: Response) {
  res.json(datosPasajero(await buscarPasajero(req, req.params.id as string)));
}

export async function crearPasajero(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { asignacion, recorridoIds, casa, casaVuelta, ...datos } = req.body as z.infer<typeof esquemaCrearPasajero>;
  if (!gestionaEmpresa(usuario, empresa) && !asignacion && !recorridoIds?.length) {
    throw new ErrorHttp(400, 'Asigná el pasajero a uno de tus recorridos', 'ASIGNACION_REQUERIDA');
  }
  if (asignacion) await verificarAsignacion(req, asignacion.recorridoId, asignacion.paradaId);
  if (recorridoIds?.length) await verificarRecorridos(req, recorridoIds);

  const pasajero = await obtenerPrisma().$transaction(async (tx) => {
    const creado = await tx.pasajero.create({
      data: {
        ...datos,
        ...columnasDeCasa({ casa, casaVuelta }),
        empresaId: empresa.id,
        ...(asignacion ? { recorridos: { create: asignacion } } : {}),
      },
    });
    if (recorridoIds?.length) await fijarRecorridos(tx, creado.id, recorridoIds);
    return creado;
  });
  res.status(201).json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}

export async function actualizarPasajero(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarPasajero(req, id);
  const { casa, casaVuelta, ...datos } = req.body as z.infer<typeof esquemaActualizarPasajero>;
  // Si cambió la casa, sus paradas se mueven con ella
  await obtenerPrisma().$transaction(async (tx) => {
    await tx.pasajero.update({ where: { id }, data: { ...datos, ...columnasDeCasa({ casa, casaVuelta }) } });
    if (casa !== undefined || casaVuelta !== undefined) await moverACasa(tx, id);
  });
  res.json(datosPasajero(await buscarPasajero(req, id)));
}

/**
 * Baja: el pasajero queda inactivo (deja de contar para la suscripción) y se cierran
 * sus asignaciones. No se borra, para no perder el historial de viajes.
 */
export async function darDeBajaPasajero(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarPasajero(req, id);
  const prisma = obtenerPrisma();
  const hoy = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  await prisma.$transaction([
    prisma.pasajero.update({ where: { id }, data: { activo: false } }),
    prisma.pasajeroRecorrido.updateMany({ where: { pasajeroId: id, activo: true }, data: { activo: false, hasta: hoy } }),
  ]);
  res.json(datosPasajero(await buscarPasajero(req, id)));
}

// ---------- Padres del pasajero ----------

export async function vincularPadre(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const pasajero = await buscarPasajero(req, req.params.id as string);
  const { padreId, parentesco } = req.body as z.infer<typeof esquemaVincularPadre>;
  const membresia = await obtenerPrisma().membresia.findFirst({
    where: { usuarioId: padreId, empresaId: empresa.id, rol: 'padre' },
  });
  if (!membresia) throw new ErrorHttp(400, 'Ese usuario no es padre en esta empresa', 'REFERENCIA_INVALIDA');
  await obtenerPrisma().padrePasajero.upsert({
    where: { padreId_pasajeroId: { padreId, pasajeroId: pasajero.id } },
    update: { parentesco },
    create: { padreId, pasajeroId: pasajero.id, parentesco },
  });
  res.status(201).json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}

export async function desvincularPadre(req: Request, res: Response) {
  const { id, padreId } = req.params as z.infer<typeof esquemaParamsPadre>;
  await buscarPasajero(req, id);
  const borrados = await obtenerPrisma().padrePasajero.deleteMany({ where: { pasajeroId: id, padreId } });
  if (borrados.count === 0) throw new ErrorHttp(404, 'Ese padre no está vinculado', 'NO_ENCONTRADO');
  res.json(datosPasajero(await buscarPasajero(req, id)));
}

// ---------- Asignación a recorridos ----------

/**
 * En qué recorridos va el chico (se tildan): entra en cada uno en la parada de su casa (que se crea
 * o se comparte sola) y sale de los que no están. El conductor solo toca sus recorridos: los
 * otros quedan como estaban.
 */
export async function fijarRecorridosDelPasajero(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const pasajero = await buscarPasajero(req, req.params.id as string);
  const { recorridoIds } = req.body as z.infer<typeof esquemaFijarRecorridos>;
  await verificarRecorridos(req, recorridoIds);
  let finales = [...new Set(recorridoIds)];
  if (!gestionaEmpresa(usuario, empresa)) {
    const actuales = pasajero.recorridos.filter((a) => a.activo).map((a) => a.recorrido.id);
    const visibles = await obtenerPrisma().recorrido.findMany({
      where: { AND: [{ id: { in: actuales } }, filtroRecorridosVisibles(usuario, empresa)] },
      select: { id: true },
    });
    finales = [...finales, ...actuales.filter((id) => !visibles.some((v) => v.id === id))];
  }
  await obtenerPrisma().$transaction((tx) => fijarRecorridos(tx, pasajero.id, finales));
  res.json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}

export async function asignarRecorrido(req: Request, res: Response) {
  const pasajero = await buscarPasajero(req, req.params.id as string);
  const datos = req.body as z.infer<typeof esquemaAsignacion>;
  await verificarAsignacion(req, datos.recorridoId, datos.paradaId);
  if (pasajero.recorridos.some((a) => a.activo && a.recorrido.id === datos.recorridoId)) {
    throw new ErrorHttp(409, 'El pasajero ya está en ese recorrido', 'YA_ASIGNADO');
  }
  await obtenerPrisma().pasajeroRecorrido.create({ data: { ...datos, pasajeroId: pasajero.id } });
  res.status(201).json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}

async function buscarAsignacion(req: Request) {
  const { id, asignacionId } = req.params as z.infer<typeof esquemaParamsAsignacion>;
  const pasajero = await buscarPasajero(req, id);
  const asignacion = pasajero.recorridos.find((a) => a.id === asignacionId);
  if (!asignacion) throw new ErrorHttp(404, 'Asignación no encontrada', 'NO_ENCONTRADO');
  return { pasajero, asignacion };
}

export async function actualizarAsignacion(req: Request, res: Response) {
  const { pasajero, asignacion } = await buscarAsignacion(req);
  const datos = req.body as z.infer<typeof esquemaActualizarAsignacion>;
  await verificarAsignacion(req, asignacion.recorrido.id, datos.paradaId);
  await obtenerPrisma().pasajeroRecorrido.update({ where: { id: asignacion.id }, data: datos });
  res.json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}

export async function quitarAsignacion(req: Request, res: Response) {
  const { pasajero, asignacion } = await buscarAsignacion(req);
  await obtenerPrisma().pasajeroRecorrido.delete({ where: { id: asignacion.id } });
  res.json(datosPasajero(await buscarPasajero(req, pasajero.id)));
}
