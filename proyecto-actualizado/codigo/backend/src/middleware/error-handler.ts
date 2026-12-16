import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ErrorResponse } from '@micros/shared';
import { AppError, messages } from '../lib/errors';
import type { Logger } from '../lib/logger';
import { getRequestId } from './request-context';

/** Cualquier ruta que no existe responde 404 con el formato del doc 8. */
export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', messages.notFound));
};

/** Pasa los errores de Zod a `fields`: un mensaje por campo, el primero de cada uno. */
export function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    fields[key] ??= issue.message;
  }
  return fields;
}

/** Errores que tira express.json() al leer el body. */
function bodyParserError(error: unknown): AppError | undefined {
  if (typeof error !== 'object' || error === null || !('type' in error)) return undefined;
  if (error.type === 'entity.parse.failed') return new AppError(400, 'INVALID_JSON', messages.invalidJson);
  if (error.type === 'entity.too.large') return new AppError(413, 'PAYLOAD_TOO_LARGE', messages.payloadTooLarge);
  return undefined;
}

function toAppError(error: unknown): AppError | undefined {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) return new AppError(400, 'VALIDATION_ERROR', messages.validation, zodFields(error));
  return bodyParserError(error);
}

/**
 * Último middleware: arma `{ error: { code, message, fields? } }` (doc 8, UX-09).
 * Un error no esperado responde 500 con un mensaje genérico y el requestId;
 * el detalle queda solo en el log.
 */
export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, _next) => {
    const requestId = getRequestId(res);
    const known = toAppError(error);

    if (known && known.status < 500) {
      const body: ErrorResponse = { error: { code: known.code, message: known.message } };
      if (known.fields) body.error.fields = known.fields;
      if (known.headers) res.set(known.headers);
      res.status(known.status).json(body);
      return;
    }

    logger.error({ err: error, requestId }, 'unhandled error');
    const status = known?.status ?? 500;
    const body: ErrorResponse = {
      error: { code: known?.code ?? 'INTERNAL_ERROR', message: messages.internal, requestId },
    };
    res.status(status).json(body);
  };
}
