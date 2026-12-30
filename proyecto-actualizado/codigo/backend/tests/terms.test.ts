import { describe, expect, it } from 'vitest';
import { permissionMessages } from '../src/services/permission.service';
import { termsMessages } from '../src/services/terms.service';
import { companyWorld } from './helpers/companies';

/** Un administrador del sistema, una responsable con su hijo y un conductor. Todavía no hay versiones. */
async function termsWorld() {
  const world = companyWorld();
  const { memory, api, bearer } = world;
  const admin = await world.userWith([]);
  memory.makeSystemAdmin(admin.userId);
  const driver = await world.userWith(['DRIVER']);
  const guardian = await world.userWith(['GUARDIAN']);
  const as = (user: { token: string }) => bearer(user.token);
  const publish = (body: object) => api().post('/api/v1/admin/terms').set(as(admin)).send(body);
  const current = (user?: { token: string }) => {
    const request = api().get('/api/v1/terms/current');
    return user ? request.set(as(user)) : request;
  };
  const accept = (user: { token: string }, id: string) => api().post(`/api/v1/terms/${id}/accept`).set(as(user));
  const brief = (body: { data: { type: string; version: string; required: boolean; accepted: boolean | null }[] }) =>
    body.data.map(({ type, version, required, accepted }) => [type, version, required, accepted]);
  return { ...world, admin, driver, guardian, as, publish, current, accept, brief };
}

describe('términos y consentimiento (A-15, F-02, P-19, RN-72, D-55)', () => {
  it('[D-55] until the first version is published, nothing is asked of anyone', async () => {
    const world = await termsWorld();
    expect((await world.current()).body).toEqual({ data: [] });
    expect((await world.current(world.guardian)).body).toEqual({ data: [] });
  });

  it('[P-19] the system admin publishes a version: a link to its text, and it becomes the current one', async () => {
    const world = await termsWorld();
    const published = await world.publish({ type: 'TERMS', version: ' 1.0 ', url: 'https://micros.test/terminos-1' });
    expect(published.status).toBe(201);
    expect(published.body).toEqual({
      id: expect.any(String),
      type: 'TERMS',
      version: '1.0',
      url: 'https://micros.test/terminos-1',
      publishedAt: '2026-12-16T12:00:00.000Z',
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: null,
      userId: world.admin.userId,
      entity: 'terms_version',
      entityId: BigInt(published.body.id),
      action: 'CREATE',
      after: { type: 'TERMS', version: '1.0', url: 'https://micros.test/terminos-1' },
    });
    world.clock.advance(60_000);
    await world.publish({ type: 'TERMS', version: '2.0', url: 'https://micros.test/terminos-2' });
    await world.publish({ type: 'PRIVACY', version: '1.0', url: 'https://micros.test/privacidad' });
    await world.publish({ type: 'CONSENT', version: '1.0', url: 'https://micros.test/consentimiento' });
    // Sin sesión: la más nueva de cada tipo, con el link, y sin saber si se aceptó.
    const anonymous = await world.current();
    expect(anonymous.status).toBe(200);
    expect(world.brief(anonymous.body)).toEqual([
      ['TERMS', '2.0', true, null],
      ['PRIVACY', '1.0', true, null],
      ['CONSENT', '1.0', false, null],
    ]);
    expect(anonymous.body.data[0].url).toBe('https://micros.test/terminos-2');
  });

  it('[P-19] a version needs its type, a version of up to 20 letters and a link', async () => {
    const world = await termsWorld();
    const empty = await world.publish({});
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({
      type: 'Elegí términos, privacidad o consentimiento.',
      version: 'Escribí la versión, por ejemplo 1.0.',
      url: 'Poné el link al texto publicado, empezando con https://.',
    });
    const long = await world.publish({ type: 'CONSENT', version: 'x'.repeat(21), url: 'no es un link' });
    expect(long.body.error.fields).toEqual({
      version: 'La versión puede tener hasta 20 letras.',
      url: 'Poné el link al texto publicado, empezando con https://.',
    });
    const blank = await world.publish({
      type: 'CONSENT',
      version: '   ',
      url: `https://micros.test/${'x'.repeat(240)}`,
    });
    expect(blank.body.error.fields).toEqual({
      version: 'Escribí la versión, por ejemplo 1.0.',
      url: 'El link puede tener hasta 255 letras.',
    });
    expect(world.memory.termsVersions).toEqual([]);
  });

  it('[F-02] [D-55] everyone accepts terms and privacy; the consent, only the family', async () => {
    const world = await termsWorld();
    for (const type of ['TERMS', 'PRIVACY', 'CONSENT']) {
      await world.publish({ type, version: '1.0', url: `https://micros.test/${type}` });
    }
    expect(world.brief((await world.current(world.driver)).body)).toEqual([
      ['TERMS', '1.0', true, false],
      ['PRIVACY', '1.0', true, false],
      ['CONSENT', '1.0', false, false],
    ]);
    // Alguien sin familia todavía: no se le pide. Cuando queda autorizado de un chico activo, sí.
    const someone = await world.userWith([]);
    expect(world.brief((await world.current(someone)).body)[2]).toEqual(['CONSENT', '1.0', false, false]);
    const ana = world.memory.addPassenger(world.company.id, { firstName: 'Ana', lastName: 'Paz', status: 'READY' });
    world.memory.addFamily(someone.userId, ana.id, 'AUTHORIZED');
    expect(world.brief((await world.current(someone)).body)).toEqual([
      ['TERMS', '1.0', true, false],
      ['PRIVACY', '1.0', true, false],
      ['CONSENT', '1.0', true, false],
    ]);
    expect(world.brief((await world.current(world.guardian)).body)[2]).toEqual(['CONSENT', '1.0', true, false]);
    // Con el chico dado de baja, ya no ve datos de él: no se le pide.
    ana.deactivatedAt = new Date('2026-12-01T12:00:00Z');
    expect(world.brief((await world.current(someone)).body)[2]).toEqual(['CONSENT', '1.0', false, false]);
  });

  it('[F-02] [RN-72] accepting leaves the version, the date and the person; repeating changes nothing', async () => {
    const world = await termsWorld();
    const consent = (await world.publish({ type: 'CONSENT', version: '1.0', url: 'https://micros.test/c' })).body;
    world.clock.advance(60_000);
    const accepted = await world.accept(world.guardian, consent.id);
    expect(accepted.status).toBe(200);
    expect(world.brief(accepted.body)).toEqual([['CONSENT', '1.0', true, true]]);
    world.clock.advance(60_000);
    await world.accept(world.guardian, consent.id);
    expect(world.memory.consents).toEqual([
      {
        userId: world.guardian.userId,
        termsVersionId: BigInt(consent.id),
        acceptedAt: new Date('2026-12-16T12:01:00Z'),
      },
    ]);
  });

  it('[F-02] [P-19] a new version is asked again; the old one cannot be accepted any more', async () => {
    const world = await termsWorld();
    const first = (await world.publish({ type: 'TERMS', version: '1.0', url: 'https://micros.test/1' })).body;
    await world.accept(world.driver, first.id);
    world.clock.advance(60_000);
    const second = (await world.publish({ type: 'TERMS', version: '2.0', url: 'https://micros.test/2' })).body;
    expect(world.brief((await world.current(world.driver)).body)).toEqual([['TERMS', '2.0', true, false]]);
    const old = await world.accept(world.driver, first.id);
    expect(old.status).toBe(409);
    expect(old.body.error).toEqual({ code: 'TERMS_OUTDATED', message: termsMessages.outdated });
    expect(termsMessages.outdated).toBe('Hay una versión más nueva. Aceptá la vigente.');
    expect((await world.accept(world.driver, second.id)).status).toBe(200);
    expect((await world.accept(world.driver, '999999')).status).toBe(404);
  });

  it('[F-02] accepting needs a session; reading the current ones does not, but a bad token is refused', async () => {
    const world = await termsWorld();
    const first = (await world.publish({ type: 'TERMS', version: '1.0', url: 'https://micros.test/1' })).body;
    expect((await world.api().post(`/api/v1/terms/${first.id}/accept`)).status).toBe(401);
    expect((await world.api().get('/api/v1/terms/current').set('authorization', 'Bearer roto')).status).toBe(401);
  });

  it('[P-19] the admin sees every version, newest first, and who accepted each one and when', async () => {
    const world = await termsWorld();
    const first = (await world.publish({ type: 'TERMS', version: '1.0', url: 'https://micros.test/1' })).body;
    world.clock.advance(60_000);
    await world.publish({ type: 'CONSENT', version: '1.0', url: 'https://micros.test/c' });
    await world.accept(world.driver, first.id);
    world.clock.advance(60_000);
    await world.accept(world.guardian, first.id);

    const list = await world.api().get('/api/v1/admin/terms').set(world.as(world.admin));
    expect(list.status).toBe(200);
    const me = world.memory.users.find((one) => one.id === world.admin.userId)!;
    expect(list.body.data.map((one: { type: string; acceptances: number }) => [one.type, one.acceptances])).toEqual([
      ['CONSENT', 0],
      ['TERMS', 2],
    ]);
    expect(list.body.data[1].publishedBy).toEqual({
      id: world.admin.userId.toString(),
      firstName: me.firstName,
      lastName: me.lastName,
    });

    const who = await world.api().get(`/api/v1/admin/terms/${first.id}/acceptances`).set(world.as(world.admin));
    expect(who.status).toBe(200);
    expect(
      who.body.data.map((one: { user: { id: string; email: string }; acceptedAt: string }) => [
        one.user.id,
        one.user.email,
        one.acceptedAt,
      ]),
    ).toEqual([
      [world.guardian.userId.toString(), world.guardian.email, '2026-12-16T12:02:00.000Z'],
      [world.driver.userId.toString(), world.driver.email, '2026-12-16T12:01:00.000Z'],
    ]);
    expect((await world.api().get('/api/v1/admin/terms/999999/acceptances').set(world.as(world.admin))).status).toBe(
      404,
    );
  });

  it('[F-02] [RN-72] without the current consent, the family sees nothing of its children until it accepts', async () => {
    const world = await termsWorld();
    const passengers = () => world.api().get('/api/v1/passengers').set(world.as(world.guardian));
    // Sin versión publicada, no se le pide nada (D-55).
    expect((await passengers()).status).toBe(200);
    await world.publish({ type: 'TERMS', version: '1.0', url: 'https://micros.test/t' });
    expect((await passengers()).status).toBe(200);
    const first = (await world.publish({ type: 'CONSENT', version: '1.0', url: 'https://micros.test/c1' })).body;
    const blocked = await passengers();
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toEqual({ code: 'CONSENT_REQUIRED', message: permissionMessages.consentRequired });
    expect(permissionMessages.consentRequired).toBe('Aceptá el consentimiento para seguir.');
    for (const path of ['/api/v1/messages', '/api/v1/notifications', '/api/v1/tracking/passengers/1']) {
      expect((await world.api().get(path).set(world.as(world.guardian))).body.error.code).toBe('CONSENT_REQUIRED');
    }
    await world.accept(world.guardian, first.id);
    expect((await passengers()).status).toBe(200);
    // Una versión nueva se pide de nuevo.
    world.clock.advance(60_000);
    const second = (await world.publish({ type: 'CONSENT', version: '2.0', url: 'https://micros.test/c2' })).body;
    expect((await passengers()).body.error.code).toBe('CONSENT_REQUIRED');
    await world.accept(world.guardian, second.id);
    expect((await passengers()).status).toBe(200);
  });

  it('[F-02] [D-55] what another role of the person allows is not blocked; what only the family role allows is', async () => {
    const world = await termsWorld();
    await world.publish({ type: 'CONSENT', version: '1.0', url: 'https://micros.test/c' });
    // Administrador y responsable: ve a los pasajeros como administrador.
    const both = await world.userWith(['ADMIN', 'GUARDIAN']);
    expect((await world.api().get('/api/v1/passengers').set(world.as(both))).status).toBe(200);
    // Conductor y responsable: sus avisos sí; a los pasajeros llega solo como familia.
    const driving = await world.userWith(['DRIVER', 'GUARDIAN']);
    expect((await world.api().get('/api/v1/notifications').set(world.as(driving))).status).toBe(200);
    expect((await world.api().get('/api/v1/passengers').set(world.as(driving))).body.error.code).toBe(
      'CONSENT_REQUIRED',
    );
    // Solo autorizado: también se le pide.
    const authorized = await world.userWith(['AUTHORIZED']);
    expect((await world.api().get('/api/v1/passengers').set(world.as(authorized))).body.error.code).toBe(
      'CONSENT_REQUIRED',
    );
    // Un conductor sin familia, nada.
    expect((await world.api().get('/api/v1/notifications').set(world.as(world.driver))).status).toBe(200);
  });
});
