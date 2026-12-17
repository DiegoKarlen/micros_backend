import { describe, expect, it } from 'vitest';
import { createJobs } from '../src/jobs';
import type { CompanyRecord } from '../src/repositories/company.repository';
import { testConfig, testServices } from './helpers/app';

/** El reloj está en 2026-12-16 12:00 UTC: 09:00 del 16/12 en Montevideo. */
function world() {
  const context = testServices();
  const { memory } = context;
  const trial = (data: Partial<CompanyRecord>) =>
    memory.createCompany({ status: 'TRIAL', trialEndsOn: '2026-12-16', billingDay: 16, ...data });
  /** Pasajeros que cuentan para la franja (activados y no dados de baja), más dos que no cuentan. */
  const withPassengers = (company: CompanyRecord, count: number) => {
    for (let n = 0; n < count; n++) memory.addPassenger(company.id, { status: 'READY', activatedAt: new Date() });
    memory.addPassenger(company.id, { status: 'INACTIVE', activatedAt: new Date() });
    memory.addPassenger(company.id, { status: 'WAITING_FOR_FAMILY', activatedAt: null });
  };
  const small = memory.addPriceTier({ minPassengers: 1, maxPassengers: 10, priceUsd: '30.00' });
  const large = memory.addPriceTier({ minPassengers: 11, maxPassengers: null, priceUsd: '80.00' });
  const periodsOf = (company: CompanyRecord) =>
    memory.periods
      .filter((period) => period.companyId === company.id)
      .map(({ id: _id, companyId: _c, ...rest }) => rest);
  return { ...context, trial, withPassengers, small, large, periodsOf };
}

describe('fin de la prueba (P-14, D-42)', () => {
  it('[P-14] the company whose trial ended becomes active; one still in trial or not in trial is left as is', async () => {
    const context = world();
    const { services, memory, trial } = context;
    const endsToday = trial({ trialEndsOn: '2026-12-16' });
    const endedBefore = trial({ trialEndsOn: '2026-12-01' });
    const endsTomorrow = trial({ trialEndsOn: '2026-12-17' });
    const suspended = memory.createCompany({ status: 'SUSPENDED', trialEndsOn: '2026-12-01' });

    expect(await services.membership.endTrials()).toEqual({ activated: 2, withoutPeriod: 0 });
    expect([endsToday, endedBefore, endsTomorrow, suspended].map((company) => company.status)).toEqual([
      'ACTIVE',
      'ACTIVE',
      'TRIAL',
      'SUSPENDED',
    ]);
    // Cada paso a activa queda en el registro de cambios, hecho por el sistema (E-09, 17/12).
    expect(memory.changeLog).toEqual(
      [endsToday, endedBefore].map((company) => ({
        id: expect.any(BigInt),
        companyId: company.id,
        userId: null,
        entity: 'company',
        entityId: company.id,
        action: 'UPDATE',
        before: { status: 'TRIAL' },
        after: { status: 'ACTIVE' },
        createdAt: context.clock(),
      })),
    );
  });

  it('[P-14] [RNF-19] the trial ends when the day of the company starts, in its time zone', async () => {
    const { services, trial, clock } = world();
    // 12:00 UTC: en Kiritimati (UTC+14) ya es el 17/12; en Montevideo (UTC-3), todavía el 16/12.
    const kiritimati = trial({ timeZone: 'Pacific/Kiritimati', trialEndsOn: '2026-12-17' });
    const montevideo = trial({ timeZone: 'America/Montevideo', trialEndsOn: '2026-12-17' });
    await services.membership.endTrials();
    expect([kiritimati.status, montevideo.status]).toEqual(['ACTIVE', 'TRIAL']);

    // 02:59 UTC del 17/12 son las 23:59 del 16/12 en Montevideo; 03:00 UTC, la medianoche del 17/12.
    clock.advance(15 * 60 * 60 * 1000 - 60 * 1000);
    await services.membership.endTrials();
    expect(montevideo.status).toBe('TRIAL');
    clock.advance(60 * 1000);
    await services.membership.endTrials();
    expect(montevideo.status).toBe('ACTIVE');
  });

  it('[P-14] [D-42] [P-15] creates its first period: from the first due date on, paid in advance, with the tier of its passengers', async () => {
    const { services, trial, withPassengers, small, large, periodsOf } = world();
    // Se registró el 16/11 con 30 días de prueba: vence cada 16 y el primer período empieza hoy.
    const today = trial({ trialEndsOn: '2026-12-16', billingDay: 16 });
    withPassengers(today, 3);
    // Como el ejemplo de P-14: se registró un 22, así que el primer vencimiento es el 22.
    const on22 = trial({ trialEndsOn: '2026-12-10', billingDay: 22 });
    withPassengers(on22, 11);
    // Vence el 31: en noviembre, el 30, y el período termina el 30/12, antes del vencimiento del 31/12.
    const on31 = trial({ trialEndsOn: '2026-11-30', billingDay: 31 });
    withPassengers(on31, 10);

    expect(await services.membership.endTrials()).toEqual({ activated: 3, withoutPeriod: 0 });
    expect(periodsOf(today)).toEqual([
      {
        startsOn: '2026-12-16',
        endsOn: '2027-01-15',
        dueOn: '2026-12-16',
        priceTierId: small.id,
        peakPassengers: 3,
        amountUsd: '30.00',
      },
    ]);
    expect(periodsOf(on22)).toEqual([
      {
        startsOn: '2026-12-22',
        endsOn: '2027-01-21',
        dueOn: '2026-12-22',
        priceTierId: large.id,
        peakPassengers: 11,
        amountUsd: '80.00',
      },
    ]);
    expect(periodsOf(on31)).toEqual([
      {
        startsOn: '2026-11-30',
        endsOn: '2026-12-30',
        dueOn: '2026-11-30',
        priceTierId: small.id,
        peakPassengers: 10,
        amountUsd: '30.00',
      },
    ]);
  });

  it('[RN-11] uses the tier in force on the first day of the period', async () => {
    const { services, memory, trial, withPassengers, small, periodsOf } = world();
    // La de $30 deja de valer el 21/12; desde el 22/12 vale una nueva de $35.
    small.validTo = '2026-12-21';
    const next = memory.addPriceTier({
      minPassengers: 1,
      maxPassengers: 10,
      priceUsd: '35.00',
      validFrom: '2026-12-22',
    });
    const before = trial({ trialEndsOn: '2026-12-16', billingDay: 21 });
    const after = trial({ trialEndsOn: '2026-12-16', billingDay: 22 });
    withPassengers(before, 1);
    withPassengers(after, 1);
    await services.membership.endTrials();
    expect(periodsOf(before)[0]).toMatchObject({ startsOn: '2026-12-21', priceTierId: small.id, amountUsd: '30.00' });
    expect(periodsOf(after)[0]).toMatchObject({ startsOn: '2026-12-22', priceTierId: next.id, amountUsd: '35.00' });
  });

  it('[P-14] a company without passengers pays the lowest tier in force (17/12)', async () => {
    const { services, memory, trial, small, periodsOf } = world();
    // Una franja más barata que ya no vale, y otra que todavía no empezó: no cuentan.
    memory.addPriceTier({ minPassengers: 0, maxPassengers: 0, priceUsd: '10.00', validTo: '2026-12-15' });
    memory.addPriceTier({ minPassengers: 0, maxPassengers: 0, priceUsd: '12.00', validFrom: '2026-12-17' });
    const empty = trial({});
    expect(await services.membership.endTrials()).toEqual({ activated: 1, withoutPeriod: 0 });
    expect(periodsOf(empty)).toEqual([
      expect.objectContaining({ priceTierId: small.id, peakPassengers: 0, amountUsd: '30.00' }),
    ]);
  });

  it('[P-14] with no tier in force at all it still leaves the trial, and the error stays in the log', async () => {
    const { services, memory, trial, periodsOf, logLines } = world();
    memory.priceTiers.length = 0;
    const empty = trial({});
    expect(await services.membership.endTrials()).toEqual({ activated: 1, withoutPeriod: 1 });
    expect(empty.status).toBe('ACTIVE');
    expect(periodsOf(empty)).toEqual([]);
    expect(logLines).toContainEqual(
      expect.objectContaining({
        level: 50,
        msg: 'no price tier for the first membership period',
        companyId: empty.id.toString(),
        passengers: 0,
        startsOn: '2026-12-16',
      }),
    );
    expect(logLines).toContainEqual(expect.objectContaining({ msg: 'trials ended', activated: 1, withoutPeriod: 1 }));
  });

  it('[P-14] running it twice, or in two servers at once, activates and charges once', async () => {
    const { services, memory, trial, withPassengers, periodsOf } = world();
    const company = trial({});
    withPassengers(company, 2);
    const stale = await memory.repositories.membership.findTrialsEndingBy('2026-12-17');
    await services.membership.endTrials();
    // El otro servidor leyó la lista antes de que esta corrida la pasara a activa.
    memory.repositories.membership.findTrialsEndingBy = async () => stale;
    expect(await services.membership.endTrials()).toEqual({ activated: 0, withoutPeriod: 0 });
    expect(periodsOf(company)).toHaveLength(1);
    expect(memory.changeLog).toHaveLength(1);
  });

  it('[P-14] an existing period starting that day is kept', async () => {
    const { services, memory, trial, withPassengers, small, periodsOf } = world();
    const company = trial({});
    withPassengers(company, 2);
    await memory.repositories.membership.createPeriod(
      { companyId: company.id },
      {
        startsOn: '2026-12-16',
        endsOn: '2027-01-15',
        dueOn: '2026-12-16',
        priceTierId: small.id,
        peakPassengers: 7,
        amountUsd: '30.00',
      },
    );
    await services.membership.endTrials();
    expect(periodsOf(company)).toEqual([expect.objectContaining({ peakPassengers: 7 })]);
  });

  it('[P-14] if the period cannot be saved, the company stays in trial and the next run tries again', async () => {
    const { services, memory, trial, withPassengers, periodsOf } = world();
    const company = trial({});
    withPassengers(company, 2);
    const createPeriod = memory.repositories.membership.createPeriod;
    memory.repositories.membership.createPeriod = async () => {
      throw new Error('database down');
    };
    await expect(services.membership.endTrials()).rejects.toThrow('database down');
    expect(company.status).toBe('TRIAL');
    expect(memory.changeLog).toEqual([]);

    memory.repositories.membership.createPeriod = createPeriod;
    await services.membership.endTrials();
    expect(company.status).toBe('ACTIVE');
    expect(periodsOf(company)).toHaveLength(1);
  });

  it('[P-14] endTrialsJob runs at the start of every hour', async () => {
    const { services, trial } = world();
    const job = createJobs(services, testConfig()).find((item) => item.name === 'endTrialsJob')!;
    expect(job.nextRun(new Date('2026-12-16T12:00:00.000Z'))).toEqual(new Date('2026-12-16T13:00:00.000Z'));
    expect(job.nextRun(new Date('2026-12-16T12:59:59.999Z'))).toEqual(new Date('2026-12-16T13:00:00.000Z'));
    expect(job.nextRun(new Date('2026-12-16T23:30:00.000Z'))).toEqual(new Date('2026-12-17T00:00:00.000Z'));
    const company = trial({});
    expect(await job.run()).toEqual({ activated: 1, withoutPeriod: 0 });
    expect(company.status).toBe('ACTIVE');
  });
});
