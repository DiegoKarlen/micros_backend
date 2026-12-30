import { dateInZone, addDays, zonedDateTime } from './dates';
import type { Clock } from './clock';
import type { Logger } from './logger';

/** Una tarea programada (doc 8, «Tareas programadas»): no es un endpoint, la corre el servidor solo. */
export interface Job {
  /** El nombre del doc 8, por ejemplo `dataRetentionJob`. Sale en el log. */
  name: string;
  /** La próxima vez que tiene que correr, estrictamente después de `now`. */
  nextRun(now: Date): Date;
  run(): Promise<unknown>;
}

/** Todos los días a la hora `HH:MM` de esa zona horaria. */
export function dailyAt(time: string, timeZone: string): (now: Date) => Date {
  return (now) => {
    const today = zonedDateTime(dateInZone(now, timeZone), time, timeZone);
    return today > now ? today : zonedDateTime(addDays(dateInZone(now, timeZone), 1), time, timeZone);
  };
}

/** Al empezar cada hora (minuto 0), en cualquier zona horaria. */
export function hourly(): (now: Date) => Date {
  const HOUR_MS = 60 * 60 * 1000;
  return (now) => new Date((Math.floor(now.getTime() / HOUR_MS) + 1) * HOUR_MS);
}

/** Al empezar cada minuto. */
export const everyMinute = () => everyMinutes(1);

/** Cada `minutes` minutos, contados desde la hora en punto (UTC): con 15, a los 0, 15, 30 y 45. */
export function everyMinutes(minutes: number): (now: Date) => Date {
  const STEP_MS = minutes * 60 * 1000;
  return (now) => new Date((Math.floor(now.getTime() / STEP_MS) + 1) * STEP_MS);
}

/** Un timer que no deja vivo el proceso: al apagar no hay que esperar a la próxima corrida. */
export interface Timers {
  set(callback: () => void, ms: number): { unref(): unknown };
  clear(timer: { unref(): unknown }): void;
}

const nodeTimers: Timers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (timer) => clearTimeout(timer as NodeJS.Timeout),
};

/** setTimeout no acepta más de ~24,8 días: más lejos, se despierta antes y vuelve a calcular. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Corre cada tarea a su hora. Una tarea que falla deja el error en el log y vuelve a correr en la
 * próxima hora que le toca; una corrida no se superpone con la anterior de la misma tarea.
 */
export function createScheduler(deps: { jobs: Job[]; clock: Clock; logger: Logger; timers?: Timers }) {
  const { jobs, clock, logger, timers = nodeTimers } = deps;
  const pending = new Map<string, { unref(): unknown }>();
  let stopped = true;

  function schedule(job: Job) {
    const now = clock();
    const at = job.nextRun(now);
    const wait = Math.min(Math.max(at.getTime() - now.getTime(), 0), MAX_TIMER_MS);
    const timer = timers.set(() => {
      if (clock() < at) {
        schedule(job);
        return;
      }
      void runOnce(job).finally(() => {
        if (!stopped) schedule(job);
      });
    }, wait);
    timer.unref();
    pending.set(job.name, timer);
  }

  async function runOnce(job: Job) {
    const startedAt = clock();
    try {
      await job.run();
      logger.info({ job: job.name, ms: clock().getTime() - startedAt.getTime() }, 'job finished');
    } catch (error) {
      logger.error({ job: job.name, err: error }, 'job failed');
    }
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      for (const job of jobs) schedule(job);
      logger.info({ jobs: jobs.map((job) => job.name) }, 'scheduler started');
    },
    /** Al apagar: no arranca ninguna corrida más (la que esté corriendo termina sola). */
    stop() {
      stopped = true;
      // Un timer ya cancelado se puede volver a cancelar: no hace falta vaciar el mapa.
      for (const timer of pending.values()) timers.clear(timer);
    },
    /** Para correr una tarea a mano (por ejemplo, desde un script). */
    runNow: (name: string) => {
      const job = jobs.find((candidate) => candidate.name === name);
      if (!job) throw new Error(`unknown job: ${name}`);
      return runOnce(job);
    },
  };
}

export type Scheduler = ReturnType<typeof createScheduler>;
