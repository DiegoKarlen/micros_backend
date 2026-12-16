import type { Config } from './config/env';
import { dailyAt, type Job } from './lib/scheduler';
import type { Services } from './services';

/** Hora local (JOBS_TIME_ZONE) de la retención: de noche, sin viajes. */
export const RETENTION_TIME = '03:00';

/**
 * Las tareas programadas del doc 8 que ya existen. Cada una llama a un service: la regla está ahí,
 * acá solo cuándo corre. Las demás (viajes demorados, cierre de viajes, membresía…) se suman con su módulo.
 */
export function createJobs(services: Services, config: Pick<Config, 'JOBS_TIME_ZONE'>): Job[] {
  return [
    {
      name: 'dataRetentionJob',
      nextRun: dailyAt(RETENTION_TIME, config.JOBS_TIME_ZONE),
      run: () => services.retention.run(),
    },
  ];
}
