import type { Request, Response } from 'express';
import { formatISO } from 'date-fns';

export function obtenerSalud(_req: Request, res: Response): void {
  res.json({ estado: 'ok', fecha: formatISO(new Date()) });
}
