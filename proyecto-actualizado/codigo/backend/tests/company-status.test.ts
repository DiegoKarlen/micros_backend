import { describe, expect, it } from 'vitest';
import { tripWorld } from './helpers/trips';

/** Una empresa con su conductor, su administradora y una familia, y un administrador del sistema. */
async function statusWorld() {
  const world = await tripWorld();
  const system = await world.userWith([]);
  world.memory.makeSystemAdmin(system.userId);
  const guardian = await world.userWith(['GUARDIAN']);
  const setStatus = (status: unknown, companyId: bigint | string = world.company.id) =>
    world.api().patch(`/api/v1/admin/companies/${companyId}/status`).set(world.bearer(system.token)).send({ status });
  const brief = (body: { status: string; suspensionReason: string | null }) => [body.status, body.suspensionReason];
  const statusRows = () =>
    world.memory.changeLog
      .filter((one) => one.entity === 'company' && one.entityId === world.company.id)
      .map((one) => [one.userId, one.before, one.after]);
  return { ...world, system, guardian, setStatus, brief, statusRows };
}

describe('estado de la empresa (P-02, RN-05, D-56)', () => {
  it('[P-02] suspending takes effect at once: nobody gets in, the realtime is cut, and it goes to the change log', async () => {
    const world = await statusWorld();
    expect((await world.client.get('/vehicles')).status).toBe(200);
    const response = await world.setStatus('SUSPENDED');
    expect(response.status).toBe(200);
    expect(world.brief(response.body)).toEqual(['SUSPENDED', 'MANUAL']);
    expect(response.body.id).toBe(world.company.id.toString());
    expect(world.memory.suspensions.get(world.company.id)).toEqual({
      suspendedAt: new Date('2026-12-16T12:00:00Z'),
      suspensionReason: 'MANUAL',
    });
    expect(world.statusRows()).toEqual([
      [
        world.system.userId,
        { status: 'ACTIVE', suspensionReason: null },
        { status: 'SUSPENDED', suspensionReason: 'MANUAL' },
      ],
    ]);
    // Con el mismo token, al instante.
    for (const [user, path] of [
      [world.admin, '/companies/current'],
      [world.driver, '/trips/today'],
      [world.guardian, '/passengers'],
    ] as const) {
      const refused = await world.as(user).get(path);
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('COMPANY_UNAVAILABLE');
    }
    const users = [world.admin.userId, world.driver.userId, world.guardian.userId].sort((a, b) => Number(a - b));
    expect(world.realtime.disconnected).toEqual(users.map((id) => `user:${id}`));
    // Repetirlo no cambia nada ni deja otra fila.
    expect(world.brief((await world.setStatus('SUSPENDED')).body)).toEqual(['SUSPENDED', 'MANUAL']);
    expect(world.statusRows()).toHaveLength(1);
    expect(world.realtime.disconnected).toHaveLength(3);
  });

  it('[P-02] [RN-05] whoever has another active company keeps working in that one', async () => {
    const world = await statusWorld();
    const other = world.memory.createCompany({ name: 'Otra activa' });
    world.memory.addCompany(world.driver.userId, { id: other.id, roles: ['DRIVER'] });
    await world.setStatus('INACTIVE');
    const chosen = await world
      .api()
      .post('/api/v1/auth/active-company')
      .set(world.bearer(world.driver.token))
      .send({ companyId: other.id.toString() });
    expect(chosen.status).toBe(200);
    const token = chosen.body.tokens.accessToken as string;
    expect((await world.api().get('/api/v1/companies/current').set(world.bearer(token))).body.id).toBe(
      other.id.toString(),
    );
    expect((await world.api().get('/api/v1/trips/today').set(world.bearer(token))).status).toBe(200);
  });

  it('[P-02] reactivating goes back to active, or to trial if the trial has not ended in its day', async () => {
    const world = await statusWorld();
    await world.setStatus('SUSPENDED');
    const back = await world.setStatus('ACTIVE');
    expect(world.brief(back.body)).toEqual(['ACTIVE', null]);
    expect(world.memory.suspensions.get(world.company.id)).toEqual({ suspendedAt: null, suspensionReason: null });
    expect((await world.client.get('/vehicles')).status).toBe(200);
    // Activa sobre activa: nada.
    await world.setStatus('ACTIVE');
    expect(world.statusRows()).toHaveLength(2);

    // En prueba, aunque su prueba ya terminó: reactivar no la pasa a activa (eso lo hace el fin de la prueba, con su período).
    const waiting = world.memory.createCompany({ name: 'Espera', status: 'TRIAL', trialEndsOn: '2026-12-16' });
    expect(world.brief((await world.setStatus('ACTIVE', waiting.id)).body)).toEqual(['TRIAL', null]);
    // La prueba termina el 17/12 en Montevideo: el 16/12 a las 9 todavía está en prueba.
    const trial = world.memory.createCompany({ name: 'En prueba', status: 'TRIAL', trialEndsOn: '2026-12-17' });
    await world.setStatus('INACTIVE', trial.id);
    expect(world.brief((await world.setStatus('ACTIVE', trial.id)).body)).toEqual(['TRIAL', null]);
    // La prueba terminó hoy: queda activa (el fin de la prueba le crea el período al pasar a activa).
    const ended = world.memory.createCompany({ name: 'Terminó', status: 'SUSPENDED', trialEndsOn: '2026-12-16' });
    expect(world.brief((await world.setStatus('ACTIVE', ended.id)).body)).toEqual(['ACTIVE', null]);
  });

  it('[P-02] [D-56] suspending by hand one suspended for non-payment leaves it suspended by hand', async () => {
    const world = await statusWorld();
    world.memory.companies.find((one) => one.id === world.company.id)!.status = 'SUSPENDED';
    world.memory.suspensions.set(world.company.id, {
      suspendedAt: new Date('2026-12-10T12:00:00Z'),
      suspensionReason: 'NONPAYMENT',
    });
    expect(world.brief((await world.setStatus('SUSPENDED')).body)).toEqual(['SUSPENDED', 'MANUAL']);
    // Sigue contando desde la primera suspensión.
    expect(world.memory.suspensions.get(world.company.id)!.suspendedAt).toEqual(new Date('2026-12-10T12:00:00Z'));
    expect(world.statusRows()).toEqual([
      [
        world.system.userId,
        { status: 'SUSPENDED', suspensionReason: 'NONPAYMENT' },
        { status: 'SUSPENDED', suspensionReason: 'MANUAL' },
      ],
    ]);
    // De baja: ni fecha ni motivo de suspensión.
    expect(world.brief((await world.setStatus('INACTIVE')).body)).toEqual(['INACTIVE', null]);
    expect(world.memory.suspensions.get(world.company.id)).toEqual({ suspendedAt: null, suspensionReason: null });
  });

  it('[P-02] with a trip in progress, suspending lets it finish but no new one starts', async () => {
    const world = await statusWorld();
    const first = await world.activeRoute([['Ana', 'A']]);
    const second = await world.activeRoute([['Leo', 'B']]);
    const trip = (await world.start(first.id)).body;
    await world.setStatus('SUSPENDED');
    // Sigue con su viaje: lo ve, marca y lo termina.
    expect((await world.driverClient.get(`/trips/${trip.id}`)).status).toBe(200);
    const ana = trip.passengers[0].id;
    const marked = await world.driverClient.post(`/trips/${trip.id}/marks`, {
      marks: [
        {
          tripPassengerId: ana,
          status: 'BOARDED',
          clientId: crypto.randomUUID(),
          capturedAt: '2026-12-16T12:01:00.000Z',
        },
      ],
    });
    expect(marked.status).toBe(200);
    // Lo demás de la empresa no: tampoco iniciar otro viaje.
    const refused = await world.start(second.id, crypto.randomUUID());
    expect(refused.status).toBe(404);
    expect(refused.body.error.code).toBe('COMPANY_UNAVAILABLE');
    expect((await world.driverClient.get('/trips/today')).body.error.code).toBe('COMPANY_UNAVAILABLE');
    // La administradora no entra.
    expect((await world.client.get(`/trips/${trip.id}`)).body.error.code).toBe('COMPANY_UNAVAILABLE');
    // Al renovar el token sigue con la empresa del viaje, para terminarlo.
    const renewed = await world.api().post('/api/v1/auth/refresh').send({ refreshToken: world.driver.refreshToken });
    expect(renewed.status).toBe(200);
    const token = renewed.body.accessToken as string;
    expect((await world.api().post(`/api/v1/trips/${trip.id}/finish`).set(world.bearer(token)).send({})).status).toBe(
      200,
    );
    // Terminado el viaje, ya no entra.
    expect((await world.driverClient.get(`/trips/${trip.id}`)).body.error.code).toBe('COMPANY_UNAVAILABLE');
  });

  it('[P-02] only active, suspended or inactive; a company that does not exist is 404', async () => {
    const world = await statusWorld();
    for (const status of ['TRIAL', 'CLOSED', undefined]) {
      const response = await world.setStatus(status);
      expect(response.status).toBe(400);
      expect(response.body.error.fields).toEqual({ status: 'Elegí activa, suspendida o de baja.' });
    }
    expect((await world.setStatus('SUSPENDED', 999_999n)).status).toBe(404);
    expect(world.statusRows()).toEqual([]);
  });
});
