import request from 'supertest';
import { createApp } from '../../src/app';
import type { Config } from '../../src/config/env';
import type { RateLimiters } from '../../src/middleware/rate-limit';
import { memoryLogger, testConfig, testServices, unlimited } from './app';

export const PASSWORD = 'clave-segura-1';

export const newUser = (n = 1) => ({
  firstName: 'Ana',
  lastName: 'Pérez',
  phone: '+598 99 123 456',
  email: `ana${n}@test.local`,
  password: PASSWORD,
});

/** App con services reales sobre repositories en memoria, sin rate limiting salvo que se pida. */
export function authApp(options: { config?: Config; rateLimiters?: RateLimiters } = {}) {
  const config = options.config ?? testConfig();
  const context = testServices(config);
  const { logger } = memoryLogger();
  const app = createApp({
    config,
    logger,
    services: context.services,
    rateLimiters: options.rateLimiters ?? unlimited(),
  });
  const api = () => request(app);

  return {
    ...context,
    app,
    api,
    async register(n = 1) {
      const response = await api().post('/api/v1/auth/register').send(newUser(n));
      if (response.status !== 201) throw new Error(`register failed: ${JSON.stringify(response.body)}`);
      return response.body as {
        tokens: { accessToken: string; refreshToken: string };
        me: { id: string; email: string };
      };
    },
    login: (email: string, password = PASSWORD) => api().post('/api/v1/auth/login').send({ email, password }),
    bearer: (token: string) => ({ Authorization: `Bearer ${token}` }),
  };
}
