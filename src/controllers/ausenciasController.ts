import type { Request, Response } from 'express';
import { z } from 'zod';
import { avisar } from '../services/avisosService';
import { emitirCambioViaje } from '../tiempoReal/emisor';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaId, esquemaTextoOpcional, fechaATexto } from '../utils/esquemas';
import { hoyEnZona } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';
import { registro } from '../utils/registro';

/**
 * Ausencias: el padre avisa que un hijo no viaja una fecha, en un recorrido o en todos
 * (`recorridoId` null). Si el viaje ya empezó, el chico queda como `no_viaja` en ese viaje;
 * la ausencia se puede cancelar solo mientras no haya empezado ningún viaje que la use.
 */

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

const aFecha = (texto: string) => new Date(`${texto}T00:00:00Z`);

export const esquemaCrearAusencia = z.object({
  pasajeroId: esquemaId,
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)'),
  recorridoId: esquemaId.nullish(),
  motivo: esquemaTextoOpcional(255),
});

// El chico tiene que ser hijo del padre, activo y de la empresa activa
async function hijoDelPadre(pasajeroId: string, padreId: string, empresaId: string) {
  const hijo = await obtenerPrisma().pasajero.findFirst({
    where: { id: pasajeroId, empresaId, activo: true, padres: { some: { padreId } } },
    include: {
      recorridos: {
        where: { activo: true },
        select: { recorridoId: true, recorrido: { select: { nombre: true, conductorId: true } } },
      },
    },
  });
  if (!hijo) throw new ErrorHttp(404, 'Pasajero no encontrado', 'NO_ENCONTRADO');
  return hijo;
}

const formatear = (ausencia: {
  id: string;
  pasajeroId: string;
  recorridoId: string | null;
  fecha: Date;
  motivo: string | null;
  creadaEn: Date;
  recorrido?: { nombre: string } | null;
  pasajero?: { nombre: string; apellido: string };
}) => ({
  id: ausencia.id,
  pasajeroId: ausencia.pasajeroId,
  pasajero: ausencia.pasajero,
  recorridoId: ausencia.recorridoId,
  recorrido: ausencia.recorrido?.nombre ?? null,
  fecha: fechaATexto(ausencia.fecha),
  motivo: ausencia.motivo,
  creadaEn: ausencia.creadaEn,
});

export async function crearAusencia(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const datos = req.body as z.infer<typeof esquemaCrearAusencia>;
  const recorridoId = datos.recorridoId ?? null;
  if (datos.fecha < hoyEnZona(new Date(), empresa.zonaHoraria)) throw new ErrorHttp(400, 'La fecha ya pasó', 'FECHA_PASADA');

  const hijo = await hijoDelPadre(datos.pasajeroId, usuario.id, empresa.id);
  if (recorridoId && !hijo.recorridos.some((r) => r.recorridoId === recorridoId)) {
    throw new ErrorHttp(404, 'Recorrido no encontrado', 'NO_ENCONTRADO');
  }

  const prisma = obtenerPrisma();
  const fecha = aFecha(datos.fecha);
  // Si ya avisó para todo el día, o para ese recorrido, no se duplica
  const existente = await prisma.ausencia.findFirst({
    where: { pasajeroId: hijo.id, fecha, OR: [{ recorridoId: null }, ...(recorridoId ? [{ recorridoId }] : [])] },
  });
  if (existente) throw new ErrorHttp(409, 'Ya avisaste que no viaja ese día', 'AUSENCIA_EXISTENTE');

  const ausencia = await prisma.ausencia.create({
    data: { pasajeroId: hijo.id, recorridoId, fecha, avisadaPorId: usuario.id, motivo: datos.motivo ?? null },
    include: { recorrido: { select: { nombre: true } }, pasajero: { select: { nombre: true, apellido: true } } },
  });

  // Viaje ya en curso: si todavía no lo marcaron, queda como que no viaja
  const enCurso = await prisma.viajePasajero.findMany({
    where: {
      pasajeroId: hijo.id,
      estado: 'pendiente',
      viaje: { estado: 'en_curso', fecha, ...(recorridoId ? { recorridoId } : {}) },
    },
    include: { viaje: { select: { recorrido: { select: { empresaId: true } } } } },
  });
  for (const vp of enCurso) {
    await prisma.viajePasajero.update({ where: { id: vp.id }, data: { estado: 'no_viaja', marcadoEn: new Date() } });
    emitirCambioViaje(vp.viajeId, vp.viaje.recorrido.empresaId, { pasajeroId: hijo.id, estadoPasajero: 'no_viaja' });
  }

  await avisarAlConductor(hijo, datos.fecha, recorridoId, ausencia.motivo, empresa.zonaHoraria).catch((error: Error) =>
    registro.error('No se pudo avisar la ausencia', { error: error.message }),
  );
  res.status(201).json(formatear(ausencia));
}

// Aviso al conductor de cada recorrido afectado (si el chico va en varios con el mismo conductor, uno solo)
async function avisarAlConductor(
  hijo: Awaited<ReturnType<typeof hijoDelPadre>>,
  fecha: string,
  recorridoId: string | null,
  motivo: string | null,
  zonaHoraria: string,
) {
  const afectados = hijo.recorridos.filter((r) => !recorridoId || r.recorridoId === recorridoId);
  const cuando = fecha === hoyEnZona(new Date(), zonaHoraria) ? 'hoy' : `el ${fecha.split('-').reverse().slice(0, 2).join('/')}`;
  const porConductor = new Map<string, string[]>();
  for (const { recorrido } of afectados) {
    if (recorrido.conductorId) porConductor.set(recorrido.conductorId, [...(porConductor.get(recorrido.conductorId) ?? []), recorrido.nombre]);
  }
  await avisar(
    [...porConductor].map(([conductorId, recorridos]) => ({
      usuarioId: conductorId,
      tipo: 'ausencia' as const,
      texto: `${hijo.nombre} ${hijo.apellido} no viaja ${cuando}${recorridoId ? ` en ${recorridos[0]}` : ''}.${motivo ? ` Motivo: ${motivo}` : ''}`,
      pasajeroId: hijo.id,
    })),
  );
}

// Las ausencias de hoy en adelante de los hijos del padre
export async function listarAusencias(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const ausencias = await obtenerPrisma().ausencia.findMany({
    where: {
      fecha: { gte: aFecha(hoyEnZona(new Date(), empresa.zonaHoraria)) },
      pasajero: { empresaId: empresa.id, padres: { some: { padreId: usuario.id } } },
    },
    include: { recorrido: { select: { nombre: true } }, pasajero: { select: { nombre: true, apellido: true } } },
    orderBy: [{ fecha: 'asc' }, { creadaEn: 'asc' }],
  });
  res.json(ausencias.map(formatear));
}

// Cancelar: solo si todavía no empezó un viaje de ese día en el que va el chico
export async function cancelarAusencia(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const prisma = obtenerPrisma();
  const ausencia = await prisma.ausencia.findFirst({
    where: {
      id: String(req.params.id),
      pasajero: { empresaId: empresa.id, padres: { some: { padreId: usuario.id } } },
    },
  });
  if (!ausencia) throw new ErrorHttp(404, 'Ausencia no encontrada', 'NO_ENCONTRADO');

  const viajeIniciado = await prisma.viajePasajero.findFirst({
    where: {
      pasajeroId: ausencia.pasajeroId,
      viaje: { fecha: ausencia.fecha, estado: { not: 'cancelado' }, ...(ausencia.recorridoId ? { recorridoId: ausencia.recorridoId } : {}) },
    },
  });
  if (viajeIniciado) throw new ErrorHttp(409, 'El viaje ya empezó: no se puede cancelar el aviso', 'VIAJE_INICIADO');

  await prisma.ausencia.delete({ where: { id: ausencia.id } });
  res.status(204).end();
}
