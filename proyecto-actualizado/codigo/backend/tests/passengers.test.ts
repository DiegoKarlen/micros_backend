import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { passengerMessages } from '../src/services/passenger.service';
import { weeklyPlanMessages } from '../src/services/weekly-plan.service';
import { familyWorld, type FamilyWorld } from './helpers/families';

const NOW = '2026-12-16T12:00:00.000Z';
const CREATED = '2026-12-01T12:00:00.000Z';

const newChild = (world: FamilyWorld, data: object = {}) => ({
  firstName: 'Lucía',
  lastName: 'Gómez',
  destinationId: world.school.id.toString(),
  guardian: { name: 'Eva Gómez', mobilePhone: '099 123 456' },
  ...data,
});

/** Tomás como lo ve la API. */
const tomasDto = (world: FamilyWorld, data: object = {}) => ({
  id: world.tomas.id.toString(),
  familyId: world.family.id.toString(),
  firstName: 'Tomás',
  lastName: 'Pérez',
  status: 'WAITING_FOR_FAMILY',
  destination: { id: world.school.id.toString(), name: 'Colegio Sur' },
  ridesOutbound: true,
  ridesReturn: true,
  documentNumber: null,
  deactivatedAt: null,
  createdAt: CREATED,
  ...data,
});

/** Como lo ve un autorizado: ni siquiera sabe que hay un documento (RN-25). */
const withoutDocument = (passenger: object) =>
  Object.fromEntries(Object.entries(passenger).filter(([field]) => field !== 'documentNumber'));

const tomasLog = (world: FamilyWorld, data: object = {}) => ({
  firstName: 'Tomás',
  lastName: 'Pérez',
  documentNumber: null,
  status: 'WAITING_FOR_FAMILY',
  destinationId: world.school.id.toString(),
  ridesOutbound: true,
  ridesReturn: true,
  ...data,
});

describe('alta de pasajero (E-04, E-06)', () => {
  it('[E-04] [E-06] creates the passenger waiting for the family, with a new family and the invitation to send', async () => {
    const world = await familyWorld();
    const response = await world.as(world.admin).post('/passengers', newChild(world));

    expect(response.status).toBe(201);
    const { passenger, invitation } = response.body;
    expect(passenger).toEqual({
      id: passenger.id,
      familyId: passenger.familyId,
      firstName: 'Lucía',
      lastName: 'Gómez',
      status: 'WAITING_FOR_FAMILY',
      destination: { id: world.school.id.toString(), name: 'Colegio Sur' },
      // Por defecto viaja a la ida y a la vuelta.
      ridesOutbound: true,
      ridesReturn: true,
      documentNumber: null,
      deactivatedAt: null,
      createdAt: NOW,
    });
    expect(world.memory.families.at(-1)).toEqual({
      id: BigInt(passenger.familyId),
      companyId: world.company.id,
      name: 'Familia Gómez',
    });
    expect(invitation.invitation).toMatchObject({
      role: 'GUARDIAN',
      name: 'Eva Gómez',
      mobilePhone: '099 123 456',
      email: null,
      status: 'PENDING',
      passenger: { id: passenger.id, firstName: 'Lucía', lastName: 'Gómez' },
    });
    expect(invitation.whatsappText).toContain(invitation.link);
    expect(world.mailer.outbox).toEqual([]);

    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'passenger',
        entityId: BigInt(passenger.id),
        passengerId: BigInt(passenger.id),
        action: 'CREATE',
        after: {
          firstName: 'Lucía',
          lastName: 'Gómez',
          documentNumber: null,
          status: 'WAITING_FOR_FAMILY',
          destinationId: world.school.id.toString(),
          ridesOutbound: true,
          ridesReturn: true,
          familyId: passenger.familyId,
        },
      },
      expect.objectContaining({
        entity: 'invitation',
        entityId: BigInt(invitation.invitation.id),
        passengerId: BigInt(passenger.id),
        action: 'CREATE',
      }),
    ]);
  });

  it('[F-01] [E-06] whoever accepts that invitation sees the new passenger', async () => {
    const world = await familyWorld();
    const created = await world.as(world.admin).post('/passengers', newChild(world, { ridesReturn: false }));
    expect(created.body.passenger).toMatchObject({ ridesOutbound: true, ridesReturn: false });
    const father = await world.userWith([]);
    const token = new URL(created.body.invitation.link).searchParams.get('token');
    const accepted = await world.as(father).post('/invitations/accept', { token });
    const mine = await world.as({ token: accepted.body.tokens.accessToken }).get('/passengers');
    expect(mine.body.data.map((one: { id: string }) => one.id)).toEqual([created.body.passenger.id]);
  });

  it('[E-06] with an email, the invitation also goes by mail', async () => {
    const world = await familyWorld();
    const guardian = { name: 'Eva', mobilePhone: '099 123 456', email: 'eva@test.local' };
    const response = await world.as(world.admin).post('/passengers', newChild(world, { guardian }));
    expect(world.mailer.outbox).toHaveLength(1);
    expect(world.mailer.outbox[0]).toMatchObject({
      to: 'eva@test.local',
      text: response.body.invitation.whatsappText,
    });
  });

  it('[E-06] a sibling joins the accounts of the guardians, once each, with no other invitation', async () => {
    const world = await familyWorld();
    const { memory } = world;
    // La mamá también es responsable de otro hermano: igual queda vinculada una sola vez.
    const ana = memory.addPassenger(world.company.id, { familyId: world.family.id });
    memory.addFamily(world.mother.userId, ana.id, 'GUARDIAN');
    // El papá tiene una invitación sin aceptar: como ya hay una responsable, no se lo invita de nuevo.
    await world.as(world.admin).post('/invitations', {
      role: 'GUARDIAN',
      name: 'Papá',
      mobilePhone: '099 111 222',
      passengerId: ana.id.toString(),
    });
    world.newLog();
    const body = { ...newChild(world, { guardian: undefined }), familyId: world.family.id.toString() };
    const response = await world.as(world.admin).post('/passengers', body);

    expect(response.status).toBe(201);
    expect(response.body.invitation).toBeNull();
    const id = BigInt(response.body.passenger.id);
    expect(response.body.passenger.familyId).toBe(world.family.id.toString());
    // La abuela es autorizada: no se suma sola.
    const links = memory.familyRoles.filter((link) => link.passengerId === id);
    expect(links).toEqual([
      expect.objectContaining({
        userId: world.mother.userId,
        role: 'GUARDIAN',
        active: true,
        invitedBy: world.admin.userId,
      }),
    ]);
    expect(world.newLog()).toEqual([
      expect.objectContaining({ entity: 'passenger', entityId: id, action: 'CREATE' }),
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'family_member',
        entityId: links[0]!.id,
        passengerId: id,
        action: 'CREATE',
        after: { type: 'GUARDIAN', userId: world.mother.userId.toString(), active: true },
      },
    ]);
    expect((await world.as(world.mother).get(`/passengers/${id}`)).status).toBe(200);
    expect((await world.as(world.grandmother).get(`/passengers/${id}`)).status).toBe(404);
  });

  it('[E-06] a sibling of a family that has not accepted yet gets an invitation for the same contact', async () => {
    const world = await familyWorld();
    const admin = world.as(world.admin);
    const guardian = { name: 'Eva', mobilePhone: '099 123 456', email: 'eva@test.local' };
    const first = (await admin.post('/passengers', newChild(world, { guardian }))).body.passenger;
    const sibling = { ...newChild(world, { guardian: undefined, firstName: 'Juan' }), familyId: first.familyId };
    const { invitation, passenger } = (await admin.post('/passengers', sibling)).body;
    expect(invitation.invitation).toMatchObject({
      role: 'GUARDIAN',
      ...guardian,
      passenger: { id: passenger.id, firstName: 'Juan' },
    });

    // Sin email, la del hermano tampoco lo tiene; y si ya no hay ninguna abierta, no se inventa un contacto.
    const second = (await admin.post('/passengers', newChild(world))).body;
    const another = { ...sibling, familyId: second.passenger.familyId };
    const third = (await admin.post('/passengers', another)).body;
    expect(third.invitation.invitation.email).toBeNull();
    for (const sent of world.memory.invitations) sent.canceledAt = new Date(NOW);
    expect((await admin.post('/passengers', another)).body.invitation).toBeNull();
  });

  it('[RN-08] [R-14] rejects a destination or a family that is not an active one of the company, and saves nothing', async () => {
    const world = await familyWorld();
    const admin = world.as(world.admin);
    const elsewhere = world.memory.addDestination(world.other.id);
    const closed = world.memory.addDestination(world.company.id, 'Club', false);
    const counts = () => [world.memory.passengers.length, world.memory.families.length, world.memory.changeLog.length];
    const otherFamily = world.memory.addFamilyGroup(world.other.id);
    const before = counts();
    for (const destinationId of [elsewhere.id, closed.id, 999_999n]) {
      const response = await admin.post('/passengers', newChild(world, { destinationId: destinationId.toString() }));
      expect(response.status).toBe(400);
      expect(response.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: messages.validation,
        fields: { destinationId: passengerMessages.destination },
      });
    }
    const sibling = { ...newChild(world, { guardian: undefined }), familyId: otherFamily.id.toString() };
    const response = await admin.post('/passengers', sibling);
    expect(response.status).toBe(400);
    expect(response.body.error.fields).toEqual({ familyId: passengerMessages.family });
    expect(counts()).toEqual(before);
  });

  it('[E-04] asks for the name, a way to travel and a guardian or a family', async () => {
    const world = await familyWorld();
    const admin = world.as(world.admin);
    const fieldsOf = async (data: object) =>
      Object.keys((await admin.post('/passengers', newChild(world, data))).body.error.fields);
    expect(await fieldsOf({ firstName: ' ' })).toEqual(['firstName']);
    expect(await fieldsOf({ ridesOutbound: false, ridesReturn: false })).toEqual(['ridesOutbound']);
    expect(await fieldsOf({ guardian: undefined })).toEqual(['guardian']);
  });
});

describe('quién ve a cada pasajero (E-12, F-03, RN-25, RN-26)', () => {
  it('[E-12] the company lists all its passengers by last name, with filters and pages', async () => {
    const world = await familyWorld();
    const { memory, company } = world;
    const club = memory.addDestination(company.id, 'Club');
    const ana = memory.addPassenger(company.id, { firstName: 'Ana', lastName: 'Acosta', destinationId: club.id });
    const luis = memory.addPassenger(company.id, { firstName: 'Luis', lastName: 'Zeta', status: 'READY' });
    memory.addPassenger(world.other.id, { lastName: 'Ajeno' });
    // Los dos que crea el mundo para dar de alta a la familia no son parte del caso.
    const mine = [ana.id, luis.id, world.tomas.id].map(String);
    const list = async (query: string) => {
      const { data, total } = (await world.as(world.admin).get(`/passengers${query}`)).body;
      return { total, ids: data.map((one: { id: string }) => one.id).filter((id: string) => mine.includes(id)) };
    };

    const all = await list('');
    expect(all.ids).toEqual([ana.id, world.tomas.id, luis.id].map(String));
    expect(all.total).toBe(memory.passengers.filter((one) => one.companyId === company.id).length);
    expect(await list('?status=READY')).toEqual({ total: 1, ids: [luis.id.toString()] });
    expect(await list(`?destinationId=${club.id}`)).toEqual({ total: 1, ids: [ana.id.toString()] });
    expect(await list('?pageSize=1&page=1')).toEqual({ total: all.total, ids: [ana.id.toString()] });
    const tomas = await world.as(world.admin).get(`/passengers?destinationId=${world.school.id}`);
    expect(tomas.body).toEqual({ data: [tomasDto(world)], total: 1 });
  });

  it('[F-03] [RN-26] [RN-25] the family sees only its own, and an authorized person gets no document', async () => {
    const world = await familyWorld();
    world.memory.addPassenger(world.company.id, { firstName: 'Ajeno' });
    world.tomas.documentNumber = '51234567';
    const mother = await world.as(world.mother).get('/passengers');
    expect(mother.body).toEqual({ data: [tomasDto(world, { documentNumber: '51234567' })], total: 1 });

    const basic = withoutDocument(tomasDto(world));
    expect((await world.as(world.grandmother).get('/passengers')).body).toEqual({ data: [basic], total: 1 });
  });

  it('[E-15] the company sees the whole card: document, addresses, family and invitations', async () => {
    const world = await familyWorld();
    const address = world.memory.addAddress(world.family.id);
    await world.as(world.admin).post('/invitations', {
      role: 'GUARDIAN',
      name: 'Papá',
      mobilePhone: '099 111 222',
      passengerId: world.tomas.id.toString(),
    });
    await world.as(world.admin).post('/passengers', newChild(world));
    const familyMembers = [
      { userId: world.mother.userId.toString(), type: 'GUARDIAN', ...world.nameOf(world.mother.userId) },
      { userId: world.grandmother.userId.toString(), type: 'AUTHORIZED', ...world.nameOf(world.grandmother.userId) },
    ];
    const addresses = [
      {
        id: address.id.toString(),
        familyId: world.family.id.toString(),
        shortName: 'Casa',
        addressLine: 'Rivera 2100',
        lat: -34.9001,
        lng: -56.1605,
        status: 'ACCEPTED',
        pendingChange: null,
        createdAt: CREATED,
      },
    ];
    const card = await world.as(world.admin).get(`/passengers/${world.tomas.id}`);
    expect(card.body).toEqual({
      ...tomasDto(world),
      addresses,
      familyMembers,
      invitations: [expect.objectContaining({ name: 'Papá', status: 'PENDING' })],
      routes: [],
    });

    // El responsable ve todo lo de su hijo, menos las invitaciones, que son de la empresa.
    const mine = await world.as(world.mother).get(`/passengers/${world.tomas.id}`);
    expect(mine.body).toEqual({ ...tomasDto(world), addresses, familyMembers });
  });

  it('[RN-25] [F-14] an authorized person gets no document, addresses or family, and cannot reach them', async () => {
    const world = await familyWorld();
    world.memory.addAddress(world.family.id);
    const basic = withoutDocument(tomasDto(world));
    const grandmother = world.as(world.grandmother);
    expect((await grandmother.get(`/passengers/${world.tomas.id}`)).body).toEqual(basic);

    // Aunque sea responsable de otro chico, de este sigue siendo autorizada.
    const other = world.memory.addPassenger(world.company.id);
    world.memory.addFamily(world.grandmother.userId, other.id, 'GUARDIAN');
    const document = { documentNumber: '4123456' };
    expect((await grandmother.put(`/passengers/${other.id}/document`, document)).status).toBe(200);
    expect((await grandmother.put(`/passengers/${world.tomas.id}/document`, document)).status).toBe(404);
    expect((await grandmother.get(`/passengers/${world.tomas.id}/family-members`)).status).toBe(404);
    expect((await grandmother.get(`/passengers/${world.tomas.id}/weekly-plan`)).status).toBe(404);
    expect((await grandmother.get(`/families/${world.family.id}`)).status).toBe(404);
    const seen = (await grandmother.get('/passengers')).body.data;
    expect(seen.map((one: { documentNumber?: string }) => one.documentNumber)).toEqual([undefined, '4123456']);
  });

  it('[RN-08] [RN-26] a passenger of another family or company does not exist', async () => {
    const world = await familyWorld();
    const neighbour = world.memory.addPassenger(world.company.id);
    const foreign = world.memory.addPassenger(world.other.id);
    expect((await world.as(world.mother).get(`/passengers/${neighbour.id}`)).status).toBe(404);
    expect((await world.as(world.admin).get(`/passengers/${foreign.id}`)).status).toBe(404);
    expect((await world.as(world.admin).patch(`/passengers/${foreign.id}`, { firstName: 'X' })).status).toBe(404);
    expect((await world.as(world.admin).delete(`/passengers/${foreign.id}`)).status).toBe(404);
    expect(foreign).toMatchObject({ firstName: 'Tomás', status: 'WAITING_FOR_FAMILY' });
  });
});

describe('cambios y documento (E-15, RN-20)', () => {
  it('[E-15] changes the name, the destination and how the passenger travels, and logs it', async () => {
    const world = await familyWorld();
    const club = world.memory.addDestination(world.company.id, 'Club');
    const admin = world.as(world.admin);
    const body = { firstName: 'Tomi', destinationId: club.id.toString(), ridesReturn: false };
    const response = await admin.patch(`/passengers/${world.tomas.id}`, body);
    expect(response.status).toBe(200);
    const destination = { id: club.id.toString(), name: 'Club' };
    expect(response.body).toEqual(tomasDto(world, { firstName: 'Tomi', destination, ridesReturn: false }));
    const after = { firstName: 'Tomi', destinationId: club.id.toString(), ridesReturn: false };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'passenger',
        entityId: world.tomas.id,
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: tomasLog(world),
        after: tomasLog(world, after),
      },
    ]);
  });

  it('[E-15] a passenger travels at least one way, and the destination is an active one', async () => {
    const world = await familyWorld();
    const admin = world.as(world.admin);
    const path = `/passengers/${world.tomas.id}`;
    expect((await admin.patch(path, { ridesOutbound: false })).status).toBe(200);
    const none = await admin.patch(path, { ridesReturn: false });
    expect(none.status).toBe(400);
    expect(none.body.error.fields).toEqual({ ridesOutbound: passengerMessages.rides });
    expect((await admin.patch(path, { ridesOutbound: true, ridesReturn: false })).status).toBe(200);
    expect(world.tomas).toMatchObject({ ridesOutbound: true, ridesReturn: false });

    const closed = world.memory.addDestination(world.company.id, 'Club', false);
    const wrong = await admin.patch(path, { destinationId: closed.id.toString() });
    expect(wrong.body.error.fields).toEqual({ destinationId: passengerMessages.destination });
    // El que ya tenía lo puede conservar aunque se haya desactivado, y sin cambios no deja fila.
    world.school.active = false;
    world.newLog();
    expect((await admin.patch(path, { destinationId: world.school.id.toString() })).status).toBe(200);
    expect(world.newLog()).toEqual([]);
  });

  it('[RN-20] [F-16] [E-13] the family or the company saves the document, without dots or dashes', async () => {
    const world = await familyWorld();
    const path = `/passengers/${world.tomas.id}/document`;
    const response = await world.as(world.mother).put(path, { documentNumber: ' 5.123.456-7 ' });
    expect(response.status).toBe(200);
    // Con el documento solo no alcanza: sigue esperando a la familia hasta que confirma (E-12).
    expect(response.body).toEqual(tomasDto(world, { documentNumber: '51234567' }));
    expect(world.newLog()).toEqual([
      expect.objectContaining({
        userId: world.mother.userId,
        entity: 'passenger',
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: tomasLog(world),
        after: tomasLog(world, { documentNumber: '51234567' }),
      }),
    ]);
    // El mismo otra vez no es un cambio.
    expect((await world.as(world.admin).put(path, { documentNumber: '51234567' })).status).toBe(200);
    expect(world.newLog()).toEqual([]);
    expect((await world.as(world.admin).put(path, { documentNumber: '4111222' })).body.documentNumber).toBe('4111222');
  });

  it('[RN-20] a document another passenger of the company has is not saved, also if that one is inactive', async () => {
    const world = await familyWorld();
    const path = `/passengers/${world.tomas.id}/document`;
    world.memory.addPassenger(world.other.id, { documentNumber: '1111111' });
    world.memory.addPassenger(world.company.id, { documentNumber: '2222222', status: 'INACTIVE' });
    const taken = await world.as(world.mother).put(path, { documentNumber: '2.222.222' });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toEqual({
      code: 'DOCUMENT_TAKEN',
      message: passengerMessages.documentTaken,
      fields: { documentNumber: passengerMessages.documentTaken },
    });
    expect(world.tomas.documentNumber).toBeNull();
    expect(world.newLog()).toEqual([]);
    // En otra empresa puede estar: es único dentro de cada una.
    expect((await world.as(world.mother).put(path, { documentNumber: '1111111' })).status).toBe(200);
  });
});

describe('baja y reactivación (E-16, E-19)', () => {
  it('[E-16] [RN-14] a deactivated passenger leaves its routes, the family stops seeing it and the history stays', async () => {
    const world = await familyWorld();
    const { memory, tomas } = world;
    Object.assign(tomas, { status: 'READY', activatedAt: new Date(CREATED), documentNumber: '51234567' });
    const assignment = memory.assign(tomas.id);
    const response = await world.as(world.admin).delete(`/passengers/${tomas.id}`);
    expect(response.status).toBe(204);
    expect(tomas).toMatchObject({ status: 'INACTIVE', deactivatedAt: new Date(NOW), documentNumber: '51234567' });
    expect(assignment.deactivatedAt).toEqual(new Date(NOW));
    const ready = { documentNumber: '51234567', status: 'READY' };
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'passenger',
        entityId: tomas.id,
        passengerId: tomas.id,
        action: 'DEACTIVATE',
        before: tomasLog(world, ready),
        after: tomasLog(world, { ...ready, status: 'INACTIVE' }),
      },
    ]);
    expect((await world.as(world.mother).get('/passengers')).status).toBe(404);
    const card = await world.as(world.admin).get(`/passengers/${tomas.id}`);
    expect(card.body).toMatchObject({ status: 'INACTIVE', deactivatedAt: NOW, familyMembers: [{}, {}] });

    // Otra vez no hace nada.
    world.clock.advance(60_000);
    expect((await world.as(world.admin).delete(`/passengers/${tomas.id}`)).status).toBe(204);
    expect(tomas.deactivatedAt).toEqual(new Date(NOW));
    expect(world.newLog()).toEqual([]);
  });

  it('[E-16] an inactive passenger cannot be changed until it comes back', async () => {
    const world = await familyWorld();
    const address = world.memory.addAddress(world.family.id);
    const admin = world.as(world.admin);
    const path = `/passengers/${world.tomas.id}`;
    await admin.delete(path);
    const entries = [{ weekday: 1, direction: 'OUTBOUND', addressId: address.id.toString() }];
    for (const response of [
      await admin.patch(path, { firstName: 'Otro' }),
      await admin.put(`${path}/document`, { documentNumber: '51234567' }),
      await admin.put(`${path}/weekly-plan`, { entries }),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({
        code: 'PASSENGER_INACTIVE',
        message: 'Ese pasajero está dado de baja. Reactivalo para poder cambiarlo.',
      });
    }
    expect(world.tomas).toMatchObject({ firstName: 'Tomás', documentNumber: null });
    expect(world.memory.weeklyPlans).toEqual([]);
  });

  it('[E-19] [RN-10] the same passenger comes back ready, with its document and family, and counts again', async () => {
    const world = await familyWorld();
    const { tomas, memory } = world;
    memory.addAddress(world.family.id);
    Object.assign(tomas, { status: 'READY', activatedAt: new Date(CREATED), documentNumber: '51234567' });
    const assignment = memory.assign(tomas.id);
    const admin = world.as(world.admin);
    await admin.delete(`/passengers/${tomas.id}`);
    world.newLog();
    world.clock.advance(60_000);
    const response = await admin.post(`/passengers/${tomas.id}/activate`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(tomasDto(world, { status: 'READY', documentNumber: '51234567' }));
    expect(tomas).toMatchObject({ activatedAt: new Date('2026-12-16T12:01:00Z'), deactivatedAt: null });
    expect(world.newLog()).toEqual([
      expect.objectContaining({
        entity: 'passenger',
        passengerId: tomas.id,
        action: 'UPDATE',
        before: tomasLog(world, { status: 'INACTIVE', documentNumber: '51234567' }),
        after: tomasLog(world, { status: 'READY', documentNumber: '51234567' }),
      }),
    ]);
    // La familia lo ve otra vez sin otra invitación; a los recorridos no vuelve solo.
    expect((await world.as(world.mother).get('/passengers')).body.total).toBe(1);
    expect(assignment.deactivatedAt).not.toBeNull();

    // Uno que no está de baja no cambia.
    world.clock.advance(60_000);
    expect((await admin.post(`/passengers/${tomas.id}/activate`)).body.status).toBe('READY');
    expect(tomas.activatedAt).toEqual(new Date('2026-12-16T12:01:00Z'));
    expect(world.newLog()).toEqual([]);
  });

  it('[E-19] [E-12] comes back waiting for the family if it was never ready or has no accepted address', async () => {
    const world = await familyWorld();
    const { tomas, memory } = world;
    const admin = world.as(world.admin);
    const comeBack = async () => {
      await admin.delete(`/passengers/${tomas.id}`);
      return (await admin.post(`/passengers/${tomas.id}/activate`)).body.status;
    };
    const address = memory.addAddress(world.family.id);
    expect(await comeBack()).toBe('WAITING_FOR_FAMILY');
    Object.assign(tomas, { status: 'READY', activatedAt: new Date(CREATED), documentNumber: '51234567' });
    address.status = 'PENDING';
    memory.addAddress(world.family.id, { active: false });
    expect(await comeBack()).toBe('WAITING_FOR_FAMILY');
    // No cuenta para la membresía hasta que la familia confirme.
    expect(tomas.activatedAt).toBeNull();
    // Alcanza con uno aceptado.
    memory.addAddress(world.family.id);
    tomas.activatedAt = new Date(CREATED);
    expect(await comeBack()).toBe('READY');
  });
});

describe('responsables y autorizados (F-14, E-07)', () => {
  it('[F-14] the guardian sees the family of the child and removes an authorized person, who stops seeing it', async () => {
    const world = await familyWorld();
    const mother = world.as(world.mother);
    const path = `/passengers/${world.tomas.id}/family-members`;
    expect((await mother.get(path)).body).toEqual({
      data: [
        { userId: world.mother.userId.toString(), type: 'GUARDIAN', ...world.nameOf(world.mother.userId) },
        { userId: world.grandmother.userId.toString(), type: 'AUTHORIZED', ...world.nameOf(world.grandmother.userId) },
      ],
      total: 2,
    });
    const link = world.memory.familyRoles.find((one) => one.userId === world.grandmother.userId && one.active)!;
    expect((await mother.delete(`${path}/${world.grandmother.userId}`)).status).toBe(204);
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.mother.userId,
        entity: 'family_member',
        entityId: link.id,
        passengerId: world.tomas.id,
        action: 'DEACTIVATE',
        before: { type: 'AUTHORIZED', userId: world.grandmother.userId.toString(), active: true },
        after: { type: 'AUTHORIZED', userId: world.grandmother.userId.toString(), active: false },
      },
    ]);
    expect((await world.as(world.grandmother).get(`/passengers/${world.tomas.id}`)).status).toBe(404);
    expect((await mother.get(path)).body.total).toBe(1);
    // Ya no está: no se puede quitar dos veces.
    expect((await mother.delete(`${path}/${world.grandmother.userId}`)).status).toBe(404);
  });

  it('[F-14] only the company removes a guardian', async () => {
    const world = await familyWorld();
    const father = await world.userWith([]);
    world.memory.addFamily(father.userId, world.tomas.id, 'GUARDIAN');
    const path = `/passengers/${world.tomas.id}/family-members/${father.userId}`;
    const refused = await world.as(world.mother).delete(path);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({ code: 'FORBIDDEN', message: passengerMessages.onlyCompanyRemovesGuardian });
    expect(world.newLog()).toEqual([]);
    expect((await world.as(world.admin).delete(path)).status).toBe(204);
    const left = (await world.as(world.admin).get(`/passengers/${world.tomas.id}/family-members`)).body.data;
    expect(left.map((one: { userId: string }) => one.userId)).not.toContain(father.userId.toString());
  });
});

describe('plan semanal (R-09, RN-24)', () => {
  it('[R-09] [RN-24] [F-16] the guardian saves the address of each day and replaces the whole plan', async () => {
    const world = await familyWorld();
    const { memory } = world;
    const home = memory.addAddress(world.family.id);
    const granny = memory.addAddress(world.family.id, { shortName: 'Abuela' });
    const club = memory.addDestination(world.company.id, 'Club');
    const mother = world.as(world.mother);
    const path = `/passengers/${world.tomas.id}/weekly-plan`;
    expect((await mother.get(path)).body).toEqual({ entries: [] });

    const first = { weekday: 5, direction: 'RETURN', addressId: granny.id.toString() };
    const second = { weekday: 1, direction: 'OUTBOUND', addressId: home.id.toString() };
    const response = await mother.put(path, { entries: [first, { ...second, destinationId: club.id.toString() }] });
    expect(response.status).toBe(200);
    const plan = {
      entries: [
        {
          weekday: 1,
          direction: 'OUTBOUND',
          address: { id: home.id.toString(), shortName: 'Casa' },
          destination: { id: club.id.toString(), name: 'Club' },
        },
        // Sin destino vale el del pasajero.
        {
          weekday: 5,
          direction: 'RETURN',
          address: { id: granny.id.toString(), shortName: 'Abuela' },
          destination: { id: world.school.id.toString(), name: 'Colegio Sur' },
        },
      ],
    };
    expect(response.body).toEqual(plan);
    expect((await world.as(world.admin).get(path)).body).toEqual(plan);
    world.newLog();

    const replaced = await world.as(world.admin).put(path, { entries: [second] });
    expect(replaced.body.entries).toHaveLength(1);
    const ids = (entry: object, destinationId: bigint) => ({ ...entry, destinationId: destinationId.toString() });
    expect(world.newLog()).toEqual([
      {
        companyId: world.company.id,
        userId: world.admin.userId,
        entity: 'weekly_plan',
        entityId: world.tomas.id,
        passengerId: world.tomas.id,
        action: 'UPDATE',
        before: { entries: [ids(second, club.id), ids(first, world.school.id)] },
        after: { entries: [ids(second, world.school.id)] },
      },
    ]);
  });

  it('[R-09] [RN-23] uses only accepted addresses of the family and active destinations of the company', async () => {
    const world = await familyWorld();
    const { memory } = world;
    const home = memory.addAddress(world.family.id);
    const pending = memory.addAddress(world.family.id, { status: 'PENDING' });
    const neighbour = memory.addAddress(memory.addFamilyGroup(world.company.id).id);
    const closed = memory.addDestination(world.company.id, 'Club', false);
    const path = `/passengers/${world.tomas.id}/weekly-plan`;
    const day = (weekday: number, addressId: bigint, destinationId?: bigint) => ({
      weekday,
      direction: 'OUTBOUND',
      addressId: addressId.toString(),
      ...(destinationId && { destinationId: destinationId.toString() }),
    });
    const entries = [day(1, home.id), day(2, pending.id), day(3, neighbour.id, closed.id), day(4, home.id, 999_999n)];
    const response = await world.as(world.mother).put(path, { entries });
    expect(response.status).toBe(400);
    expect(response.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: {
        'entries.1.addressId': weeklyPlanMessages.address,
        'entries.2.addressId': weeklyPlanMessages.address,
        'entries.2.destinationId': weeklyPlanMessages.destination,
        'entries.3.destinationId': weeklyPlanMessages.destination,
      },
    });
    expect(memory.weeklyPlans).toEqual([]);
    expect(world.newLog()).toEqual([]);

    // El destino del pasajero sirve aunque la empresa lo haya desactivado.
    world.school.active = false;
    expect((await world.as(world.mother).put(path, { entries: [day(1, home.id)] })).status).toBe(200);
  });
});
