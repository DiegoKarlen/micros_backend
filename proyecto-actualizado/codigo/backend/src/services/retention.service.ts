import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { RetentionRepository } from '../repositories/retention.repository';
import type { ParameterService } from './parameter.service';

/** Días de histórico que se guardan si el parámetro falta o no sirve (RN-70, D-19). */
export const DEFAULT_RETENTION_DAYS = 90;
/** Los intentos de login se guardan un día (doc 7): el bloqueo mira los últimos 15 minutos (A-07). */
export const LOGIN_ATTEMPT_RETENTION_MS = 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Cuántas filas borró cada parte de la retención. */
export interface RetentionResult {
  retentionDays: number;
  trips: number;
  notifications: number;
  sessions: number;
  passwordResets: number;
  loginAttempts: number;
}

/**
 * Retención (H-05, RN-70): la corre cada noche la tarea `dataRetentionJob` (doc 8).
 * Borra el histórico (viajes con sus marcas y ubicaciones, y avisos) de más de `data_retention_days`
 * días y limpia las tablas técnicas. Nunca toca lo dado de alta ni los mensajes. Se puede correr dos
 * veces seguidas (o en dos servidores a la vez): la segunda no encuentra nada.
 */
export interface RetentionService {
  run(): Promise<RetentionResult>;
}

export function createRetentionService(deps: {
  retention: RetentionRepository;
  parameters: ParameterService;
  clock: Clock;
  logger: Logger;
}): RetentionService {
  const { retention, parameters, clock, logger } = deps;

  return {
    async run() {
      const now = clock();
      // Se lee en cada corrida: cambiar el parámetro afecta el próximo borrado (H-05).
      parameters.invalidate('data_retention_days');
      const days = await parameters.getNonNegativeInteger('data_retention_days', DEFAULT_RETENTION_DAYS);
      // Cero borraría todo el histórico, incluido el viaje de hoy: no es una retención válida.
      const retentionDays = days > 0 ? days : DEFAULT_RETENTION_DAYS;
      const historyBefore = new Date(now.getTime() - retentionDays * DAY_MS);

      const result: RetentionResult = {
        retentionDays,
        trips: await retention.deleteTripsStartedBefore(historyBefore),
        notifications: await retention.deleteNotificationsCreatedBefore(historyBefore),
        sessions: await retention.deleteSessionsExpiredBefore(now),
        passwordResets: await retention.deletePasswordResetsExpiredBefore(now),
        loginAttempts: await retention.deleteLoginAttemptsBefore(new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS)),
      };
      logger.info(result, 'data retention done');
      return result;
    },
  };
}
