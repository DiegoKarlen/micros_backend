import { describe, expect, it } from 'vitest';
import { addressMessages } from '../src/services/address.service';
import { familyMessages } from '../src/services/family.service';
import { familyWorld, type FamilyWorld } from './helpers/families';

const NOW = '2026-12-16T12:00:00.000Z';
const CREATED = '2026-12-01T12:00:00.000Z';
const grannyPlace = { addressLine: 'Comercio 1200', lat: -34.8923, lng: -56.1402 };
const granny = { shortName: 'Abuela', ...grannyPlace };
const home = { addressLine: 'Rivera 2100', lat: -34.9001, lng: -56.1605 };
const moved = { addressLine: 'Larrañaga 3300', lat: -34.8801, lng: -56.1552 };

const addressesPath = (world: FamilyWorld) => `/families/${world.family.id}/addresses`;

describe('familia y fin del asistente (F-16, E-12)', () => {
  it('[F-16] the guardian and the company see the family with its children, guardians and addresses', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    const address = memory.addAddress(world.family.id);
    memory.addAddress(world.family.id, { active: false });
    const ana = memory.addPassenger(world.company.id, { familyId: world.family.id, firstName: 'Ana' });
    const inactive = memory.addPassenger(world.company.id, { familyId: world.family.id, status: 'INACTIVE' });
    memory.addFamily(world.mother.userId, inactive.id, 'GUARDIAN');

    const body = (await world.as(world.mother).get(`/families/${world.family.id}`)).body;
    // Un hermano del que no es responsable, o uno dado de baja, no lo ve (RN-26).
    expect(body).toEqual({
      id: world.family.id.toString(),
      name: 'Familia Pérez',
      passengers: [
        expect.objectContaining({
          id: tomas.id.toString(),
          documentNumber: null,
          familyMembers: [
            { userId: world.mother.userId.toString(), type: 'GUARDIAN', ...world.nameOf(world.mother.userId) },
            {
              userId: world.grandmother.userId.toString(),
              type: 'AUTHORIZED',
              ...world.nameOf(world.grandmother.userId),
            },
          ],
        }),
      ],
      addresses: [expect.objectContaining({ id: address.id.toString(), shortName: 'Casa' })],
    });

    const all = (await world.as(world.admin).get(`/families/${world.family.id}`)).body.passengers;
    expect(all.map((one: { id: string; familyMembers: object[] }) => [one.id, one.familyMembers.length])).toEqual([
      [tomas.id.toString(), 2],
      [ana.id.toString(), 0],
      [inactive.id.toString(), 1],
    ]);
  });

  it('[RN-08] [RN-26] a family of somebody else or of another company does not exist', async () => {
    const world = await familyWorld();
    const neighbours = world.memory.addFamilyGroup(world.company.id);
    const foreign = world.memory.addFamilyGroup(world.other.id);
    const request = async (user: { token: string }, id: bigint) => {
      const client = world.as(user);
      return [
        (await client.get(`/families/${id}`)).status,
        (await client.post(`/families/${id}/confirm-details`)).status,
        (await client.get(`/families/${id}/addresses`)).status,
        (await client.post(`/families/${id}/addresses`, granny)).status,
      ];
    };
    expect(await request(world.mother, neighbours.id)).toEqual([404, 404, 404, 404]);
    expect(await request(world.admin, foreign.id)).toEqual([404, 404, 404, 404]);
    expect(world.memory.addresses).toEqual([]);
  });

  it('[E-12] [RN-20] [RN-22] without a document or an accepted address it says what is missing and changes nothing', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    const ana = memory.addPassenger(world.company.id, { familyId: world.family.id, firstName: 'Ana' });
    memory.addAddress(world.family.id, { status: 'PENDING' });
    const confirm = () => world.as(world.admin).post(`/families/${world.family.id}/confirm-details`);

    const both = await confirm();
    const missing = {
      documentNumber: familyMessages.missingDocument('Tomás, Ana'),
      addresses: familyMessages.missingAddress,
    };
    expect(both.status).toBe(409);
    expect(both.body.error).toEqual({
      code: 'DETAILS_INCOMPLETE',
      message: 'Falta el documento de Tomás, Ana. Falta al menos un domicilio aceptado.',
      fields: missing,
    });
    tomas.documentNumber = '1111111';
    ana.documentNumber = '2222222';
    expect((await confirm()).body.error.fields).toEqual({ addresses: missing.addresses });
    memory.addAddress(world.family.id);
    ana.documentNumber = null;
    expect((await confirm()).body.error.fields).toEqual({ documentNumber: 'Falta el documento de Ana.' });
    expect([tomas.status, ana.status]).toEqual(['WAITING_FOR_FAMILY', 'WAITING_FOR_FAMILY']);
    expect(world.newLog()).toEqual([]);
  });

  it('[F-16] [E-12] [RN-10] on confirming, the children who were waiting are ready and start to count', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    memory.addAddress(world.family.id);
    tomas.documentNumber = '1111111';
    const sibling = (data: object) => memory.addPassenger(world.company.id, { familyId: world.family.id, ...data });
    const inactive = sibling({ status: 'INACTIVE' });
    const ready = sibling({ status: 'READY', activatedAt: new Date(CREATED), documentNumber: '3333333' });
    // De este no es responsable la mamá: no lo confirma ella, ni la frena que le falte el documento.
    const others = sibling({ firstName: 'Ana' });
    memory.addFamily(world.mother.userId, ready.id, 'GUARDIAN');

    const response = await world.as(world.mother).post(`/families/${world.family.id}/confirm-details`);
    expect(response.status).toBe(200);
    expect(response.body.passengers).toEqual([
      expect.objectContaining({ id: tomas.id.toString(), status: 'READY' }),
      expect.objectContaining({ id: ready.id.toString(), status: 'READY' }),
    ]);
    expect(tomas).toMatchObject({ status: 'READY', activatedAt: new Date(NOW) });
    expect(ready.activatedAt).toEqual(new Date(CREATED));
    expect([inactive.status, others.status]).toEqual(['INACTIVE', 'WAITING_FOR_FAMILY']);
    const logged = {
      firstName: 'Tomás',
      lastName: 'Pérez',
      documentNumber: '1111111',
      destinationId: world.school.id.toString(),
      ridesOutbound: true,
      ridesReturn: true,
    };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.mother.userId,
        entity: 'passenger',
        entityId: tomas.id,
        passengerId: tomas.id,
        action: 'UPDATE',
        before: { ...logged, status: 'WAITING_FOR_FAMILY' },
        after: { ...logged, status: 'READY' },
      },
    ]);

    // Confirmar otra vez no cambia nada.
    expect((await world.as(world.mother).post(`/families/${world.family.id}/confirm-details`)).status).toBe(200);
    expect(world.newLog()).toEqual([]);
  });
});

describe('domicilios (E-05, F-16, E-13)', () => {
  it('[E-05] [F-16] the guardian adds an address, accepted at once if nobody is on a route', async () => {
    const world = await familyWorld();
    const response = await world
      .as(world.mother)
      .post(addressesPath(world), { ...granny, lat: -34.89230049, lng: -56.14020049 });
    expect(response.status).toBe(201);
    const dto = {
      id: response.body.id,
      familyId: world.family.id.toString(),
      ...granny,
      status: 'ACCEPTED',
      pendingChange: null,
      createdAt: NOW,
    };
    expect(response.body).toEqual(dto);
    expect((await world.as(world.admin).get(addressesPath(world))).body).toEqual({ data: [dto], total: 1 });
    expect(world.memory.addresses.at(-1)!.createdBy).toBe(world.mother.userId);
    expect(world.memory.addressChanges).toEqual([]);
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.mother.userId,
        entity: 'address',
        entityId: BigInt(dto.id),
        passengerId: world.tomas.id,
        action: 'CREATE',
        after: { ...granny, status: 'ACCEPTED', requested: null },
      },
    ]);
  });

  it('[E-09] [RN-71] the change is in the history of each active sibling, or of nobody if all are inactive', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    const ana = memory.addPassenger(world.company.id, { familyId: world.family.id });
    memory.addPassenger(world.company.id, { familyId: world.family.id, status: 'INACTIVE' });
    const admin = world.as(world.admin);
    await admin.post(addressesPath(world), granny);
    expect(world.newLog().map((row) => row.passengerId)).toEqual([tomas.id, ana.id]);
    for (const one of memory.passengers) one.status = 'INACTIVE';
    await admin.post(addressesPath(world), granny);
    expect(world.newLog().map((row) => row.passengerId)).toEqual([null]);
  });

  it('[E-05] changes the short name at once, and saving the same thing leaves no trace', async () => {
    const world = await familyWorld();
    const address = world.memory.addAddress(world.family.id);
    world.memory.assign(world.tomas.id);
    const mother = world.as(world.mother);
    const path = `/addresses/${address.id}`;
    const response = await mother.patch(path, { shortName: 'Casa de mamá' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ shortName: 'Casa de mamá', ...home, pendingChange: null });
    const logged = { ...home, status: 'ACCEPTED', requested: null };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.mother.userId,
        entity: 'address',
        entityId: address.id,
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: { shortName: 'Casa', ...logged },
        after: { shortName: 'Casa de mamá', ...logged },
      },
    ]);
    await mother.patch(path, { shortName: 'Casa de mamá', location: home });
    expect(world.newLog()).toEqual([]);
    expect(world.memory.addressChanges).toEqual([]);
  });

  it('[RN-08] [RN-26] an address of another family or company does not exist', async () => {
    const world = await familyWorld();
    const neighbour = world.memory.addAddress(world.memory.addFamilyGroup(world.company.id).id);
    const foreign = world.memory.addAddress(world.memory.addFamilyGroup(world.other.id).id);
    for (const [user, address] of [
      [world.mother, neighbour],
      [world.admin, foreign],
    ] as const) {
      expect((await world.as(user).patch(`/addresses/${address.id}`, { shortName: 'X' })).status).toBe(404);
      expect((await world.as(user).delete(`/addresses/${address.id}`)).status).toBe(404);
      expect(address).toMatchObject({ shortName: 'Casa', active: true });
    }
  });

  it('[E-05] removes an address nothing uses, and logs it', async () => {
    const world = await familyWorld();
    const address = world.memory.addAddress(world.family.id);
    const response = await world.as(world.mother).delete(`/addresses/${address.id}`);
    expect(response.status).toBe(204);
    expect(address.active).toBe(false);
    expect((await world.as(world.mother).get(addressesPath(world))).body).toEqual({ data: [], total: 0 });
    const logged = { shortName: 'Casa', ...home, status: 'ACCEPTED', requested: null };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.mother.userId,
        entity: 'address',
        entityId: address.id,
        passengerId: world.tomas.id,
        action: 'DEACTIVATE',
        before: { ...logged, active: true },
        after: { ...logged, active: false },
      },
    ]);
  });

  it('[E-05] an address in a weekly plan, or in a change for today or later, stays', async () => {
    const world = await familyWorld();
    const { memory } = world;
    const planned = memory.addAddress(world.family.id);
    const dated = memory.addAddress(world.family.id);
    const mother = world.as(world.mother);
    const entries = [{ weekday: 1, direction: 'OUTBOUND', addressId: planned.id.toString() }];
    await mother.put(`/passengers/${world.tomas.id}/weekly-plan`, { entries });
    // A la 01:00 UTC del 17 en Montevideo todavía es 16 (RNF-19).
    world.clock.advance(13 * 60 * 60 * 1000);
    // Pasaron 13 horas: entra de nuevo.
    const { tokens } = (await world.login(world.mother.email)).body;
    const later = world.as({ token: tokens.accessToken });
    const today = { addressId: dated.id, date: '2026-12-16', canceled: false };
    memory.addressesByDate.push(today);
    for (const address of [planned, dated]) {
      const response = await later.delete(`/addresses/${address.id}`);
      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({ code: 'ADDRESS_IN_USE', message: addressMessages.inUse });
      expect(address.active).toBe(true);
    }
    today.date = '2026-12-15';
    expect((await later.delete(`/addresses/${dated.id}`)).status).toBe(204);
  });

  it('[RN-22] [E-12] the last accepted address stays while a child is ready', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    const address = memory.addAddress(world.family.id);
    const pending = memory.addAddress(world.family.id, { status: 'PENDING' });
    const inactive = memory.addPassenger(world.company.id, { familyId: world.family.id, status: 'INACTIVE' });
    tomas.status = 'READY';
    const admin = world.as(world.admin);
    const refused = await admin.delete(`/addresses/${address.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'LAST_ADDRESS', message: addressMessages.last });
    expect(address.active).toBe(true);
    // Uno que todavía espera sí se puede quitar, y el aceptado también si hay otro.
    expect((await admin.delete(`/addresses/${pending.id}`)).status).toBe(204);
    memory.addAddress(world.family.id);
    expect((await admin.delete(`/addresses/${address.id}`)).status).toBe(204);
    expect(inactive.status).toBe('INACTIVE');
  });
});

describe('aprobación de domicilios (E-14, RN-23)', () => {
  /** Tomás va en un recorrido y su familia tiene un domicilio aceptado. */
  async function assignedWorld() {
    const world = await familyWorld();
    const address = world.memory.addAddress(world.family.id);
    const assignment = world.memory.assign(world.tomas.id);
    const admin = world.as(world.admin);
    const pending = async () => (await admin.get('/addresses/pending-changes')).body;
    const { firstName, lastName } = world.nameOf(world.mother.userId);
    const requestedBy = { id: world.mother.userId.toString(), firstName, lastName };
    const family = { id: world.family.id.toString(), name: 'Familia Pérez' };
    return {
      ...world,
      address,
      assignment,
      adminApi: admin,
      motherApi: world.as(world.mother),
      pending,
      requestedBy,
      group: family,
    };
  }

  it('[RN-23] [E-14] a new address waits for the company, which accepts it', async () => {
    const world = await assignedWorld();
    const created = await world.motherApi.post(addressesPath(world), granny);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ ...granny, status: 'PENDING', pendingChange: null });
    const addressId = BigInt(created.body.id);
    const change = world.memory.addressChanges.at(-1)!;
    expect(await world.pending()).toEqual({
      data: [
        {
          id: change.id.toString(),
          addressId: created.body.id,
          family: world.group,
          shortName: 'Abuela',
          current: null,
          requested: grannyPlace,
          requestedBy: world.requestedBy,
          createdAt: NOW,
        },
      ],
      total: 1,
    });
    world.newLog();

    const accepted = await world.adminApi.post(`/addresses/pending-changes/${change.id}/accept`);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toEqual({ ...created.body, status: 'ACCEPTED' });
    const resolved = { resolvedBy: world.admin.userId, resolvedAt: new Date(NOW) };
    expect(world.memory.addresses.at(-1)).toMatchObject({ status: 'ACCEPTED', ...resolved });
    expect(change).toMatchObject({ status: 'ACCEPTED', ...resolved });
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'address',
        entityId: addressId,
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: { ...granny, status: 'PENDING', requested: grannyPlace },
        after: { ...granny, status: 'ACCEPTED', requested: null },
      },
    ]);
    expect(await world.pending()).toEqual({ data: [], total: 0 });
  });

  it('[RN-23] [E-14] a changed address keeps the old place until the company accepts the new one', async () => {
    const world = await assignedWorld();
    const path = `/addresses/${world.address.id}`;
    const response = await world.motherApi.patch(path, { location: moved });
    const change = world.memory.addressChanges.at(-1)!;
    const id = change.id.toString();
    expect(response.body).toMatchObject({ ...home, status: 'ACCEPTED', pendingChange: { id, ...moved } });
    expect((await world.pending()).data).toEqual([
      {
        id,
        addressId: world.address.id.toString(),
        family: world.group,
        shortName: 'Casa',
        current: home,
        requested: moved,
        requestedBy: world.requestedBy,
        createdAt: NOW,
      },
    ]);
    const logged = { shortName: 'Casa', status: 'ACCEPTED' };
    expect(world.newLog()).toEqual([
      expect.objectContaining({
        action: 'UPDATE',
        before: { ...logged, ...home, requested: null },
        after: { ...logged, ...home, requested: moved },
      }),
    ]);

    const accepted = await world.adminApi.post(`/addresses/pending-changes/${id}/accept`);
    expect(accepted.body).toMatchObject({ ...moved, status: 'ACCEPTED', pendingChange: null });
    // El domicilio ya estaba aceptado: quien resolvió queda en el cambio.
    expect(world.address.resolvedBy).toBeUndefined();
    expect(world.newLog()).toEqual([
      expect.objectContaining({
        before: { ...logged, ...home, requested: moved },
        after: { ...logged, ...moved, requested: null },
      }),
    ]);
    // Ya está resuelto: no se resuelve dos veces.
    expect((await world.adminApi.post(`/addresses/pending-changes/${id}/accept`)).status).toBe(404);
    expect((await world.adminApi.post(`/addresses/pending-changes/${id}/reject`)).status).toBe(404);
  });

  it('[E-14] when two people resolve it at the same time, only the first one counts', async () => {
    const world = await assignedWorld();
    await world.motherApi.patch(`/addresses/${world.address.id}`, { location: moved });
    const { addresses } = world.memory.repositories;
    const change = world.memory.addressChanges.at(-1)!;
    const read = addresses.findPendingChange;
    addresses.findPendingChange = async (scope, id, tx) => {
      const found = await read(scope, id, tx);
      // Otro administrador lo rechaza justo después de que se leyó.
      change.status = 'REJECTED';
      return found;
    };
    expect((await world.adminApi.post(`/addresses/pending-changes/${change.id}/accept`)).status).toBe(404);
    expect(world.address).toMatchObject(home);
  });

  it('[E-14] rejecting a change keeps the old place; rejecting a new address removes it', async () => {
    const world = await assignedWorld();
    const { memory } = world;
    await world.motherApi.patch(`/addresses/${world.address.id}`, { location: moved });
    const change = memory.addressChanges.at(-1)!;
    world.newLog();
    expect((await world.adminApi.post(`/addresses/pending-changes/${change.id}/reject`)).status).toBe(204);
    const resolved = { resolvedBy: world.admin.userId, resolvedAt: new Date(NOW) };
    expect(change).toMatchObject({ status: 'REJECTED', ...resolved });
    expect(world.address).toMatchObject({ ...home, status: 'ACCEPTED', active: true });
    const logged = { shortName: 'Casa', ...home, status: 'ACCEPTED' };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'address',
        entityId: world.address.id,
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: { ...logged, requested: moved },
        after: { ...logged, requested: null },
      },
    ]);

    await world.motherApi.post(addressesPath(world), granny);
    world.newLog();
    const created = memory.addressChanges.at(-1)!;
    expect((await world.adminApi.post(`/addresses/pending-changes/${created.id}/reject`)).status).toBe(204);
    expect(memory.addresses.at(-1)).toMatchObject({ ...granny, status: 'REJECTED', active: false, ...resolved });
    expect((await world.motherApi.get(addressesPath(world))).body.total).toBe(1);
    expect(world.newLog()).toEqual([
      expect.objectContaining({
        before: { ...granny, status: 'PENDING', requested: grannyPlace },
        after: { ...granny, status: 'REJECTED', requested: null },
      }),
    ]);
  });

  it('[E-14] a newer request replaces the one that was waiting, and going back cancels it', async () => {
    const world = await assignedWorld();
    const path = `/addresses/${world.address.id}`;
    await world.motherApi.patch(path, { location: moved });
    await world.motherApi.patch(path, { location: grannyPlace });
    const [first, second] = world.memory.addressChanges;
    expect(first).toMatchObject({ status: 'REJECTED', resolvedBy: world.mother.userId, resolvedAt: new Date(NOW) });
    expect(second).toMatchObject({ status: 'PENDING', ...grannyPlace });
    expect((await world.pending()).data.map((one: { id: string }) => one.id)).toEqual([second!.id.toString()]);
    // Cada parte de la ubicación cuenta: con una distinta, sigue siendo otro lugar.
    for (const part of [{ addressLine: 'Rivera 2100 bis' }, { lat: -34.91 }, { lng: -56.17 }]) {
      const response = await world.motherApi.patch(path, { location: { ...home, ...part } });
      expect(response.body.pendingChange).toMatchObject({ ...home, ...part });
    }
    const back = await world.motherApi.patch(path, { location: home });
    expect(back.body).toMatchObject({ ...home, pendingChange: null });
    expect((await world.pending()).total).toBe(0);
  });

  it('[RN-23] the family corrects a new address that is still waiting', async () => {
    const world = await assignedWorld();
    const created = await world.motherApi.post(addressesPath(world), granny);
    const path = `/addresses/${created.body.id}`;
    const response = await world.motherApi.patch(path, { location: moved });
    expect(response.body).toMatchObject({ shortName: 'Abuela', ...moved, status: 'PENDING', pendingChange: null });
    expect((await world.pending()).data).toEqual([expect.objectContaining({ current: null, requested: moved })]);
    // Guardar lo mismo no lo saca de la espera.
    await world.motherApi.patch(path, { location: moved });
    expect((await world.pending()).total).toBe(1);
  });

  it('[E-13] [E-14] what the company loads is applied at once and closes what was waiting', async () => {
    const world = await assignedWorld();
    const created = await world.adminApi.post(addressesPath(world), granny);
    expect(created.body.status).toBe('ACCEPTED');

    await world.motherApi.patch(`/addresses/${world.address.id}`, { location: moved });
    const changed = await world.adminApi.patch(`/addresses/${world.address.id}`, { location: grannyPlace });
    expect(changed.body).toMatchObject({ ...grannyPlace, pendingChange: null });
    const resolved = { resolvedBy: world.admin.userId, resolvedAt: new Date(NOW) };
    expect(world.memory.addressChanges.at(-1)).toMatchObject({ status: 'REJECTED', ...resolved });
    expect(world.address.resolvedBy).toBeUndefined();

    const mine = await world.motherApi.post(addressesPath(world), { ...granny, shortName: 'Tía' });
    const fixed = await world.adminApi.patch(`/addresses/${mine.body.id}`, { location: moved });
    expect(fixed.body).toMatchObject({ ...moved, status: 'ACCEPTED' });
    expect(world.memory.addressChanges.at(-1)).toMatchObject({ status: 'ACCEPTED', ...resolved });
    expect(world.memory.addresses.at(-1)).toMatchObject({ status: 'ACCEPTED', ...resolved });
    expect((await world.pending()).total).toBe(0);
  });

  it('[E-14] removing an address closes the change that was waiting', async () => {
    const world = await assignedWorld();
    await world.motherApi.patch(`/addresses/${world.address.id}`, { location: moved });
    expect((await world.motherApi.delete(`/addresses/${world.address.id}`)).status).toBe(204);
    expect(world.memory.addressChanges.at(-1)).toMatchObject({
      status: 'REJECTED',
      resolvedBy: world.mother.userId,
    });
  });

  it('[RN-23] once the route assignment ended, the change needs no approval; on its last day it does', async () => {
    const world = await assignedWorld();
    const path = `/addresses/${world.address.id}`;
    world.assignment.endDate = '2026-12-16';
    expect((await world.motherApi.patch(path, { location: moved })).body.pendingChange).toMatchObject(moved);
    world.assignment.endDate = '2026-12-15';
    const response = await world.motherApi.patch(path, { location: moved });
    expect(response.body).toMatchObject({ ...moved, pendingChange: null });
  });

  it('[RN-08] [E-14] the company sees and resolves only its own changes, by pages', async () => {
    const world = await assignedWorld();
    const { memory } = world;
    const foreign = memory.addAddress(memory.addFamilyGroup(world.other.id).id);
    const now = new Date(NOW);
    await memory.repositories.addresses.requestChange(
      { companyId: world.other.id },
      foreign.id,
      moved,
      world.mother.userId,
      now,
    );
    const theirs = memory.addressChanges.at(-1)!;
    for (const action of ['accept', 'reject']) {
      expect((await world.adminApi.post(`/addresses/pending-changes/${theirs.id}/${action}`)).status).toBe(404);
    }
    expect(theirs.status).toBe('PENDING');
    await world.motherApi.post(addressesPath(world), granny);
    await world.motherApi.post(addressesPath(world), { ...granny, shortName: 'Tía' });
    const page = (await world.adminApi.get('/addresses/pending-changes?page=2&pageSize=1')).body;
    expect(page).toMatchObject({ total: 2, data: [{ shortName: 'Tía' }] });
  });
});
