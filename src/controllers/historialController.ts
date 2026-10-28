import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { filtroViajesVisibles } from '../services/visibilidadService';
import { noAutenticado } from '../utils/errores';
import { esquemaId, horaATexto } from '../utils/esquemas';
import { hoyEnZona } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Historial de viajes (empresa y conductor): los del rango, del más nuevo al más viejo, con
 * horarios reales y cuántos pasajeros subieron, faltaron o avisaron. Los viajes se borran a
 * los 30 días, así que el rango por defecto son los últimos 30. Se exporta como CSV para Excel.
 */

const esquemaDia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

export const esquemaHistorial = z.object({
  desde: esquemaDia.optional(),
  hasta: esquemaDia.optional(),
  recorridoId: esquemaId.optional(),
  pagina: z.coerce.number().int().min(1).default(1),
});

const POR_PAGINA = 50;

function filtroHistorial(req: Request) {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  const filtros = esquemaHistorial.parse(req.query);
  const hoy = hoyEnZona(new Date(), req.empresaActiva.zonaHoraria);
  const hace30 = new Date(`${hoy}T12:00:00Z`);
  hace30.setUTCDate(hace30.getUTCDate() - 30);
  const desde = filtros.desde ?? hace30.toISOString().slice(0, 10);
  const hasta = filtros.hasta ?? hoy;
  const where: Prisma.ViajeWhereInput = {
    AND: [
      filtroViajesVisibles(req.usuario, req.empresaActiva),
      { fecha: { gte: new Date(`${desde}T00:00:00Z`), lte: new Date(`${hasta}T00:00:00Z`) } },
      ...(filtros.recorridoId ? [{ recorridoId: filtros.recorridoId }] : []),
    ],
  };
  return { where, filtros, desde, hasta, zonaHoraria: req.empresaActiva.zonaHoraria };
}

const minutosEntre = (desde: Date, hasta: Date | null) => (hasta ? Math.round((hasta.getTime() - desde.getTime()) / 60000) : null);

export async function historialViajes(req: Request, res: Response) {
  const { where, filtros, desde, hasta } = filtroHistorial(req);
  const prisma = obtenerPrisma();
  const [total, viajes] = await Promise.all([
    prisma.viaje.count({ where }),
    prisma.viaje.findMany({
      where,
      include: {
        recorrido: { select: { id: true, nombre: true, sentido: true, horaAproximada: true } },
        conductor: { select: { id: true, nombre: true, apellido: true } },
        camioneta: { select: { patente: true } },
        pasajeros: { select: { estado: true } },
      },
      orderBy: [{ fecha: 'desc' }, { iniciadoEn: 'desc' }],
      skip: (filtros.pagina - 1) * POR_PAGINA,
      take: POR_PAGINA,
    }),
  ]);
  const cuenta = (lista: { estado: string }[], ...estados: string[]) => lista.filter((p) => estados.includes(p.estado)).length;
  res.json({
    desde,
    hasta,
    pagina: filtros.pagina,
    paginas: Math.max(1, Math.ceil(total / POR_PAGINA)),
    total,
    viajes: viajes.map((v) => ({
      id: v.id,
      fecha: v.fecha.toISOString().slice(0, 10),
      estado: v.estado,
      iniciadoEn: v.iniciadoEn,
      llegadaDestinoEn: v.llegadaDestinoEn,
      finalizadoEn: v.finalizadoEn,
      duracionMinutos: minutosEntre(v.iniciadoEn, v.llegadaDestinoEn ?? v.finalizadoEn),
      recorrido: {
        id: v.recorrido.id,
        nombre: v.recorrido.nombre,
        sentido: v.recorrido.sentido,
        horaAproximada: horaATexto(v.recorrido.horaAproximada),
      },
      conductor: v.conductor,
      camioneta: v.camioneta,
      pasajeros: {
        total: v.pasajeros.length,
        subieron: cuenta(v.pasajeros, 'subio', 'bajo'),
        noEstaban: cuenta(v.pasajeros, 'no_estaba'),
        noViajaron: cuenta(v.pasajeros, 'no_viaja'),
        sinMarcar: cuenta(v.pasajeros, 'pendiente'),
      },
    })),
  });
}

const ESTADOS_PASAJERO: Record<string, string> = {
  pendiente: 'Sin marcar',
  subio: 'Subió',
  bajo: 'Subió y bajó',
  no_estaba: 'No estaba',
  no_viaja: 'No viaja (avisado)',
};
const ESTADOS_VIAJE: Record<string, string> = { en_curso: 'En curso', finalizado: 'Finalizado', cancelado: 'Cancelado' };

// Celda CSV: entre comillas si hace falta (separador ";", el de Excel en español)
export const celdaCsv = (valor: unknown) => {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  return /[";\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};

/**
 * CSV para Excel: una fila por pasajero de cada viaje del rango (sin paginar, hasta 5000
 * viajes), con las horas en la zona de la operación. UTF-8 con BOM y ";" para que Excel en
 * español lo abra bien con doble clic.
 */
export async function exportarHistorial(req: Request, res: Response) {
  const { where, desde, hasta, zonaHoraria } = filtroHistorial(req);
  const viajes = await obtenerPrisma().viaje.findMany({
    where,
    include: {
      recorrido: { select: { nombre: true, sentido: true } },
      conductor: { select: { nombre: true, apellido: true } },
      camioneta: { select: { patente: true } },
      pasajeros: {
        include: {
          pasajero: { select: { nombre: true, apellido: true } },
          parada: { select: { orden: true, direccion: true } },
        },
      },
    },
    orderBy: [{ fecha: 'asc' }, { iniciadoEn: 'asc' }],
    take: 5000,
  });

  const formatoHora = new Intl.DateTimeFormat('es-AR', {
    timeZone: zonaHoraria,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const hora = (fecha: Date | null) => (fecha ? formatoHora.format(fecha) : '');
  const encabezado = [
    'Fecha',
    'Recorrido',
    'Sentido',
    'Conductor',
    'Camioneta',
    'Estado del viaje',
    'Salida',
    'Llegada a destino',
    'Fin',
    'Pasajero',
    'Parada',
    'Dirección',
    'Estado del pasajero',
    'Hora marcada',
  ];
  const filas = viajes.flatMap((v) => {
    const comunes = [
      v.fecha.toISOString().slice(0, 10).split('-').reverse().join('/'),
      v.recorrido.nombre,
      v.recorrido.sentido === 'ida' ? 'Ida' : 'Vuelta',
      `${v.conductor.nombre} ${v.conductor.apellido}`,
      v.camioneta?.patente ?? '',
      ESTADOS_VIAJE[v.estado],
      hora(v.iniciadoEn),
      hora(v.llegadaDestinoEn),
      hora(v.finalizadoEn),
    ];
    const pasajeros = [...v.pasajeros].sort((a, b) => (a.parada?.orden ?? 99) - (b.parada?.orden ?? 99));
    if (!pasajeros.length) return [[...comunes, '', '', '', '', '']];
    return pasajeros.map((vp) => [
      ...comunes,
      `${vp.pasajero.nombre} ${vp.pasajero.apellido}`,
      vp.parada?.orden ?? '',
      vp.parada?.direccion ?? '',
      ESTADOS_PASAJERO[vp.estado],
      vp.estado === 'no_viaja' ? '' : hora(vp.marcadoEn),
    ]);
  });
  const csv = [encabezado, ...filas].map((fila) => fila.map(celdaCsv).join(';')).join('\r\n');
  res
    .set('content-type', 'text/csv; charset=utf-8')
    .set('content-disposition', `attachment; filename="viajes-${desde}-a-${hasta}.csv"`)
    // BOM: así Excel sabe que es UTF-8 (tildes y eñes)
    .send(`${String.fromCharCode(0xfeff)}${csv}\r\n`);
}
