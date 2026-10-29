import type { Request, Response } from 'express';
import { z } from 'zod';
import type { Destino } from '../generated/prisma/client';
import { TipoDestino } from '../generated/prisma/enums';
import { resolverCoordenadas } from '../services/ubicacionService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaLatitud, esquemaLongitud } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaDestino = z.object({
  nombre: z.string().trim().min(2, 'Ingresá el nombre').max(150),
  tipo: z.enum(TipoDestino),
  direccion: z.string().trim().min(3, 'Ingresá la dirección').max(255),
  // Opcionales: si no vienen se geocodifica la dirección
  lat: esquemaLatitud.nullable().optional(),
  lng: esquemaLongitud.nullable().optional(),
});

export const datosDestino = (destino: Destino) => ({
  id: destino.id,
  nombre: destino.nombre,
  tipo: destino.tipo,
  direccion: destino.direccion,
  lat: Number(destino.lat),
  lng: Number(destino.lng),
});

const empresaDe = (req: Request) => {
  if (!req.empresaActiva) throw noAutenticado();
  return req.empresaActiva.id;
};

async function buscarDestino(id: string, empresaId: string) {
  const destino = await obtenerPrisma().destino.findFirst({ where: { id, empresaId } });
  if (!destino) throw new ErrorHttp(404, 'Destino no encontrado', 'NO_ENCONTRADO');
  return destino;
}

export async function listarDestinos(req: Request, res: Response) {
  const busqueda = typeof req.query.busqueda === 'string' ? req.query.busqueda.trim() : '';
  const destinos = await obtenerPrisma().destino.findMany({
    where: {
      empresaId: empresaDe(req),
      ...(busqueda ? { OR: [{ nombre: { contains: busqueda } }, { direccion: { contains: busqueda } }] } : {}),
    },
    orderBy: { nombre: 'asc' },
  });
  res.json(destinos.map(datosDestino));
}

export async function obtenerDestino(req: Request, res: Response) {
  res.json(datosDestino(await buscarDestino(req.params.id as string, empresaDe(req))));
}

export async function crearDestino(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const { lat, lng, ...datos } = req.body as z.infer<typeof esquemaDestino>;
  const coordenadas = await resolverCoordenadas({ direccion: datos.direccion, lat, lng, pais: req.empresaActiva?.pais });
  const destino = await obtenerPrisma().destino.create({ data: { ...datos, ...coordenadas, empresaId } });
  res.status(201).json(datosDestino(destino));
}

export async function actualizarDestino(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const id = req.params.id as string;
  const actual = await buscarDestino(id, empresaId);
  const { lat, lng, ...datos } = req.body as z.infer<typeof esquemaDestino>;
  // Misma dirección sin coordenadas nuevas: se mantienen las que tenía
  const coordenadas =
    lat == null && lng == null && datos.direccion === actual.direccion
      ? { lat: Number(actual.lat), lng: Number(actual.lng) }
      : await resolverCoordenadas({ direccion: datos.direccion, lat, lng, pais: req.empresaActiva?.pais });
  const destino = await obtenerPrisma().destino.update({ where: { id }, data: { ...datos, ...coordenadas } });
  res.json(datosDestino(destino));
}

export async function eliminarDestino(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const id = req.params.id as string;
  await buscarDestino(id, empresaId);
  const usos = await obtenerPrisma().recorrido.count({ where: { destinoId: id } });
  if (usos > 0) throw new ErrorHttp(409, 'Hay recorridos que van a este destino', 'EN_USO');
  await obtenerPrisma().destino.delete({ where: { id } });
  res.status(204).end();
}
