import type { Request, Response } from 'express';
import { z } from 'zod';
import { geocodificacionDisponible, geocodificar } from '../services/geocodificacionService';

export const esquemaGeocodificar = z.object({ direccion: z.string().trim().min(3).max(255) });

// Busca una dirección. Sin GOOGLE_MAPS_API_KEY responde disponible: false y resultado null.
export async function buscarDireccion(req: Request, res: Response) {
  const { direccion } = esquemaGeocodificar.parse(req.query);
  res.json({ disponible: geocodificacionDisponible(), resultado: await geocodificar(direccion) });
}
