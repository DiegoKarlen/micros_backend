import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScheduler, dailyAt, MAX_TIMER_MS, type Job } from '../src/lib/scheduler';
import { memoryLogger, testClock } from './helpers/app';

const HOUR = 60 * 60 * 1000;

/** Reloj de prueba atado a los timers falsos de Vitest: los dos avanzan juntos. */
function setup(jobs: Job[]) {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z') });
  const clock = () => new Date(Date.now());
  const { logger, lines } = memoryLogger();
  const scheduler = createScheduler({ jobs, clock, logger });
  return { scheduler, lines };
}

const job = (name: string, run: () => Promise<unknown>, nextRun = dailyAt('03:00', 'UTC')): Job => ({
  name,
  nextRun,
  run,
});

describe('scheduled jobs (doc 8)', () => {
  afterEach(() => vi.useRealTimers());

  it('[H-05] the next 3:00 is today if it has not passed yet, if not tomorrow', () => {
    const at3 = dailyAt('03:00', 'America/Montevideo');
    expect(at3(new Date('2026-12-16T05:59:59Z'))).toEqual(new Date('2026-12-16T06:00:00Z'));
    expect(at3(new Date('2026-12-16T06:00:00Z'))).toEqual(new Date('2026-12-17T06:00:00Z'));
    // A las 23:30 de Montevideo ya es otro día en UTC: igual es la de mañana a la noche.
    expect(at3(new Date('2026-12-17T02:30:00Z'))).toEqual(new Date('2026-12-17T06:00:00Z'));
  });

  it('[H-05] runs a job at its time, every day, and logs it', async () => {
    const run = vi.fn(async () => {});
    const { scheduler, lines } = setup([job('dataRetentionJob', run)]);
    scheduler.start();
    expect(lines.at(-1)).toMatchObject({ msg: 'scheduler started', jobs: ['dataRetentionJob'] });

    await vi.advanceTimersByTimeAsync(15 * HOUR - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledOnce();
    expect(lines.at(-1)).toMatchObject({ level: 30, msg: 'job finished', job: 'dataRetentionJob', ms: 0 });

    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('a job that fails is logged and runs again next time', async () => {
    const run = vi.fn(async () => {
      throw new Error('database down');
    });
    const { scheduler, lines } = setup([job('dataRetentionJob', run)]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(15 * HOUR);
    expect(lines.at(-1)).toMatchObject({
      level: 50,
      msg: 'job failed',
      job: 'dataRetentionJob',
      err: { message: 'database down' },
    });
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('a slow run does not overlap with the next one of the same job', async () => {
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { scheduler } = setup([job('slow', run, () => new Date(Date.now() + HOUR))]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(run).toHaveBeenCalledOnce();
    finish();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it('after stop no job runs again; start twice does not duplicate them', async () => {
    const run = vi.fn(async () => {});
    const { scheduler } = setup([job('dataRetentionJob', run)]);
    scheduler.start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(15 * HOUR);
    expect(run).toHaveBeenCalledOnce();
    scheduler.stop();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(run).toHaveBeenCalledOnce();
  });

  it('stopping while a job runs does not schedule another one', async () => {
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { scheduler } = setup([job('dataRetentionJob', run)]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(15 * HOUR);
    scheduler.stop();
    finish();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(run).toHaveBeenCalledOnce();
  });

  it('a job further away than a timer allows waits in steps and runs at its time', async () => {
    const run = vi.fn(async () => {});
    const far = new Date(new Date('2026-12-16T12:00:00Z').getTime() + MAX_TIMER_MS + 5 * HOUR);
    const { scheduler } = setup([job('monthly', run, () => far)]);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(MAX_TIMER_MS);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(run).toHaveBeenCalledOnce();
    scheduler.stop();
  });

  it('the timers do not keep the process alive', () => {
    const unref = vi.fn();
    const set = vi.fn((_callback: () => void, _ms: number) => ({ unref }));
    const clear = vi.fn();
    const { logger } = memoryLogger();
    const clock = testClock();
    const scheduler = createScheduler({
      jobs: [job('a', async () => {}), job('b', async () => {})],
      clock,
      logger,
      timers: { set, clear },
    });
    scheduler.start();
    expect(set.mock.calls.map(([, ms]) => ms)).toEqual([15 * HOUR, 15 * HOUR]);
    expect(unref).toHaveBeenCalledTimes(2);
    scheduler.stop();
    expect(clear).toHaveBeenCalledTimes(2);
  });

  it('runs a job by hand, and refuses an unknown one', async () => {
    const run = vi.fn(async () => {});
    const { scheduler } = setup([job('dataRetentionJob', run)]);
    await scheduler.runNow('dataRetentionJob');
    expect(run).toHaveBeenCalledOnce();
    expect(() => scheduler.runNow('nope')).toThrow('unknown job: nope');
  });
});
