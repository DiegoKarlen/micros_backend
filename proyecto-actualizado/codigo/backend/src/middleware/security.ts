import cors from 'cors';
import helmet from 'helmet';
import type { RequestHandler } from 'express';
import { REQUEST_ID_HEADER } from './request-context';

/** Headers de seguridad estándar (helmet). */
export const securityHeaders = (): RequestHandler => helmet();

/**
 * CORS: en desarrollo acepta cualquier origen; fuera de desarrollo, solo los de FRONTEND_URL.
 * La app del celular no manda Origin, así que no le afecta.
 */
export function corsPolicy(options: { restrict: boolean; allowedOrigins: string[] }): RequestHandler {
  return cors({
    origin: options.restrict ? options.allowedOrigins : true,
    exposedHeaders: [REQUEST_ID_HEADER],
    maxAge: 600,
  });
}
