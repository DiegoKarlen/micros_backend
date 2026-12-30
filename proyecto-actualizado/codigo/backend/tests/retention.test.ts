import { describe, expect, it } from 'vitest';
import { createJobs } from '../src/jobs';
import { testConfig, testServices } from './helpers/app';

const DAY = 24 * 60 * 60 * 1000;

/** Histórico y tablas técnicas alrededor del límite de 90 días, con el reloj en 2026-12-16 12:00 UTC. */
function world() {
  const context = testServices();
  const { memory, clock } = context;
  const ago = (ms: number) => new Date(clock().getTime() - ms);
  memory.history.trips.push(
    { id: 1n, startedAt: ago(90 * DAY + 1) },
    { id: 2n, startedAt: ago(90 * DAY) },
    { id: 3n, startedAt: ago(DAY) },
  );
  memory.history.notifications.push({ id: 10n, createdAt: ago(91 * DAY) }, { id: 11n, createdAt: ago(89 * DAY) });
  return { ...context, ago };
}

describe('retención (H-05, RN-70)', () => {
  it('[H-05] [RN-70] deletes trips and notifications older than 90 days, and nothing newer', async () => {
    const { services, memory } = world();
    const result = await services.retention.run();

    expect(result).toMatchObject({ retentionDays: 90, trips: 1, notifications: 1 });
    expect(memory.history.trips.map((trip) => trip.id)).toEqual([2n, 3n]);
    expect(memory.history.notifications.map((notification) => notification.id)).toEqual([11n]);
  });

  it('[H-05] changing the parameter affects the next run', async () => {
    const { services, memory } = world();
    await services.parameters.get('data_retention_days');
    memory.parameters.set('data_retention_days', '30');

    // Aunque el valor anterior estaba en la caché, la retención lee el nuevo.
    expect(await services.retention.run()).toMatchObject({ retentionDays: 30, trips: 2, notifications: 2 });
    expect(memory.history.trips.map((trip) => trip.id)).toEqual([3n]);
  });

  it.each([['0'], ['-5'], ['abc'], [null]])(
    '[RN-70] with the parameter at %j it keeps the 90 days (never deletes everything)',
    async (value) => {
      const { services, memory } = world();
      if (value === null) memory.parameters.delete('data_retention_days');
      else memory.parameters.set('data_retention_days', value);
      expect(await services.retention.run()).toMatchObject({ retentionDays: 90, trips: 1 });
    },
  );

  it('[RN-70] cleans the technical tables: expired sessions and reset links, login attempts after a day', async () => {
    const { services, memory, clock, ago } = world();
    const later = (ms: number) => new Date(clock().getTime() + ms);
    const session = (expiresAt: Date) => ({
      id: BigInt(memory.sessions.length + 100),
      userId: 1n,
      tokenFamily: `family-${memory.sessions.length}`,
      tokenHash: `hash-${memory.sessions.length}`,
      expiresAt,
      revokedAt: null,
      createdAt: ago(31 * DAY),
      deviceId: null,
    });
    memory.sessions.push(session(ago(1)), session(clock()), session(later(1)));
    const reset = (id: bigint, expiresAt: Date) => ({
      id,
      userId: 1n,
      tokenHash: `reset-${id}`,
      expiresAt,
      usedAt: null,
      createdAt: ago(DAY),
    });
    memory.resets.push(reset(1n, ago(1)), reset(2n, later(1)));
    const attempt = (createdAt: Date) => ({ email: 'ana@test.local', ip: '1.1.1.1', succeeded: false, createdAt });
    memory.attempts.push(attempt(ago(DAY + 1)), attempt(ago(DAY)), attempt(ago(1)));

    expect(await services.retention.run()).toEqual({
      retentionDays: 90,
      trips: 1,
      notifications: 1,
      sessions: 2,
      passwordResets: 1,
      loginAttempts: 1,
    });
    expect(memory.sessions.map((s) => s.expiresAt)).toEqual([later(1)]);
    expect(memory.resets.map((r) => r.id)).toEqual([2n]);
    expect(memory.attempts.map((a) => a.createdAt)).toEqual([ago(DAY), ago(1)]);
  });

  it('[H-05] running twice deletes nothing the second time, and each run is logged', async () => {
    const { services, logLines } = world();
    await services.retention.run();
    expect(await services.retention.run()).toEqual({
      retentionDays: 90,
      trips: 0,
      notifications: 0,
      sessions: 0,
      passwordResets: 0,
      loginAttempts: 0,
    });
    expect(logLines.filter((line) => line.msg === 'data retention done')).toMatchObject([
      { level: 30, trips: 1, notifications: 1 },
      { level: 30, trips: 0, notifications: 0 },
    ]);
  });

  it('[H-05] runs every night at 3:00 of the jobs time zone', async () => {
    const { services, memory } = world();
    const jobs = createJobs(services, { ...testConfig(), JOBS_TIME_ZONE: 'America/Montevideo' });
    expect(jobs.map((item) => item.name)).toEqual([
      'dataRetentionJob',
      'endTrialsJob',
      'monthlyCloseJob',
      'membershipDueJob',
      'closeStaleTripsJob',
      'delayedTripsJob',
      'feeRemindersJob',
    ]);
    const job = jobs[0];
    expect(job!.nextRun(new Date('2026-12-16T12:00:00Z'))).toEqual(new Date('2026-12-17T06:00:00Z'));
    await job!.run();
    expect(memory.history.trips).toHaveLength(2);
  });
});
