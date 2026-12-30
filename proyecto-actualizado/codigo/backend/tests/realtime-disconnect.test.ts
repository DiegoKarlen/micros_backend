import { describe, expect, it } from 'vitest';
import { PASSWORD } from './helpers/auth';
import { companyWorld } from './helpers/companies';

/**
 * Los sockets no revisan la sesión en cada evento: cuando se cierra una sesión o le cambian los roles,
 * se cortan, y se vuelven a conectar con lo que tenga ahora (A-11, doc 8 «Tiempo real»).
 */
describe('tiempo real: se cortan los sockets (A-06, A-08, A-10, A-11, A-12, A-14)', () => {
  it('[A-12] [A-14] logging out, or logging out the other sessions', async () => {
    const world = companyWorld();
    const ana = await world.userWith(['ADMIN']);
    const post = (path: string) => world.api().post(`/api/v1/auth/${path}`).set(world.bearer(ana.token));
    expect((await post('logout-all')).status).toBe(204);
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`]);
    expect((await post('logout')).status).toBe(204);
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`, `user:${ana.userId}`]);
  });

  it('[A-06] reusing a rotated refresh token', async () => {
    const world = companyWorld();
    const ana = await world.userWith(['ADMIN']);
    const refresh = () => world.api().post('/api/v1/auth/refresh').send({ refreshToken: ana.refreshToken });
    expect((await refresh()).status).toBe(200);
    expect(world.realtime.disconnected).toEqual([]);
    world.clock.advance(60_001);
    expect((await refresh()).body.error.code).toBe('TOKEN_REUSED');
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`]);
  });

  it('[A-08] [A-10] changing the password, resetting it, or deleting the account', async () => {
    const world = companyWorld();
    const ana = await world.userWith(['DRIVER']);
    const me = () => world.api().put('/api/v1/me/password').set(world.bearer(ana.token));
    expect((await me().send({ currentPassword: 'otra-clave-9', newPassword: 'nueva-clave-1' })).status).toBe(400);
    expect(world.realtime.disconnected).toEqual([]);
    const changed = await me().send({ currentPassword: PASSWORD, newPassword: 'nueva-clave-1' });
    expect(changed.status).toBe(204);
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`]);

    world.realtime.disconnected.splice(0);
    await world.api().post('/api/v1/auth/forgot-password').send({ email: ana.email });
    const token = new URL(world.mailer.lastTo(ana.email)!.text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;
    expect(
      (await world.api().post('/api/v1/auth/reset-password').send({ token, password: 'otra-clave-2' })).status,
    ).toBe(204);
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`]);

    world.realtime.disconnected.splice(0);
    const login = (await world.login(ana.email, 'otra-clave-2')).body.tokens.accessToken as string;
    const deleted = await world.api().delete('/api/v1/me').set(world.bearer(login)).send({ password: 'otra-clave-2' });
    expect(deleted.status).toBe(204);
    expect(world.realtime.disconnected).toEqual([`user:${ana.userId}`]);
  });

  it('[A-11] a member whose role or status changes', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const leo = await world.userWith(['DRIVER']);
    const patch = (body: object) =>
      world
        .api()
        .patch(`/api/v1/members/${world.memberId(leo.userId, 'DRIVER')}`)
        .set(world.bearer(admin.token))
        .send(body);
    expect((await patch({ role: 'ADMIN' })).status).toBe(200);
    expect(world.realtime.disconnected).toEqual([`user:${leo.userId}`]);
    // Con Leo de administrador, Ana se puede dar de baja.
    world.realtime.disconnected.splice(0);
    const self = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(admin.userId, 'ADMIN')}`)
      .set(world.bearer(admin.token))
      .send({ status: 'INACTIVE' });
    expect(self.status).toBe(200);
    expect(world.realtime.disconnected).toEqual([`user:${admin.userId}`]);
    // Leo es el último administrador: no cambia nada y no se corta nada.
    world.realtime.disconnected.splice(0);
    const last = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(leo.userId, 'ADMIN')}`)
      .set(world.bearer(leo.token))
      .send({ status: 'INACTIVE' });
    expect(last.body.error.code).toBe('LAST_ADMIN');
    expect(world.realtime.disconnected).toEqual([]);
  });
});
