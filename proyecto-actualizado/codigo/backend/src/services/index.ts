import type { Repositories } from '../repositories';
import { createHealthService, type HealthService } from './health.service';

/** Todos los services. Reciben los repositories; nunca el cliente de Prisma. */
export interface Services {
  health: HealthService;
}

export function createServices(repositories: Repositories): Services {
  return {
    health: createHealthService(repositories.health),
  };
}
