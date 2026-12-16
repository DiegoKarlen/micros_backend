import express from 'express';
import './lib/zod';
import type { Config } from './config/env';
import type { Logger } from './lib/logger';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { createRateLimiters, type RateLimiters } from './middleware/rate-limit';
import { requestContext } from './middleware/request-context';
import { corsPolicy, securityHeaders } from './middleware/security';
import { createApiRouter } from './routes';
import type { Services } from './services';

export const API_PREFIX = '/api/v1';

export interface AppDeps {
  config: Config;
  logger: Logger;
  services: Services;
  /** Para pasar limitadores propios en los tests. */
  rateLimiters?: RateLimiters;
}

/** Arma la app de Express, sin escuchar en un puerto, para poder testearla. */
export function createApp({ config, logger, services, rateLimiters }: AppDeps) {
  const app = express();
  const limiters = rateLimiters ?? createRateLimiters(config);

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(requestContext(logger));
  app.use(securityHeaders());
  app.use(corsPolicy({ restrict: config.NODE_ENV !== 'development', allowedOrigins: config.FRONTEND_URL }));
  app.use(limiters.general);
  app.use(express.json({ limit: config.BODY_LIMIT }));

  app.use(API_PREFIX, createApiRouter(services, { docs: !config.isProduction, strictLimiter: limiters.strict }));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
