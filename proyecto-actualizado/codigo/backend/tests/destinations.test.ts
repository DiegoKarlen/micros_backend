import { describe, expect, it } from 'vitest';
import { destinationListSchema, destinationSchema } from '@micros/shared';
import { messages } from '../src/lib/errors';
import { companyWorld } from './helpers/companies';

const SCHOOL = { name: 'Colegio Alemán', addressLine: 'Av. Ricaldoni 2421, Montevideo', lat: -34.884, lng: -56.163 };

async function destinationWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const as = world.bearer(admin.token);
  const api = {
    list: (query = '') => world.api().get(`/api/v1/destinations${query}`).set(as),
    create: (body: object) => world.api().post('/api/v1/destinations').set(as).send(body),
    update: (id: string | bigint, body: object) => world.api().patch(`/api/v1/destinations/${id}`).set(as).send(body),
    deactivate: (id: string | bigint) => world.api().post(`/api/v1/destinations/${id}/deactivate`).set(as),
    activate: (id: string | bigint) => world.api().post(`/api/v1/destinations/${id}/activate`).set(as),
  };
  const add = (companyId: bigint, data: Partial<typeof SCHOOL> = {}) =>
    world.memory.repositories.destinations.create(
      { companyId },
      { ...SCHOOL, ...data },
      new Date('2026-12-01T12:00:00Z'),
    );
  return { ...world, admin, destinations: api, add };
}

describe('destinos (R-14)', () => {
  it('[R-14] creates a destination picked on the map, saved in the company, and logs it', async () => {
    const world = await destinationWorld();
    const response = await world.destinations.create({
      name: '  Colegio Alemán ',
      addressLine: ' Av. Ricaldoni 2421, Montevideo ',
      lat: -34.88412345,
      lng: -56.16349999,
    });

    expect(response.status).toBe(201);
    const destination = destinationSchema.parse(response.body);
    expect(destination).toEqual({
      id: destination.id,
      name: 'Colegio Alemán',
      addressLine: 'Av. Ricaldoni 2421, Montevideo',
      // Seis decimales, como la columna de la base.
      lat: -34.884123,
      lng: -56.1635,
      active: true,
      createdAt: '2026-12-16T12:00:00.000Z',
    });
    expect(world.memory.destinations).toEqual([
      expect.objectContaining({ id: BigInt(destination.id), companyId: world.company.id, lat: -34.884123 }),
    ]);
    expect(world.memory.changeLog.at(-1)).toEqual(
      expect.objectContaining({
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'destination',
        entityId: BigInt(destination.id),
        action: 'CREATE',
        after: {
          name: 'Colegio Alemán',
          addressLine: 'Av. Ricaldoni 2421, Montevideo',
          lat: -34.884123,
          lng: -56.1635,
          active: true,
        },
      }),
    );
  });

  it('[R-14] [UX-09] validates the destination, with messages that say what to do', async () => {
    const world = await destinationWorld();
    const fields = async (body: object) => (await world.destinations.create(body)).body.error?.fields;
    expect(await fields({ ...SCHOOL, name: '   ' })).toEqual({ name: expect.any(String) });
    expect(await fields({ ...SCHOOL, name: 'x'.repeat(121) })).toEqual({
      name: 'El nombre puede tener hasta 120 letras.',
    });
    expect(await fields({ ...SCHOOL, addressLine: 'x'.repeat(256) })).toEqual({
      addressLine: 'La dirección puede tener hasta 255 letras.',
    });
    expect(await fields({ ...SCHOOL, lat: 90.1 })).toEqual({ lat: 'Elegí el lugar en el mapa.' });
    expect(await fields({ ...SCHOOL, lat: -90.1 })).toEqual({ lat: 'Elegí el lugar en el mapa.' });
    expect(await fields({ ...SCHOOL, lng: 180.1 })).toEqual({ lng: 'Elegí el lugar en el mapa.' });
    expect(await fields({ ...SCHOOL, lng: -180.1 })).toEqual({ lng: 'Elegí el lugar en el mapa.' });
    expect(await fields({ name: 'Club' })).toEqual({
      addressLine: 'Escribí la dirección.',
      lat: 'Elegí el lugar en el mapa.',
      lng: 'Elegí el lugar en el mapa.',
    });
    for (const edge of [
      { name: 'x'.repeat(120), lat: 90, lng: 180 },
      { addressLine: 'x'.repeat(255), lat: -90, lng: -180 },
    ]) {
      expect((await world.destinations.create({ ...SCHOOL, ...edge })).status).toBe(201);
    }
  });

  it('[R-14] searches the destinations of the company by name, filtered by active, paginated', async () => {
    const world = await destinationWorld();
    await world.add(world.company.id, { name: 'Club Náutico' });
    await world.add(world.company.id, { name: 'Colegio Alemán' });
    const old = await world.add(world.company.id, { name: 'Colegio Inglés' });
    await world.destinations.deactivate(old.id);
    await world.add(world.other.id, { name: 'Colegio de otra empresa' });

    const names = async (query: string) =>
      destinationListSchema.parse((await world.destinations.list(query)).body).data.map((d) => d.name);
    expect(await names('')).toEqual(['Club Náutico', 'Colegio Alemán', 'Colegio Inglés']);
    expect(await names('?search=COLEGIO')).toEqual(['Colegio Alemán', 'Colegio Inglés']);
    expect(await names('?search=nautico')).toEqual(['Club Náutico']);
    expect(await names('?search=colegio&active=true')).toEqual(['Colegio Alemán']);
    expect(await names('?active=false')).toEqual(['Colegio Inglés']);
    expect(await names('?search=%20%20')).toEqual(['Club Náutico', 'Colegio Alemán', 'Colegio Inglés']);
    const page2 = (await world.destinations.list('?pageSize=2&page=2')).body;
    expect(page2).toMatchObject({ total: 3, data: [{ name: 'Colegio Inglés' }] });
    expect((await world.destinations.list(`?search=${'x'.repeat(121)}`)).status).toBe(400);
  });

  it('[R-14] changes the name, or the whole location, and logs before and after', async () => {
    const world = await destinationWorld();
    const stored = await world.add(world.company.id);

    const renamed = await world.destinations.update(stored.id, { name: 'Colegio Alemán de Montevideo' });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({
      name: 'Colegio Alemán de Montevideo',
      addressLine: SCHOOL.addressLine,
      lat: SCHOOL.lat,
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'destination',
      entityId: stored.id,
      action: 'UPDATE',
      before: { name: 'Colegio Alemán', lat: SCHOOL.lat },
      after: { name: 'Colegio Alemán de Montevideo', lat: SCHOOL.lat },
    });

    const moved = await world.destinations.update(stored.id, {
      addressLine: 'Bv. Artigas 1, Montevideo',
      lat: -34.9000004,
      lng: -56.1500006,
    });
    expect(destinationSchema.parse(moved.body)).toMatchObject({
      name: 'Colegio Alemán de Montevideo',
      addressLine: 'Bv. Artigas 1, Montevideo',
      lat: -34.9,
      lng: -56.150001,
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      before: { addressLine: SCHOOL.addressLine, lat: SCHOOL.lat, lng: SCHOOL.lng },
      after: { addressLine: 'Bv. Artigas 1, Montevideo', lat: -34.9, lng: -56.150001 },
    });
  });

  it('[R-14] the location changes whole: address and point together', async () => {
    const world = await destinationWorld();
    const stored = await world.add(world.company.id);
    const message = 'Para cambiar la ubicación, elegí el lugar en el mapa: dirección y punto juntos.';
    for (const body of [
      { addressLine: 'Otra 1' },
      { lat: -34.9 },
      { lat: -34.9, lng: -56.1 },
      { name: 'Club', addressLine: 'Otra 1', lat: -34.9 },
    ]) {
      const response = await world.destinations.update(stored.id, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.fields).toEqual({ lat: message });
    }
    const empty = await world.destinations.update(stored.id, {});
    expect(empty.body.error.fields).toEqual({ _: 'Mandá el nombre o la ubicación para cambiar.' });
    expect(world.memory.changeLog).toEqual([]);
  });

  it('[RN-33] deactivates a destination instead of deleting it, and activates it again', async () => {
    const world = await destinationWorld();
    const stored = await world.add(world.company.id);

    const off = await world.destinations.deactivate(stored.id);
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ id: stored.id.toString(), active: false });
    expect(world.memory.destinations).toHaveLength(1);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'destination',
      action: 'DEACTIVATE',
      before: { active: true },
      after: { active: false, name: 'Colegio Alemán' },
    });
    const logged = world.memory.changeLog.length;
    expect((await world.destinations.deactivate(stored.id)).body).toMatchObject({ active: false });
    expect(world.memory.changeLog).toHaveLength(logged);

    const on = await world.destinations.activate(stored.id);
    expect(on.body).toMatchObject({ active: true });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      action: 'UPDATE',
      before: { active: false },
      after: { active: true },
    });
    expect((await world.destinations.activate(stored.id)).status).toBe(200);
    expect(world.memory.changeLog).toHaveLength(logged + 1);
  });

  it('[RN-08] a destination of another company does not exist for this one', async () => {
    const world = await destinationWorld();
    const foreign = await world.add(world.other.id, { name: 'De otra' });
    for (const response of [
      await world.destinations.update(foreign.id, { name: 'Mío' }),
      await world.destinations.deactivate(foreign.id),
      await world.destinations.activate(foreign.id),
      await world.destinations.update(999_999n, { name: 'Mío' }),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    expect(world.memory.destinations.find((d) => d.id === foreign.id)).toMatchObject({ name: 'De otra', active: true });
    expect(world.memory.changeLog).toEqual([]);
  });
});
