import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { ErrorHttp } from '../utils/errores';
import { registro } from '../utils/registro';

// Errores de Prisma que son culpa de los datos enviados, no del servidor
const ERRORES_PRISMA: Record<string, { status: number; mensaje: string }> = {
  P2002: { status: 409, mensaje: 'Ya existe un registro con esos datos' },
  P2003: { status: 400, mensaje: 'El registro hace referencia a datos que no existen' },
  P2025: { status: 404, mensaje: 'Registro no encontrado' },
};

type Respuesta = { status: number; cuerpo: Record<string, unknown> };

function resolver(error: unknown): Respuesta {
  if (error instanceof ErrorHttp) {
    return { status: error.status, cuerpo: { error: error.message, codigo: error.codigo } };
  }
  if (error instanceof ZodError) {
    return {
      status: 400,
      cuerpo: {
        error: 'Datos inválidos',
        codigo: 'DATOS_INVALIDOS',
        detalles: error.issues.map((issue) => ({ campo: issue.path.join('.'), mensaje: issue.message })),
      },
    };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && ERRORES_PRISMA[error.code]) {
    const { status, mensaje } = ERRORES_PRISMA[error.code];
    return { status, cuerpo: { error: mensaje } };
  }
  // JSON mal formado y otros errores de body-parser traen su status 4xx
  const status = (error as { status?: number })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return { status, cuerpo: { error: 'Solicitud inválida' } };
  }
  return { status: 500, cuerpo: { error: 'Error interno del servidor' } };
}

// Los 5xx responden un mensaje genérico con el requestId; el detalle queda solo en el log.
export function manejadorErrores(error: unknown, req: Request, res: Response, next: NextFunction): void {
  const { status, cuerpo } = resolver(error);

  if (status >= 500) {
    registro.error('Error no controlado', {
      requestId: req.idSolicitud,
      metodo: req.method,
      ruta: req.originalUrl,
      usuarioId: req.usuario?.id,
      empresaId: req.empresaActiva?.id,
      mensaje: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  }

  if (res.headersSent) return next(error);
  res.status(status).json({ ...cuerpo, ...(status >= 500 ? { requestId: req.idSolicitud } : {}) });
}
