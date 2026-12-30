import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { createServices } from '../src/services';
import type { NewNotice } from '../src/services/notification.service';
import { PUSH_UNAVAILABLE } from '../src/services/push.service';
import { MemoryMailer } from '../src/lib/mailer';
import { MemoryPlaceFinder } from '../src/lib/places';
import { MemoryRouteDistances } from '../src/lib/route-distances';
import { memoryLogger, testClock, testConfig } from './helpers/app';
import { companyWorld } from './helpers/companies';
import { memoryRepositories } from './helpers/memory-repositories';

async function inboxWorld() {
  const world = companyWorld();
  const ana = await world.userWith(['GUARDIAN']);
  const beto = await world.userWith(['DRIVER']);
  const scope = { companyId: world.company.id };
  const notice = (overrides: Partial<NewNotice> = {}): NewNotice => ({
    type: 'BOARDED',
    userIds: [ana.userId],
    title: 'Tomás subió',
    body: 'Subió al micro a las 7:32.',
    ...overrides,
  });
  const notify = (overrides: Partial<NewNotice> = {}) => world.services.notifications.notify(scope, notice(overrides));
  const as = (user: { token: string }) => ({
    get: (path: string) => world.api().get(`/api/v1${path}`).set(world.bearer(user.token)),
    post: (path: string) => world.api().post(`/api/v1${path}`).set(world.bearer(user.token)),
  });
  /** Cada celular es una sesión nueva de esa persona. */
  const phone = async (user: { email: string }, pushToken: string) => {
    const { tokens } = (await world.login(user.email)).body;
    await world
      .api()
      .post('/api/v1/me/devices')
      .set(world.bearer(tokens.accessToken))
      .send({ pushToken, platform: 'ANDROID' });
  };
  return { ...world, ana, beto, scope, notify, as, phone };
}

describe('mandar un aviso (N-09, N-14, RN-53)', () => {
  it('[N-09] leaves it in the inbox of each person, once, and pushes it to each of their phones', async () => {
    const world = await inboxWorld();
    await world.phone(world.ana, 'ana-1');
    await world.phone(world.ana, 'ana-2');
    world.clock.advance(60_000);
    await world.notify({
      userIds: [world.ana.userId, world.beto.userId, world.ana.userId],
      passengerId: 7n,
      tripId: 8n,
      data: { screen: 'trip' },
    });
    const rows = world.memory.notifications.map(({ id: _id, ...row }) => row);
    const row = {
      companyId: world.company.id,
      type: 'BOARDED',
      title: 'Tomás subió',
      body: 'Subió al micro a las 7:32.',
      passengerId: 7n,
      tripId: 8n,
      messageId: null,
      data: { screen: 'trip' },
      readAt: null,
      withdrawnAt: null,
      createdAt: new Date('2026-12-16T12:01:00Z'),
    };
    expect(rows).toEqual([
      { ...row, userId: world.ana.userId },
      { ...row, userId: world.beto.userId },
    ]);
    const anaId = world.memory.notifications[0]!.id.toString();
    // A cada una le llega en vivo su aviso, igual que en la bandeja (F-12).
    const notice = {
      type: 'BOARDED',
      title: 'Tomás subió',
      body: 'Subió al micro a las 7:32.',
      passengerId: '7',
      tripId: '8',
      messageId: null,
      data: { screen: 'trip' },
      readAt: null,
      withdrawnAt: null,
      createdAt: '2026-12-16T12:01:00.000Z',
    };
    expect(world.realtime.sent.filter((one) => one.event === 'notification:new')).toEqual(
      world.memory.notifications.map((one) => ({
        rooms: [`user:${one.userId}`],
        event: 'notification:new',
        payload: { ...notice, id: one.id.toString() },
      })),
    );
    // Un solo envío con los dos celulares.
    expect(world.push.batches).toEqual([2]);
    expect(world.push.sent).toEqual(
      ['ana-1', 'ana-2'].map((to) => ({
        to,
        title: 'Tomás subió',
        body: 'Subió al micro a las 7:32.',
        data: { screen: 'trip', notificationId: anaId, type: 'BOARDED' },
      })),
    );
    expect(world.memory.pushDeliveries).toEqual(
      world.memory.devices.map((device) => ({
        notificationId: BigInt(anaId),
        deviceId: device.id,
        status: 'ACCEPTED',
        error: '',
        createdAt: new Date('2026-12-16T12:01:00Z'),
      })),
    );
  });

  it('[RN-53] skips whoever turned that type off', async () => {
    const world = await inboxWorld();
    await world
      .api()
      .put('/api/v1/me/notification-preferences')
      .set(world.bearer(world.ana.token))
      .send({
        types: { BOARDED: false },
      });
    await world.phone(world.ana, 'ana-1');
    await world.notify({ userIds: [world.ana.userId, world.beto.userId] });
    expect(world.memory.notifications.map((one) => one.userId)).toEqual([world.beto.userId]);
    await world.notify({ userIds: [world.ana.userId] });
    expect(world.memory.notifications).toHaveLength(1);
    expect(world.push.sent).toEqual([]);
    // Los otros tipos le siguen llegando.
    await world.notify({ type: 'DROPPED_OFF' });
    expect(world.memory.notifications.map((one) => [one.userId, one.type])).toEqual([
      [world.beto.userId, 'BOARDED'],
      [world.ana.userId, 'DROPPED_OFF'],
    ]);
    expect(world.push.sent.map((one) => one.to)).toEqual(['ana-1']);
  });

  it('[N-14] keeps what the push service answered, and removes the phones it says are gone', async () => {
    const world = await inboxWorld();
    await world.phone(world.ana, 'vigente');
    await world.phone(world.beto, 'roto');
    await world.phone(world.beto, 'caido');
    world.push.answers.set('roto', { status: 'FAILED', error: 'DeviceNotRegistered', invalidToken: true });
    world.push.answers.set('caido', { status: 'FAILED', error: 'x'.repeat(300), invalidToken: false });
    await world.notify({ userIds: [world.ana.userId, world.beto.userId] });
    expect(world.memory.pushDeliveries.map((one) => [one.status, one.error])).toEqual([
      ['ACCEPTED', ''],
      ['FAILED', 'DeviceNotRegistered'],
      ['FAILED', 'x'.repeat(255)],
    ]);
    expect(world.memory.devices.map((device) => device.pushToken)).toEqual(['vigente', 'caido']);
  });

  it('[N-14] the system admin reviews the deliveries, newest first, filtered by status and by page, without the token', async () => {
    const world = await inboxWorld();
    await world.phone(world.ana, 'vigente');
    await world.phone(world.beto, 'roto');
    await world.phone(world.beto, 'caido');
    world.push.answers.set('roto', { status: 'FAILED', error: 'DeviceNotRegistered', invalidToken: true });
    world.push.answers.set('caido', { status: 'FAILED', error: 'MessageRateExceeded', invalidToken: false });
    world.clock.advance(60_000);
    await world.notify({ userIds: [world.ana.userId, world.beto.userId] });
    const system = await world.userWith([]);
    world.memory.makeSystemAdmin(system.userId);
    const list = (query = '') => world.as(system).get(`/admin/push-deliveries${query}`);
    const beto = world.memory.users.find((one) => one.id === world.beto.userId)!;
    const notice = world.memory.notifications.find((one) => one.userId === world.beto.userId)!;
    const failed = await list('?status=FAILED');
    expect(failed.status).toBe(200);
    // El del celular que ya no existe se borró con él; queda el que falló por otra cosa.
    expect(failed.body).toEqual({
      data: [
        {
          id: expect.any(String),
          status: 'FAILED',
          error: 'MessageRateExceeded',
          createdAt: '2026-12-16T12:01:00.000Z',
          platform: 'ANDROID',
          company: { id: world.company.id.toString(), name: 'Transportes Sur' },
          user: { id: beto.id.toString(), firstName: beto.firstName, lastName: beto.lastName },
          notification: { id: notice.id.toString(), type: 'BOARDED', title: 'Tomás subió' },
        },
      ],
      total: 1,
    });
    const all = await list();
    expect(all.body.total).toBe(2);
    expect(all.body.data.map((one: { status: string }) => one.status)).toEqual(['FAILED', 'ACCEPTED']);
    const second = await list('?pageSize=1&page=2');
    expect(second.body).toMatchObject({ data: [{ status: 'ACCEPTED' }], total: 2 });
    expect(JSON.stringify(all.body)).not.toContain('vigente');
    const bad = await list('?status=LOST');
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toEqual({ status: 'Elegí mandado, aceptado o fallido.' });
  });

  it('[N-14] if the push service does not answer, the notice stays in the inbox and each try is FAILED', async () => {
    const world = await inboxWorld();
    await world.phone(world.ana, 'ana-1');
    world.push.down = true;
    await world.notify();
    expect(world.memory.notifications).toHaveLength(1);
    expect(PUSH_UNAVAILABLE).toBe('El servicio de push no respondió.');
    expect(world.memory.pushDeliveries.map((one) => [one.status, one.error])).toEqual([['FAILED', PUSH_UNAVAILABLE]]);
    expect(world.memory.devices).toHaveLength(1);
    expect(world.logLines.find((line) => line.msg === 'push send failed')).toMatchObject({
      level: 50,
      err: { message: 'push service unavailable' },
    });
  });

  it('[N-09] a notice that fails never makes the action fail: it stays in the log', async () => {
    const world = await inboxWorld();
    world.memory.repositories.notifications.create = async () => {
      throw new Error('database down');
    };
    await expect(world.notify()).resolves.toBeUndefined();
    expect(world.logLines.find((line) => line.msg === 'notification failed')).toMatchObject({
      level: 50,
      type: 'BOARDED',
    });
  });

  it('[N-09] without phones nothing is pushed, and without a push service the notice stays only in the inbox', async () => {
    const world = await inboxWorld();
    await world.notify();
    expect(world.push.batches).toEqual([]);
    expect(world.memory.pushDeliveries).toEqual([]);

    const memory = memoryRepositories();
    const { logger, lines } = memoryLogger();
    const services = createServices(memory.repositories, {
      config: testConfig(),
      mailer: new MemoryMailer(),
      places: new MemoryPlaceFinder(),
      distances: new MemoryRouteDistances(),
      push: null,
      logger,
      clock: testClock(),
    });
    const company = memory.createCompany({ name: 'Sin push' });
    await memory.repositories.devices.register(1n, 'family', { pushToken: 't', platform: 'IOS' }, new Date());
    await services.notifications.notify(
      { companyId: company.id },
      { type: 'FEE', userIds: [1n], title: 'a', body: 'b' },
    );
    expect(memory.notifications.map((one) => [one.userId, one.type, one.data])).toEqual([[1n, 'FEE', null]]);
    expect(memory.pushDeliveries).toEqual([]);
    expect(lines.filter((line) => line.level === 50)).toEqual([]);
  });
});

describe('bandeja de avisos (F-12)', () => {
  it('[F-12] lists my notices in the active company, newest first, page by page', async () => {
    const world = await inboxWorld();
    for (const n of [1, 2, 3]) {
      world.clock.advance(60_000);
      await world.notify({ title: `Aviso ${n}` });
    }
    await world.notify({ title: 'De Beto', userIds: [world.beto.userId] });
    await world.services.notifications.notify(
      { companyId: world.other.id },
      { type: 'FEE', userIds: [world.ana.userId], title: 'De otra empresa', body: '-' },
    );
    const first = await world.as(world.ana).get('/notifications?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.data.map((one: { title: string }) => one.title)).toEqual(['Aviso 3', 'Aviso 2']);
    expect(first.body.data[0]).toEqual({
      id: world.memory.notifications[2]!.id.toString(),
      type: 'BOARDED',
      title: 'Aviso 3',
      body: 'Subió al micro a las 7:32.',
      passengerId: null,
      tripId: null,
      messageId: null,
      data: null,
      readAt: null,
      withdrawnAt: null,
      createdAt: '2026-12-16T12:03:00.000Z',
    });
    expect(first.body.nextBefore).toBe(first.body.data[1].id);
    const second = await world.as(world.ana).get(`/notifications?limit=2&before=${first.body.nextBefore}`);
    expect(second.body).toMatchObject({ nextBefore: null });
    expect(second.body.data.map((one: { title: string }) => one.title)).toEqual(['Aviso 1']);
    // Si la página llega justo al último, no hay siguiente.
    expect((await world.as(world.ana).get('/notifications?limit=3')).body.nextBefore).toBeNull();
    const all = await world.as(world.ana).get('/notifications');
    expect(all.body.data).toHaveLength(3);
    expect(all.body.nextBefore).toBeNull();
  });

  it('[F-12] 20 per page by default, from 1 to 50', async () => {
    const world = await inboxWorld();
    for (let n = 0; n < 21; n++) await world.notify();
    const page = await world.as(world.ana).get('/notifications');
    expect(page.body.data).toHaveLength(20);
    expect(page.body.nextBefore).toBe(page.body.data[19].id);
    expect((await world.as(world.ana).get('/notifications?limit=50')).body.data).toHaveLength(21);
    expect((await world.as(world.ana).get('/notifications?limit=1')).body.data).toHaveLength(1);
    for (const limit of ['0', '51', 'muchos']) {
      const wrong = await world.as(world.ana).get(`/notifications?limit=${limit}`);
      expect(wrong.status).toBe(400);
      expect(wrong.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: messages.validation,
        fields: { limit: 'Elegí de 1 a 50 avisos.' },
      });
    }
  });

  it('[F-12] counts the unread ones, without the withdrawn, and marks them read', async () => {
    const world = await inboxWorld();
    await world.notify({ title: 'Uno' });
    await world.notify({ title: 'Dos' });
    await world.notify({ title: 'Retirado' });
    await world.notify({ title: 'De Beto', userIds: [world.beto.userId] });
    world.memory.notifications[2]!.withdrawnAt = new Date('2026-12-16T12:00:00Z');
    const count = () => world.as(world.ana).get('/notifications/unread-count');
    expect((await count()).body).toEqual({ count: 2 });

    const [uno, , , deBeto] = world.memory.notifications.map((one) => one.id.toString());
    expect((await world.as(world.ana).post(`/notifications/${uno}/read`)).status).toBe(204);
    expect((await count()).body).toEqual({ count: 1 });
    // Marcarlo de nuevo no cambia cuándo se leyó.
    world.clock.advance(60_000);
    await world.as(world.ana).post(`/notifications/${uno}/read`);
    expect(world.memory.notifications[0]!.readAt).toEqual(new Date('2026-12-16T12:00:00Z'));

    const others = await world.as(world.ana).post(`/notifications/${deBeto}/read`);
    expect(others.status).toBe(404);
    expect(others.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    expect((await world.as(world.ana).post('/notifications/999999/read')).status).toBe(404);
    expect((await world.as(world.ana).post('/notifications/abc/read')).status).toBe(400);

    expect((await world.as(world.ana).post('/notifications/read-all')).status).toBe(204);
    expect((await count()).body).toEqual({ count: 0 });
    expect(world.memory.notifications.map((one) => one.readAt)).toEqual([
      new Date('2026-12-16T12:00:00Z'),
      new Date('2026-12-16T12:01:00Z'),
      new Date('2026-12-16T12:01:00Z'),
      null,
    ]);
    expect((await world.as(world.beto).get('/notifications/unread-count')).body).toEqual({ count: 1 });
  });

  it('[F-12] [RN-08] the notices of another company stay out, and reading them is 404', async () => {
    const world = await inboxWorld();
    await world.services.notifications.notify(
      { companyId: world.other.id },
      {
        type: 'FEE',
        userIds: [world.ana.userId],
        title: 'Otra',
        body: '-',
      },
    );
    const id = world.memory.notifications[0]!.id.toString();
    expect((await world.as(world.ana).get('/notifications')).body).toEqual({ data: [], nextBefore: null });
    expect((await world.as(world.ana).get('/notifications/unread-count')).body).toEqual({ count: 0 });
    expect((await world.as(world.ana).post(`/notifications/${id}/read`)).status).toBe(404);
    await world.as(world.ana).post('/notifications/read-all');
    expect(world.memory.notifications[0]!.readAt).toBeNull();
  });
});
