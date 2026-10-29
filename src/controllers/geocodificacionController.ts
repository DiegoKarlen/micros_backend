import type { Request, Response } from 'express';
import { z } from 'zod';
import { geocodificacionDisponible, geocodificar, proveedorGeocodificacion } from '../services/geocodificacionService';

export const esquemaGeocodificar = z.object({ direccion: z.string().trim().min(3).max(255) });

// Busca una dirección (prioriza el país de la empresa). Responde también qué proveedor se usó.
export async function buscarDireccion(req: Request, res: Response) {
  const { direccion } = esquemaGeocodificar.parse(req.query);
  res.json({
    disponible: geocodificacionDisponible(),
    proveedor: proveedorGeocodificacion(),
    resultado: await geocodificar(direccion, req.empresaActiva?.pais),
  });
}
