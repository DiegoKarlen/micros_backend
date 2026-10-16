import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

// Cada request lleva un id que vuelve en el header x-request-id y en las respuestas 5xx,
// para poder encontrar el error en el log.
export function contextoSolicitud(req: Request, res: Response, next: NextFunction): void {
  req.idSolicitud = randomUUID();
  res.setHeader('x-request-id', req.idSolicitud);
  next();
}
