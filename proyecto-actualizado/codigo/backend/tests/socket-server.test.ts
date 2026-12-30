import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { attachSocketServer, SOCKET_PATH } from '../src/realtime/socket-server';
import type { Services } from '../src/services';
import { companyWorld } from './helpers/companies';

const open: { http: HttpServer; close: () => Promise<void>; clients: Socket[] }[] = [];

afterEach(async () => {
  for (const one of open.splice(0)) {
    for (const client of one.clients) client.close();
    await one.close();
  }
});

/** El servidor de sockets de verdad, en un puerto libre de esta máquina, sobre los services de prueba. */
async function socketWorld(services?: Pick<Services, 'sessions' | 'permissions'>) {
  const world = companyWorld();
  const http = createServer();
  const io = attachSocketServer(http, {
    services: services ?? world.services,
    realtime: world.realtime.realtime,
    cors: { restrict: true, allowedOrigins: ['http://localhost:5173'] },
    logger: world.logger,
    clock: world.clock,
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const entry = { http, close: () => io.close(), clients: [] as Socket[] };
  open.push(entry);
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;

  /** Se conecta y espera a quedar conectado, o el error de conexión. */
  function client(token?: string) {
    const socket = connect(url, {
      path: SOCKET_PATH,
      transports: ['websocket'],
      reconnection: false,
      ...(token !== undefined && { auth: { token } }),
    });
    entry.clients.push(socket);
    const received: [string, unknown][] = [];
    socket.onAny((event: string, payload: unknown) => received.push([event, payload]));
    const ready = new Promise<{ ok: true } | { ok: false; data: unknown }>((resolve) => {
      socket.on('connect', () => resolve({ ok: true }));
      socket.on('connect_error', (error) => resolve({ ok: false, data: (error as Error & { data?: unknown }).data }));
    });
    const closed = new Promise<string>((resolve) => socket.on('disconnect', resolve));
    return { socket, received, ready, closed };
  }
  return { ...world, client };
}

/** Lo que llega por la red tarda un poco: se espera a que el último cliente reciba el último evento. */
const settle = (one: { received: unknown[] }, count: number) =>
  expect.poll(() => one.received.length, { timeout: 2000 }).toBe(count);

describe('Socket.IO (doc 8, «Tiempo real»)', () => {
  it('[RN-08] [E-10] the company room only for who sees the fleet of the active company; the user room for everyone', async () => {
    const world = await socketWorld();
    const admin = world.client((await world.userWith(['ADMIN'])).token);
    const driverUser = await world.userWith(['DRIVER']);
    const driver = world.client(driverUser.token);
    const otherAdmin = world.client((await world.userWith(['ADMIN'], world.other.id)).token);
    const systemAdmin = world.client((await world.systemAdmin()).token);
    const nobody = world.client((await world.userWith([])).token);
    for (const one of [admin, driver, otherAdmin, systemAdmin, nobody]) expect(await one.ready).toEqual({ ok: true });

    world.realtime.realtime.toCompany(world.company.id, 'trip:started', { tripId: '7', status: 'IN_PROGRESS' });
    world.realtime.realtime.toUsers([driverUser.userId], 'tracking:status', { tripId: '7', passengerIds: [] });
    world.realtime.realtime.toUsers([], 'tracking:status', { tripId: '8', passengerIds: [] });
    await settle(driver, 1);
    await settle(systemAdmin, 1);
    await settle(admin, 1);
    expect(admin.received).toEqual([['trip:started', { tripId: '7', status: 'IN_PROGRESS' }]]);
    expect(systemAdmin.received).toEqual([['trip:started', { tripId: '7', status: 'IN_PROGRESS' }]]);
    expect(driver.received).toEqual([['tracking:status', { tripId: '7', passengerIds: [] }]]);
    expect(otherAdmin.received).toEqual([]);
    expect(nobody.received).toEqual([]);
  });

  it('[A-06] without a valid access token, it does not connect, with the same codes as the API', async () => {
    const world = await socketWorld();
    const ana = await world.userWith(['ADMIN']);
    expect(await world.client().ready).toEqual({
      ok: false,
      data: { code: 'UNAUTHENTICATED', message: 'Ingresá para seguir.' },
    });
    expect(await world.client('').ready).toEqual({
      ok: false,
      data: { code: 'UNAUTHENTICATED', message: 'Ingresá para seguir.' },
    });
    expect(await world.client('no-es-un-token').ready).toEqual({
      ok: false,
      data: { code: 'SESSION_INVALID', message: 'Tu sesión ya no es válida. Ingresá de nuevo.' },
    });
    world.clock.advance(15 * 60_000);
    expect(await world.client(ana.token).ready).toEqual({
      ok: false,
      data: { code: 'TOKEN_EXPIRED', message: 'Tu sesión expiró. Renovala para seguir.' },
    });
  });

  it('[A-06] it cuts the connection when the access token expires', async () => {
    const world = await socketWorld();
    const ana = await world.userWith(['ADMIN']);
    world.clock.advance(15 * 60_000 - 300);
    const one = world.client(ana.token);
    expect(await one.ready).toEqual({ ok: true });
    expect(await one.closed).toBe('io server disconnect');
  });

  it('[A-11] disconnectUser cuts every socket of that user, and only those', async () => {
    const world = await socketWorld();
    const ana = await world.userWith(['ADMIN']);
    const phone = world.client(ana.token);
    const web = world.client(ana.token);
    const leo = world.client((await world.userWith(['ADMIN'])).token);
    for (const one of [phone, web, leo]) await one.ready;
    world.realtime.realtime.disconnectUser(ana.userId);
    expect(await phone.closed).toBe('io server disconnect');
    expect(await web.closed).toBe('io server disconnect');
    expect(leo.socket.connected).toBe(true);
  });

  it('an unexpected error answers a generic message and stays in the log', async () => {
    const plain = companyWorld();
    const world = await socketWorld({
      ...plain.services,
      sessions: { ...plain.services.sessions, authenticate: () => Promise.reject(new Error('db down')) },
    });
    expect(await world.client('un-token').ready).toEqual({
      ok: false,
      data: { code: 'INTERNAL_ERROR', message: 'No pudimos conectarte. Probá de nuevo.' },
    });
    expect(world.logLines.map((line) => line.msg)).toContain('socket connection failed');
  });
});
