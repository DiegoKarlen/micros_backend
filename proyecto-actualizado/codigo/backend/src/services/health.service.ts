import type { HealthResponse } from '@micros/shared';
import type { HealthRepository } from '../repositories/health.repository';

export interface HealthService {
  check(): Promise<HealthResponse>;
}

export function createHealthService(repository: HealthRepository): HealthService {
  return {
    async check() {
      const databaseUp = await repository.isDatabaseUp();
      return { status: databaseUp ? 'ok' : 'degraded', database: databaseUp ? 'up' : 'down' };
    },
  };
}
