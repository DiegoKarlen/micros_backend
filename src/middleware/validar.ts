import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

type Esquemas = {
  body?: z.ZodType;
  params?: z.ZodType;
};

// Valida body y params con Zod antes del controlador. Si falla, el manejador de errores
// responde 400 con el detalle de cada campo. El body queda reemplazado por el valor parseado.
export function validar(esquemas: Esquemas) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (esquemas.params) esquemas.params.parse(req.params);
    if (esquemas.body) req.body = esquemas.body.parse(req.body ?? {});
    next();
  };
}
