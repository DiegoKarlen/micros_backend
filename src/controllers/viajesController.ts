import type { Request, Response } from 'express';
import { filtroViajesVisibles } from '../services/visibilidadService';
import { noAutenticado } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';

// Viajes de la empresa activa; un padre ve solo aquellos en los que van sus hijos.
export async function listarViajes(req: Request, res: Response) {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  const viajes = await obtenerPrisma().viaje.findMany({
    where: filtroViajesVisibles(req.usuario, req.empresaActiva),
    select: { id: true, recorridoId: true, fecha: true, estado: true, iniciadoEn: true, finalizadoEn: true },
    orderBy: { iniciadoEn: 'desc' },
    take: 100,
  });
  res.json(viajes);
}
