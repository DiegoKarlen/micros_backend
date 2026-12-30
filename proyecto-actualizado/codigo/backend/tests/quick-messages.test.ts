import { describe, expect, it } from 'vitest';
import { companyWorld } from './helpers/companies';

const GENERAL = [
  { id: '1', text: 'Vamos con 10 minutos de demora', general: true, sortOrder: 1 },
  { id: '2', text: 'Hay mucho tránsito', general: true, sortOrder: 2 },
  { id: '3', text: 'Ya estamos llegando', general: true, sortOrder: 3 },
];

async function quickWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const driver = await world.userWith(['DRIVER']);
  const as = (token: string) => world.bearer(token);
  const api = {
    list: (token = driver.token) => world.api().get('/api/v1/quick-messages').set(as(token)),
    create: (body: object) => world.api().post('/api/v1/quick-messages').set(as(admin.token)).send(body),
    update: (id: string, body: object) =>
      world.api().patch(`/api/v1/quick-messages/${id}`).set(as(admin.token)).send(body),
    deactivate: (id: string) => world.api().delete(`/api/v1/quick-messages/${id}`).set(as(admin.token)),
  };
  return { ...world, admin, driver, quick: api };
}

describe('mensajes rápidos (N-12, V-19)', () => {
  it('[N-12] [V-19] the driver sees the general phrases that come with the system', async () => {
    const world = await quickWorld();
    const response = await world.quick.list();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: GENERAL });
  });

  it('[N-12] the company adds its own at the end, after the general ones, and it is logged', async () => {
    const world = await quickWorld();
    const first = await world.quick.create({ text: '  Hoy salimos antes ' });
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ id: '4', text: 'Hoy salimos antes', general: false, sortOrder: 1 });
    expect((await world.quick.create({ text: 'Se rompió el micro' })).body.sortOrder).toBe(2);
    expect(world.memory.changeLog.at(-1)).toEqual(
      expect.objectContaining({
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'quick_message',
        entityId: 5n,
        action: 'CREATE',
        after: { text: 'Se rompió el micro', sortOrder: 2 },
      }),
    );
    expect((await world.quick.list()).body.data.map((one: { text: string }) => one.text)).toEqual([
      ...GENERAL.map((one) => one.text),
      'Hoy salimos antes',
      'Se rompió el micro',
    ]);

    // Otra empresa no las ve, y su primera también va primera entre las suyas.
    const other = world.memory.createCompany({ name: 'Otra' });
    const outsider = await world.userWith(['ADMIN'], other.id);
    expect((await world.quick.list(outsider.token)).body).toEqual({ data: GENERAL });
    const theirs = await world
      .api()
      .post('/api/v1/quick-messages')
      .set(world.bearer(outsider.token))
      .send({ text: 'Hola' });
    expect(theirs.body.sortOrder).toBe(1);
  });

  it('[N-12] changes the text or the order of its own, and logs the before and after', async () => {
    const world = await quickWorld();
    await world.quick.create({ text: 'Hoy salimos antes' });
    await world.quick.create({ text: 'Se rompió el micro' });
    const moved = await world.quick.update('5', { sortOrder: 0 + 1 });
    expect(moved.status).toBe(200);
    expect(moved.body).toEqual({ id: '5', text: 'Se rompió el micro', general: false, sortOrder: 1 });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'quick_message',
      entityId: 5n,
      action: 'UPDATE',
      before: { text: 'Se rompió el micro', sortOrder: 2 },
      after: { text: 'Se rompió el micro', sortOrder: 1 },
    });
    const renamed = await world.quick.update('4', { text: 'Salimos 10 minutos antes' });
    expect(renamed.body).toEqual({ id: '4', text: 'Salimos 10 minutos antes', general: false, sortOrder: 1 });
    // A igual lugar, la más vieja primero.
    expect((await world.quick.list()).body.data.slice(3).map((one: { id: string }) => one.id)).toEqual(['4', '5']);

    // Sin cambios, no deja fila.
    const logged = world.memory.changeLog.length;
    expect((await world.quick.update('4', {})).body).toEqual(renamed.body);
    expect(world.memory.changeLog).toHaveLength(logged);
  });

  it('[N-12] [RN-71] deactivating hides it, it is not deleted, and it is logged', async () => {
    const world = await quickWorld();
    await world.quick.create({ text: 'Hoy salimos antes' });
    const response = await world.quick.deactivate('4');
    expect(response.status).toBe(204);
    expect((await world.quick.list()).body).toEqual({ data: GENERAL });
    expect(world.memory.quickMessages.at(-1)).toMatchObject({ id: 4n, active: false });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'quick_message',
      entityId: 4n,
      action: 'DEACTIVATE',
      before: { text: 'Hoy salimos antes', sortOrder: 1 },
      after: null,
    });
    // Ya desactivada no existe.
    expect((await world.quick.deactivate('4')).status).toBe(404);
    expect((await world.quick.update('4', { text: 'Otra' })).status).toBe(404);
    expect((await world.quick.update('4', {})).status).toBe(404);
  });

  it('[N-12] [RN-08] the general ones and those of another company do not exist for it', async () => {
    const world = await quickWorld();
    const other = world.memory.createCompany({ name: 'Otra' });
    const outsider = await world.userWith(['ADMIN'], other.id);
    await world.api().post('/api/v1/quick-messages').set(world.bearer(outsider.token)).send({ text: 'Hola' });
    for (const id of ['1', '4']) {
      const response = await world.quick.update(id, { text: 'Cambio' });
      expect(response.status).toBe(404);
      expect((await world.quick.deactivate(id)).status).toBe(404);
    }
    expect(world.memory.quickMessages.map((one) => one.text)).toEqual([...GENERAL.map((one) => one.text), 'Hola']);
  });

  it('[N-12] validates the text and the place', async () => {
    const world = await quickWorld();
    const empty = await world.quick.create({ text: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({ text: 'Escribí la frase.' });
    expect((await world.quick.create({})).body.error.fields).toEqual({ text: 'Escribí la frase.' });
    expect((await world.quick.create({ text: 'a'.repeat(201) })).body.error.fields).toEqual({
      text: 'La frase puede tener hasta 200 letras.',
    });
    expect((await world.quick.create({ text: 'a'.repeat(200) })).status).toBe(201);
    for (const sortOrder of [0, 1000, 1.5, 'uno']) {
      expect((await world.quick.update('4', { sortOrder })).body.error.fields).toEqual({
        sortOrder: 'Elegí un lugar de la lista.',
      });
    }
    expect((await world.quick.update('4', { sortOrder: 999 })).body.sortOrder).toBe(999);
  });
});
