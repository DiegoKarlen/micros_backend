import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import type { Logger } from '../lib/logger';

export const REQUEST_ID_HEADER = 'x-request-id';

/** Un id que manda el cliente o el proxy se acepta solo si es corto y sin caracteres raros. */
const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{8,100}$/;

export function getRequestId(res: Response): string {
  return String(res.locals.requestId ?? '');
}

/**
 * Le pone a cada request un requestId (header `x-request-id`, en la request y en la respuesta)
 * y escribe una línea de log al terminar. El log no guarda la query, el body, la IP
 * ni el navegador, para no guardar datos personales.
 */
export function requestContext(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get(REQUEST_ID_HEADER);
    const requestId = incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      logger[level](
        {
          requestId,
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          durationMs: Math.round(durationMs),
        },
        'request',
      );
    });
    next();
  };
}
