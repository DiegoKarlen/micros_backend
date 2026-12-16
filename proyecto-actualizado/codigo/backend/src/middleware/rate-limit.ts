import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import type { ErrorResponse } from '@micros/shared';
import { messages } from '../lib/errors';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
}

const tooManyRequests: ErrorResponse = { error: { code: 'TOO_MANY_REQUESTS', message: messages.tooManyRequests } };

/**
 * Limita los pedidos por IP. Responde 429 con el formato del doc 8 y los headers
 * estándar `RateLimit-*`. La cuenta vive en memoria: con más de una instancia
 * habrá que pasarla a un store compartido.
 */
export function createRateLimiter({ windowMs, max }: RateLimitOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json(tooManyRequests);
    },
  });
}

export interface RateLimiters {
  /** Para toda la API. */
  general: RateLimitRequestHandler;
  /** Más estricto: para login, recuperar contraseña y endpoints públicos. */
  strict: RateLimitRequestHandler;
}

export function createRateLimiters(config: {
  RATE_LIMIT_WINDOW_MS: number;
  RATE_LIMIT_MAX: number;
  RATE_LIMIT_STRICT_WINDOW_MS: number;
  RATE_LIMIT_STRICT_MAX: number;
}): RateLimiters {
  return {
    general: createRateLimiter({ windowMs: config.RATE_LIMIT_WINDOW_MS, max: config.RATE_LIMIT_MAX }),
    strict: createRateLimiter({ windowMs: config.RATE_LIMIT_STRICT_WINDOW_MS, max: config.RATE_LIMIT_STRICT_MAX }),
  };
}
