import { describe, expect, it } from 'vitest';
import { PARAMETERS } from '../src/lib/parameters';
import { parameterMessages } from '../src/services/parameter.service';
import { companyWorld } from './helpers/companies';

async function parametersWorld() {
  const world = companyWorld();
  const admin = await world.userWith([]);
  world.memory.makeSystemAdmin(admin.userId);
  const as = world.bearer(admin.token);
  const list = () => world.api().get('/api/v1/admin/parameters').set(as);
  const put = (key: string, body: object) => world.api().put(`/api/v1/admin/parameters/${key}`).set(as).send(body);
  return { ...world, admin, list, put };
}

describe('parámetros del sistema (P-09, D-56)', () => {
  it('[P-09] the table of doc 5, each one with its unit, range, default and current value', () => {
    expect(PARAMETERS.map(({ key, unit, defaultValue, min, max }) => [key, unit, defaultValue, min, max])).toEqual([
      ['gps_interval_seconds', 'seconds', 5, 1, 60],
      ['arriving_minutes_default', 'minutes', 5, 1, 30],
      ['arriving_fallback_meters', 'meters', 200, 50, 2000],
      ['delayed_trip_minutes', 'minutes', 15, 1, 59],
      ['arrival_suggestion_radius_meters', 'meters', 50, 10, 500],
      ['data_retention_days', 'days', 90, 1, 365],
      ['trial_days', 'days', 30, 0, 365],
      ['membership_grace_days', 'days', 5, 0, 60],
      ['invitation_valid_days', 'days', 7, 1, 60],
      ['mark_confirm_seconds', 'seconds', 8, 0, 30],
    ]);
  });

  it('[P-09] lists every parameter with its default and current value; an unloaded one shows its default', async () => {
    const world = await parametersWorld();
    world.memory.parameters.set('trial_days', '10');
    world.memory.parameters.set('mark_confirm_seconds', 'roto');
    const response = await world.list();
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(10);
    expect(response.body.data[0]).toEqual({
      key: 'gps_interval_seconds',
      description: 'Intervalo del GPS (V-12)',
      unit: 'seconds',
      value: 5,
      defaultValue: 5,
      min: 1,
      max: 60,
      updatedAt: null,
      updatedBy: null,
    });
    const byKey = Object.fromEntries(
      response.body.data.map((one: { key: string; value: number; defaultValue: number; updatedAt: string | null }) => [
        one.key,
        [one.value, one.defaultValue, one.updatedAt],
      ]),
    );
    expect(byKey.trial_days).toEqual([10, 30, '2026-12-01T12:00:00.000Z']);
    // Un valor guardado que no es un número entero muestra el de por defecto.
    expect(byKey.mark_confirm_seconds).toEqual([8, 8, '2026-12-01T12:00:00.000Z']);
  });

  it('[P-09] changing one saves it with who and when, leaves it in the change log, and applies it at once', async () => {
    const world = await parametersWorld();
    expect(await world.services.parameters.getNonNegativeInteger('trial_days', 30)).toBe(30);
    const response = await world.put('trial_days', { value: 0 });
    expect(response.status).toBe(200);
    const me = world.memory.users.find((one) => one.id === world.admin.userId)!;
    expect(response.body).toMatchObject({
      key: 'trial_days',
      value: 0,
      defaultValue: 30,
      updatedAt: '2026-12-16T12:00:00.000Z',
      updatedBy: { id: world.admin.userId.toString(), firstName: me.firstName, lastName: me.lastName },
    });
    expect(world.memory.parameters.get('trial_days')).toBe('0');
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: null,
      userId: world.admin.userId,
      entity: 'parameter',
      entityId: 0n,
      action: 'UPDATE',
      before: { key: 'trial_days', value: '30' },
      after: { key: 'trial_days', value: '0' },
    });
    // Sin esperar el minuto de la caché.
    expect(await world.services.parameters.getNonNegativeInteger('trial_days', 30)).toBe(0);
    // Uno que no estaba cargado: antes era null.
    await world.put('gps_interval_seconds', { value: 60 });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      before: { key: 'gps_interval_seconds', value: null },
      after: { key: 'gps_interval_seconds', value: '60' },
    });
  });

  it('[P-09] a value that does not work is an error and changes nothing; only the parameters of the table exist', async () => {
    const world = await parametersWorld();
    const logged = world.memory.changeLog.length;
    for (const [key, value] of [
      ['membership_grace_days', -3],
      ['membership_grace_days', 61],
      ['gps_interval_seconds', 0],
    ] as const) {
      const response = await world.put(key, { value });
      expect(response.status).toBe(400);
      const definition = PARAMETERS.find((one) => one.key === key)!;
      const message = parameterMessages.outOfRange(definition.min, definition.max);
      expect(response.body.error).toEqual({ code: 'VALIDATION_ERROR', message, fields: { value: message } });
    }
    expect(parameterMessages.outOfRange(0, 60)).toBe('Tiene que ser un número entero entre 0 y 60.');
    for (const value of [2.5, '5', null]) {
      const response = await world.put('trial_days', { value });
      expect(response.status).toBe(400);
      expect(response.body.error.fields).toEqual({ value: 'Poné un número entero.' });
    }
    // Los bordes del rango sí valen.
    expect((await world.put('membership_grace_days', { value: 60 })).status).toBe(200);
    expect((await world.put('gps_interval_seconds', { value: 1 })).status).toBe(200);
    expect((await world.put('otra_cosa', { value: 1 })).status).toBe(404);
    expect(world.memory.changeLog.length).toBe(logged + 2);
    expect(world.memory.parameters.has('otra_cosa')).toBe(false);
  });
});
