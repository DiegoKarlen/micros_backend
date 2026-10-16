import type { Request, Response } from 'express';
import { filtroPasajerosVisibles } from '../services/visibilidadService';
import { noAutenticado } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';

// Pasajeros de la empresa activa; un padre ve solo los suyos.
export async function listarPasajeros(req: Request, res: Response) {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  const pasajeros = await obtenerPrisma().pasajero.findMany({
    where: filtroPasajerosVisibles(req.usuario, req.empresaActiva),
    select: { id: true, nombre: true, apellido: true, activo: true },
    orderBy: [{ apellido: 'asc' }, { nombre: 'asc' }],
  });
  res.json(pasajeros);
}
