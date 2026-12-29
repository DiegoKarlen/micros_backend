import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES } from '@micros/shared';
import { messages } from '../src/lib/errors';
import { authApp } from './helpers/auth';

async function deviceWorld() {
  const world = authApp();
  const ana = await world.register(1);
  const devices = {
    register: (body: object, token = ana.tokens.accessToken) =>
      world.api().post('/api/v1/me/devices').set(world.bearer(token)).send(body),
    remove: (pushToken: string, token = ana.tokens.accessToken) =>
      world
        .api()
        .delete(`/api/v1/me/devices/${encodeURIComponent(pushToken)}`)
        .set(world.bearer(token)),
  };
  const preferences = {
    get: (token = ana.tokens.accessToken) =>
      world.api().get('/api/v1/me/notification-preferences').set(world.bearer(token)),
    put: (body: object, token = ana.tokens.accessToken) =>
      world.api().put('/api/v1/me/notification-preferences').set(world.bearer(token)).send(body),
  };
  return { ...world, ana, devices, preferences };
}

const allOn = Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, true]));

describe('dispositivos (A-12)', () => {
  it('[A-12] registers the push token for this session, and logging out removes it', async () => {
    const world = await deviceWorld();
    const response = await world.devices.register({ pushToken: ' ExponentPushToken[abc] ', platform: 'ANDROID' });
    expect(response.status).toBe(204);
    expect(world.memory.devices).toEqual([
      {
        id: expect.any(BigInt),
        userId: BigInt(world.ana.me.id),
        pushToken: 'ExponentPushToken[abc]',
        platform: 'ANDROID',
        lastUsedAt: new Date('2026-12-16T12:00:00Z'),
      },
    ]);
    expect(world.memory.sessions[0]!.deviceId).toBe(world.memory.devices[0]!.id);

    // Repetirlo solo actualiza cuándo se usó.
    world.clock.advance(60_000);
    await world.devices.register({ pushToken: 'ExponentPushToken[abc]', platform: 'ANDROID' });
    expect(world.memory.devices).toHaveLength(1);
    expect(world.memory.devices[0]!.lastUsedAt).toEqual(new Date('2026-12-16T12:01:00Z'));

    await world.api().post('/api/v1/auth/logout').set(world.bearer(world.ana.tokens.accessToken));
    expect(world.memory.devices).toEqual([]);
  });

  it('[A-12] a new token for the same session replaces the old one', async () => {
    const world = await deviceWorld();
    await world.devices.register({ pushToken: 'viejo', platform: 'IOS' });
    await world.devices.register({ pushToken: 'nuevo', platform: 'IOS' });
    expect(world.memory.devices.map((one) => one.pushToken)).toEqual(['nuevo']);
    expect(world.memory.sessions[0]!.deviceId).toBe(world.memory.devices[0]!.id);
  });

  it('[A-12] another account on the same phone takes the token; the first one logging out does not remove it', async () => {
    const world = await deviceWorld();
    const beto = await world.register(2);
    await world.devices.register({ pushToken: 'compartido', platform: 'ANDROID' });
    await world.devices.register({ pushToken: 'compartido', platform: 'ANDROID' }, beto.tokens.accessToken);
    expect(world.memory.devices.map((one) => [one.pushToken, one.userId])).toEqual([
      ['compartido', BigInt(beto.me.id)],
    ]);
    await world.api().post('/api/v1/auth/logout').set(world.bearer(world.ana.tokens.accessToken));
    expect(world.memory.devices).toHaveLength(1);
  });

  it('[A-12] removes only my own token, and an unknown one changes nothing', async () => {
    const world = await deviceWorld();
    const beto = await world.register(2);
    await world.devices.register({ pushToken: 'de/ana', platform: 'WEB' });
    await world.devices.register({ pushToken: 'de-beto', platform: 'IOS' }, beto.tokens.accessToken);
    expect((await world.devices.remove('de-beto')).status).toBe(204);
    expect((await world.devices.remove('no-existe')).status).toBe(204);
    expect(world.memory.devices.map((one) => one.pushToken)).toEqual(['de/ana', 'de-beto']);
    expect((await world.devices.remove('de/ana')).status).toBe(204);
    expect(world.memory.devices.map((one) => one.pushToken)).toEqual(['de-beto']);
  });

  it('[A-12] says what is wrong, and needs a session', async () => {
    const world = await deviceWorld();
    const wrong = await world.devices.register({ pushToken: '  ', platform: 'PHONE' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { pushToken: 'Falta el token de push.', platform: 'Elegí el tipo de dispositivo.' },
    });
    const long = await world.devices.register({ pushToken: 'x'.repeat(256), platform: 'IOS' });
    expect(long.body.error.fields).toEqual({ pushToken: 'El token de push puede tener hasta 255 letras.' });
    expect((await world.devices.register({ pushToken: 'x'.repeat(255), platform: 'IOS' })).status).toBe(204);
    expect((await world.api().post('/api/v1/me/devices').send({ pushToken: 'a', platform: 'IOS' })).status).toBe(401);
    expect((await world.api().delete('/api/v1/me/devices/a')).status).toBe(401);
  });
});

describe('preferencias de avisos (F-13, RN-51, RN-53)', () => {
  it('[F-13] [RN-51] everything on and 5 minutes for «arriving» until the person changes it', async () => {
    const world = await deviceWorld();
    const response = await world.preferences.get();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ arrivingNoticeMinutes: 5, types: allOn });
  });

  it('[F-13] [RN-53] turns each type off or on, changing only what comes', async () => {
    const world = await deviceWorld();
    const off = await world.preferences.put({ types: { BOARDED: false, FEE: false } });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ arrivingNoticeMinutes: 5, types: { ...allOn, BOARDED: false, FEE: false } });
    const minutes = await world.preferences.put({ arrivingNoticeMinutes: 12, types: { FEE: true } });
    expect(minutes.body).toEqual({ arrivingNoticeMinutes: 12, types: { ...allOn, BOARDED: false } });
    expect((await world.preferences.put({})).body).toEqual(minutes.body);
    expect((await world.preferences.get()).body).toEqual(minutes.body);
    // Son de cada persona.
    const beto = await world.register(2);
    expect((await world.preferences.get(beto.tokens.accessToken)).body).toEqual({
      arrivingNoticeMinutes: 5,
      types: allOn,
    });
  });

  it('[F-13] says what is wrong in each field, and needs a session', async () => {
    const world = await deviceWorld();
    const fieldsOf = async (body: object) => (await world.preferences.put(body)).body.error?.fields;
    const minutes = { arrivingNoticeMinutes: 'Elegí de 1 a 30 minutos.' };
    expect(await fieldsOf({ arrivingNoticeMinutes: 0 })).toEqual(minutes);
    expect(await fieldsOf({ arrivingNoticeMinutes: 31 })).toEqual(minutes);
    expect(await fieldsOf({ arrivingNoticeMinutes: 2.5 })).toEqual(minutes);
    expect(await fieldsOf({ arrivingNoticeMinutes: '5' })).toEqual(minutes);
    expect(await fieldsOf({ arrivingNoticeMinutes: 1 })).toBeUndefined();
    expect(await fieldsOf({ arrivingNoticeMinutes: 30 })).toBeUndefined();
    expect(await fieldsOf({ types: { FEE: 'no' } })).toEqual({ 'types.FEE': 'Elegí sí o no.' });
    const unknown = await world.preferences.put({ types: { SPAM: false } });
    expect(unknown.status).toBe(400);
    expect((await world.api().get('/api/v1/me/notification-preferences')).status).toBe(401);
  });
});
