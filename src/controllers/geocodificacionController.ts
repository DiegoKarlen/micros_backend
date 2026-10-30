import type { Request, Response } from 'express';
import { z } from 'zod';
import { geocodificacionDisponible, geocodificar, proveedorGeocodificacion, sugerirLugares } from '../services/geocodificacionService';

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

export const esquemaSugerencias = z.object({
  texto: z.string().trim().min(3).max(255),
  // Para priorizar lo cercano (la web manda el centro del país de la empresa o del mapa)
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

// Sugerencias de lugares por nombre o dirección, mientras se escribe
export async function sugerirLugaresDeTexto(req: Request, res: Response) {
  const { texto, lat, lng } = esquemaSugerencias.parse(req.query);
  const cerca = lat != null && lng != null ? { lat, lng } : undefined;
  res.json({
    disponible: geocodificacionDisponible(),
    proveedor: proveedorGeocodificacion(),
    sugerencias: await sugerirLugares(texto, { pais: req.empresaActiva?.pais, cerca }),
  });
}
