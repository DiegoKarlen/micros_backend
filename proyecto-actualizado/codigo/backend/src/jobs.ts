import type { Config } from './config/env';
import { dailyAt, everyMinute, everyMinutes, hourly, type Job } from './lib/scheduler';
import type { Services } from './services';

/** Hora local (JOBS_TIME_ZONE) de la retención: de noche, sin viajes. */
export const RETENTION_TIME = '03:00';

/**
 * Las tareas programadas del doc 8 que ya existen. Cada una llama a un service: la regla está ahí,
 * acá solo cuándo corre.
 */
export function createJobs(services: Services, config: Pick<Config, 'JOBS_TIME_ZONE'>): Job[] {
  return [
    {
      name: 'dataRetentionJob',
      nextRun: dailyAt(RETENTION_TIME, config.JOBS_TIME_ZONE),
      run: () => services.retention.run(),
    },
    {
      // Cada hora: la prueba termina al empezar el día de cada empresa, en su zona horaria (P-14).
      name: 'endTrialsJob',
      nextRun: hourly(),
      run: () => services.membership.endTrials(),
    },
    {
      // Cada hora: cada empresa cierra su mes en su día de vencimiento, en su zona horaria (P-06).
      name: 'monthlyCloseJob',
      nextRun: hourly(),
      run: () => services.membership.closeMonths(),
    },
    {
      // Cada hora, después del cierre: recordatorios desde las 09:00 de cada empresa y suspensión (P-15, P-16).
      name: 'membershipDueJob',
      nextRun: hourly(),
      run: () => services.membership.checkDues(),
    },
    {
      // Cada hora: un viaje de ayer que quedó en curso se cierra al empezar el día de su empresa (RN-45).
      name: 'closeStaleTripsJob',
      nextRun: hourly(),
      run: () => services.trips.closeStale(),
    },
    {
      // Cada minuto: «viene demorado» sale 15 minutos después de la hora de salida (N-07, RN-52).
      name: 'delayedTripsJob',
      nextRun: everyMinute(),
      run: () => services.delayedTrips.check(),
    },
    {
      // Cada 15 minutos: los recordatorios salen a la hora que eligió cada empresa, en su zona (C-06).
      name: 'feeRemindersJob',
      nextRun: everyMinutes(15),
      run: () => services.fees.sendReminders(),
    },
  ];
}
