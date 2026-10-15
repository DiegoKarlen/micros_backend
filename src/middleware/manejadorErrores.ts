import type { NextFunction, Request, Response } from 'express';

export function manejadorErrores(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  console.error(error);
  res.status(500).json({ error: 'Error interno del servidor' });
}
