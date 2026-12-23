import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { DEFAULT_FEE_SETTINGS } from '../src/services/fee.service';
import { companyWorld } from './helpers/companies';

async function feeWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const as = world.bearer(admin.token);
  const api = {
    get: (token = admin.token) => world.api().get('/api/v1/fees/settings').set(world.bearer(token)),
    put: (body: object, token = admin.token) =>
      world.api().put('/api/v1/fees/settings').set(world.bearer(token)).send(body),
  };
  return { ...world, admin, as, fees: api };
}

const settings = {
  enabled: true,
  dueDay: 5,
  reminderDaysBefore: 2,
  remindOnDueDay: false,
  repeatEveryDays: 7,
  reminderTime: '18:30',
  reminderText: 'La cuota vence pronto.',
  driverPermission: 'VIEW',
};

describe('configuración de las mensualidades (C-01)', () => {
  it('[C-01] [RN-60] starts off in every new company, with the base settings', async () => {
    const world = await feeWorld();
    const response = await world.fees.get();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      enabled: false,
      dueDay: 10,
      reminderDaysBefore: 3,
      remindOnDueDay: true,
      repeatEveryDays: 3,
      reminderTime: '09:00',
      reminderText:
        'Hola, te recordamos que se acerca el vencimiento de la cuota del micro. Si ya la pagaste, no tengas en cuenta este mensaje.',
      driverPermission: 'NONE',
    });
    expect({ enabled: false, ...DEFAULT_FEE_SETTINGS }).toEqual(response.body);
  });

  it('[C-01] [C-02] [C-06] [C-07] [C-12] turns it on with its due day, reminders, text and driver permission, in the change log', async () => {
    const world = await feeWorld();
    const saved = await world.fees.put({ ...settings, reminderText: '  La cuota vence pronto.  ' });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual(settings);
    expect((await world.fees.get()).body).toEqual(settings);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.admin.userId,
      entity: 'fee_settings',
      entityId: world.company.id,
      action: 'UPDATE',
      before: { enabled: false, ...DEFAULT_FEE_SETTINGS },
      after: settings,
    });

    // La otra empresa sigue con lo suyo (RN-08).
    const stranger = await world.userWith(['ADMIN'], world.other.id);
    expect((await world.fees.get(stranger.token)).body.enabled).toBe(false);
  });

  it('[C-01] turning it off keeps the settings; saving the same again logs nothing', async () => {
    const world = await feeWorld();
    await world.fees.put(settings);
    const off = await world.fees.put({ ...settings, enabled: false });
    expect(off.body).toEqual({ ...settings, enabled: false });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      before: settings,
      after: { ...settings, enabled: false },
    });
    const logged = world.memory.changeLog.length;
    expect((await world.fees.put({ ...settings, enabled: false })).body).toEqual({ ...settings, enabled: false });
    expect(world.memory.changeLog).toHaveLength(logged);
    expect((await world.fees.put(settings)).body).toEqual(settings);
    expect(world.memory.changeLog).toHaveLength(logged + 1);
  });

  it('[C-02] [C-06] the due day goes from 1 to 28, and the reminders within their limits', async () => {
    const world = await feeWorld();
    const fieldsOf = async (body: object) => {
      const response = await world.fees.put({ ...settings, ...body });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.message).toBe(messages.validation);
      return response.body.error.fields;
    };
    expect(await fieldsOf({ dueDay: 0 })).toEqual({ dueDay: 'Elegí un día del 1 al 28.' });
    expect(await fieldsOf({ dueDay: 29 })).toEqual({ dueDay: 'Elegí un día del 1 al 28.' });
    expect(await fieldsOf({ dueDay: 2.5 })).toEqual({ dueDay: 'Elegí un día del 1 al 28.' });
    expect(await fieldsOf({ reminderDaysBefore: 16 })).toEqual({ reminderDaysBefore: 'Elegí de 0 a 15 días.' });
    expect(await fieldsOf({ reminderDaysBefore: -1 })).toEqual({ reminderDaysBefore: 'Elegí de 0 a 15 días.' });
    expect(await fieldsOf({ repeatEveryDays: 31 })).toEqual({ repeatEveryDays: 'Elegí de 0 a 30 días.' });
    expect(await fieldsOf({ reminderTime: '24:00' })).toEqual({ reminderTime: 'Escribí la hora así: 09:00.' });
    expect(await fieldsOf({ reminderText: '   ' })).toEqual({ reminderText: 'Escribí el texto del recordatorio.' });
    expect(await fieldsOf({ reminderText: 'x'.repeat(501) })).toEqual({
      reminderText: 'El texto puede tener hasta 500 letras.',
    });
    expect(await fieldsOf({ driverPermission: 'ALL' })).toEqual({
      driverPermission: 'Elegí qué puede hacer el conductor con las cuotas.',
    });

    for (const edge of [
      { dueDay: 1, reminderDaysBefore: 0, repeatEveryDays: 0, reminderTime: '00:00' },
      { dueDay: 28, reminderDaysBefore: 15, repeatEveryDays: 30, reminderTime: '23:59', reminderText: 'x'.repeat(500) },
    ]) {
      const response = await world.fees.put({ ...settings, ...edge });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...settings, ...edge });
    }
  });

  it('[C-01] [A-11] only the company administrator configures it', async () => {
    const world = await feeWorld();
    const driver = await world.userWith(['DRIVER']);
    expect((await world.fees.get(driver.token)).status).toBe(403);
    expect((await world.fees.put(settings, driver.token)).status).toBe(403);
    expect((await world.fees.get()).body.enabled).toBe(false);
  });
});
