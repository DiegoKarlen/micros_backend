import { describe, expect, it } from 'vitest';
import { tripWorld } from './helpers/trips';

type Role = 'GUARDIAN' | 'AUTHORIZED';

/**
 * El recorrido del conductor con Ana y Leo (a la escuela) y Sol, que va al club y no está en él.
 * Familias: la mamá y la abuela (autorizada) de Ana, el papá de Leo y la mamá de Sol.
 */
async function messageWorld() {
  const world = await tripWorld();
  const route = await world.activeRoute([
    ['Ana', 'A'],
    ['Leo', 'B'],
  ]);
  const [ana, leo] = route.children;
  const sol = world.child('Sol', 'C', { destinationId: world.club.id });
  const relative = async (passengerId: bigint, role: Role) => {
    const user = await world.userWith([role]);
    for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
    world.memory.addFamily(user.userId, passengerId, role);
    return user;
  };
  const people = {
    anaMom: await relative(ana!.id, 'GUARDIAN'),
    anaGrandma: await relative(ana!.id, 'AUTHORIZED'),
    leoDad: await relative(leo!.id, 'GUARDIAN'),
    solMom: await relative(sol.id, 'GUARDIAN'),
  };
  type Who = keyof typeof people | 'admin' | 'driver';
  const user = (who: Who) => (who === 'admin' ? world.admin : who === 'driver' ? world.driver : people[who]);
  const as = (who: Who) => world.as(user(who));
  const send = (who: Who, body: object) => as(who).post('/messages', body);
  const nameOf = (who: Who) => {
    const found = world.memory.users.find((one) => one.id === user(who).userId)!;
    return `${found.firstName} ${found.lastName}`;
  };
  /** Quiénes recibieron el aviso de ese mensaje. */
  const noticed = (messageId: string) =>
    world.memory.notifications
      .filter((one) => one.messageId === BigInt(messageId))
      .map((one) =>
        (Object.keys(people) as Who[]).concat('admin', 'driver').find((who) => user(who).userId === one.userId),
      );
  return { ...world, route, ana: ana!, leo: leo!, sol, people, user, as, send, nameOf, noticed };
}

describe('mensajes (N-10 a N-20)', () => {
  it('[N-10] the company writes to the families of a route: it arrives as a notice and stays in Messages', async () => {
    const world = await messageWorld();
    const response = await world.send('admin', {
      scope: 'ROUTE',
      routeId: world.route.id,
      text: '  Mañana no hay viaje ',
    });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: '1',
      scope: 'ROUTE',
      routeId: world.route.id,
      destinationId: null,
      passengerId: null,
      replyToId: null,
      text: 'Mañana no hay viaje',
      author: expect.objectContaining({ id: world.admin.userId.toString() }),
      sent: true,
      readAt: null,
      recipientCount: 3,
      readCount: 0,
      createdAt: '2026-12-16T12:00:00.000Z',
    });
    expect(world.noticed('1')).toEqual(['anaMom', 'anaGrandma', 'leoDad']);
    expect(world.memory.notifications.at(-1)).toMatchObject({
      type: 'MESSAGE',
      title: `Mensaje de ${world.nameOf('admin')}`,
      body: 'Mañana no hay viaje',
      passengerId: null,
      data: { messageId: '1' },
    });
    const inbox = await world.as('leoDad').get('/messages');
    expect(inbox.body).toEqual({
      data: [{ ...response.body, sent: false, recipientCount: null, readCount: null }],
      nextBefore: null,
    });
    expect((await world.as('solMom').get('/messages')).body.data).toEqual([]);
  });

  it('[N-10] [RN-55] to all the families; the driver only to his own routes', async () => {
    const world = await messageWorld();
    // Quien lo manda no lo recibe, aunque también sea de la familia.
    world.memory.addFamily(world.admin.userId, world.leo.id, 'AUTHORIZED');
    const all = await world.send('admin', { scope: 'ALL', text: 'Feliz año' });
    expect(world.noticed(all.body.id)).toEqual(['anaMom', 'anaGrandma', 'leoDad', 'solMom']);

    const own = await world.send('driver', { scope: 'ROUTE', routeId: world.route.id, text: 'Hay mucho tránsito' });
    expect(own.status).toBe(201);
    expect(world.noticed(own.body.id)).toEqual(['admin', 'anaMom', 'anaGrandma', 'leoDad']);
    expect(world.memory.notifications.at(-1)!.title).toBe(`Mensaje de ${world.nameOf('driver')}`);

    for (const body of [
      { scope: 'ALL' },
      { scope: 'DESTINATION', destinationId: world.school.id.toString() },
      { scope: 'FAMILY', passengerId: world.ana.id.toString() },
    ]) {
      const refused = await world.send('driver', { ...body, text: 'Hola' });
      expect(refused.status).toBe(403);
      expect(refused.body.error).toEqual({
        code: 'FORBIDDEN',
        message: 'Podés mandar mensajes solo a las familias de tus recorridos.',
      });
    }
    // Un recorrido de otro conductor no existe para él.
    const other = await world.userWith(['DRIVER']);
    const theirs = await world.activeRoute([['Bruno', 'C']], {}, other.userId);
    expect((await world.send('driver', { scope: 'ROUTE', routeId: theirs.id, text: 'Hola' })).status).toBe(404);
    expect((await world.send('driver', { scope: 'ROUTE', routeId: '999', text: 'Hola' })).status).toBe(404);
    expect(world.memory.messages).toHaveLength(2);
  });

  it('[V-19] [V-13] a quick phrase from the trip, sent twice without signal, is one message and one notice', async () => {
    const world = await messageWorld();
    const phrase = world.memory.quickMessages.find((one) => one.companyId === null)!.text;
    const body = {
      scope: 'ROUTE',
      routeId: world.route.id,
      text: phrase,
      clientId: '6f1d3c1e-8a52-4f0c-9b9a-1a2b3c4d5e6f',
    };
    const first = await world.send('driver', body);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ scope: 'ROUTE', text: phrase, recipientCount: 3 });
    // El celular lo repite: el mismo mensaje, 200, sin mandarlo otra vez.
    world.clock.advance(60_000);
    const again = await world.send('driver', body);
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(world.memory.messages).toHaveLength(1);
    expect(world.noticed(first.body.id)).toEqual(['anaMom', 'anaGrandma', 'leoDad']);
    // Aunque ya no le llegue a nadie, el repetido devuelve el que se mandó.
    for (const one of world.memory.assignments) one.endDate = '2026-12-15';
    expect((await world.send('driver', body)).status).toBe(200);
    for (const one of world.memory.assignments) one.endDate = null;
    // El mismo clientId de otra persona no es su mensaje.
    const taken = await world.send('admin', body);
    expect(taken.status).toBe(409);
    expect(taken.body.error).toEqual({
      code: 'CLIENT_ID_TAKEN',
      message: 'Ese identificador ya lo usa otro mensaje. Mandalo de nuevo.',
    });
    expect(world.memory.messages).toHaveLength(1);
    // Dos envíos iguales a la vez: se guarda uno, y los dos devuelven ese.
    const race = { ...body, clientId: '0b9e6a1c-2f3d-4e5f-8a7b-9c0d1e2f3a4b' };
    const both = await Promise.all([world.send('driver', race), world.send('driver', race)]);
    expect(both.map((one) => one.status).sort()).toEqual([200, 201]);
    expect(both[0]!.body).toEqual(both[1]!.body);
    expect(world.memory.messages).toHaveLength(2);
    // Sin clientId (la web), cada envío es uno nuevo; uno inválido, 400.
    const web = { scope: body.scope, routeId: body.routeId, text: body.text };
    expect((await world.send('admin', web)).status).toBe(201);
    expect((await world.send('admin', web)).status).toBe(201);
    const bad = await world.send('driver', { ...body, clientId: 'abc' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toEqual({ clientId: 'El identificador del mensaje en el celular no es válido.' });
  });

  it('[N-10] only the children riding the route today, with their families still active', async () => {
    const world = await messageWorld();
    const assignment = (id: bigint) => world.memory.assignments.find((one) => one.passengerId === id)!;
    // Leo dejó el recorrido ayer; Ana empieza mañana.
    assignment(world.leo.id).endDate = '2026-12-15';
    assignment(world.ana.id).startDate = '2026-12-17';
    expect((await world.send('admin', { scope: 'ROUTE', routeId: world.route.id, text: 'Hola' })).status).toBe(409);
    assignment(world.ana.id).startDate = '2026-12-16';
    assignment(world.leo.id).endDate = '2026-12-16';
    // La abuela ya no es autorizada, y el papá de Leo borró su cuenta.
    world.memory.familyRoles.find((one) => one.userId === world.people.anaGrandma.userId && one.active)!.active = false;
    world.memory.users.find((one) => one.id === world.people.leoDad.userId)!.status = 'DELETED';
    const sent = await world.send('admin', { scope: 'ROUTE', routeId: world.route.id, text: 'Hola' });
    expect(world.noticed(sent.body.id)).toEqual(['anaMom']);
    // Un chico dado de baja, o con la asignación cerrada, ya no.
    world.memory.passengers.find((one) => one.id === world.ana.id)!.deactivatedAt = new Date('2026-12-16T10:00:00Z');
    const response = await world.send('admin', { scope: 'ROUTE', routeId: world.route.id, text: 'Hola' });
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'NO_RECIPIENTS',
      message: 'Este mensaje no le llega a nadie todavía.',
    });
    world.memory.passengers.find((one) => one.id === world.ana.id)!.deactivatedAt = null;
    assignment(world.ana.id).deactivatedAt = new Date('2026-12-16T10:00:00Z');
    expect((await world.send('admin', { scope: 'ROUTE', routeId: world.route.id, text: 'Hola' })).status).toBe(409);
  });

  it('[N-11] to a family: only its guardians, not the authorized ones', async () => {
    const world = await messageWorld();
    const sent = await world.send('admin', {
      scope: 'FAMILY',
      passengerId: world.ana.id.toString(),
      text: 'Falta el documento',
    });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ scope: 'FAMILY', passengerId: world.ana.id.toString(), recipientCount: 1 });
    expect(world.noticed(sent.body.id)).toEqual(['anaMom']);
    expect(world.memory.notifications.at(-1)!.passengerId).toBe(world.ana.id);
    expect((await world.send('admin', { scope: 'FAMILY', passengerId: '999', text: 'Hola' })).status).toBe(404);
    // Un chico sin responsables: no le llega a nadie.
    const alone = world.child('Teo', 'C');
    expect(
      (await world.send('admin', { scope: 'FAMILY', passengerId: alone.id.toString(), text: 'Hola' })).status,
    ).toBe(409);
  });

  it('[N-17] to the families of a destination, by the child file or by any day of the weekly plan', async () => {
    const world = await messageWorld();
    const club = world.club.id.toString();
    const first = await world.send('admin', { scope: 'DESTINATION', destinationId: club, text: 'Hoy no hay club' });
    expect(first.body).toMatchObject({ scope: 'DESTINATION', destinationId: club });
    expect(world.noticed(first.body.id)).toEqual(['solMom']);
    world.memory.weeklyPlans.push({
      passengerId: world.leo.id,
      entries: [{ weekday: 3, direction: 'RETURN', addressId: 1n, destinationId: world.club.id }],
    });
    const second = await world.send('admin', { scope: 'DESTINATION', destinationId: club, text: 'Hoy no hay club' });
    expect(world.noticed(second.body.id)).toEqual(['leoDad', 'solMom']);
    expect((await world.send('admin', { scope: 'DESTINATION', destinationId: '999', text: 'Hola' })).status).toBe(404);
  });

  it('[F-18] a guardian writes to the company about a child of theirs', async () => {
    const world = await messageWorld();
    const sent = await world.send('anaMom', {
      scope: 'COMPANY',
      passengerId: world.ana.id.toString(),
      text: 'Hoy la busco yo',
    });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ scope: 'COMPANY', passengerId: world.ana.id.toString(), recipientCount: 1 });
    expect(world.noticed(sent.body.id)).toEqual(['admin']);
    expect(world.memory.notifications.at(-1)).toMatchObject({
      title: `Mensaje de ${world.nameOf('anaMom')}`,
      passengerId: world.ana.id,
    });
    // De un chico ajeno no.
    expect(
      (await world.send('anaMom', { scope: 'COMPANY', passengerId: world.leo.id.toString(), text: 'Hola' })).status,
    ).toBe(404);
    // A las familias no.
    const refused = await world.send('anaMom', { scope: 'ROUTE', routeId: world.route.id, text: 'Hola' });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({
      code: 'FORBIDDEN',
      message: 'Podés escribirle solo a la empresa, sobre uno de tus hijos.',
    });
    // La empresa no se escribe a sí misma.
    const own = await world.send('admin', { scope: 'COMPANY', passengerId: world.ana.id.toString(), text: 'Hola' });
    expect(own.status).toBe(403);
    expect(own.body.error.message).toBe('A la empresa le escriben las familias. Elegí a qué familias mandarlo.');
    // Sin administradores activos no le llega a nadie.
    world.memory.members.find((one) => one.userId === world.admin.userId && one.role === 'ADMIN')!.status = 'INACTIVE';
    const second = await world.userWith(['ADMIN']);
    world.memory.users.find((one) => one.id === second.userId)!.status = 'DELETED';
    expect(
      (await world.send('anaMom', { scope: 'COMPANY', passengerId: world.ana.id.toString(), text: 'Hola' })).status,
    ).toBe(409);
  });

  it('[N-13] [RN-54] a reply reaches only the author; the other families never see it', async () => {
    const world = await messageWorld();
    const { body: message } = await world.send('admin', {
      scope: 'ROUTE',
      routeId: world.route.id,
      text: 'Mañana no hay viaje',
    });
    const reply = await world.as('anaMom').post(`/messages/${message.id}/reply`, { text: 'Gracias' });
    expect(reply.status).toBe(201);
    expect(reply.body).toMatchObject({
      replyToId: message.id,
      scope: 'ROUTE',
      routeId: world.route.id,
      text: 'Gracias',
      sent: true,
      recipientCount: 1,
    });
    expect(world.noticed(reply.body.id)).toEqual(['admin']);
    expect(world.memory.notifications.at(-1)!.title).toBe(`Respuesta de ${world.nameOf('anaMom')}`);
    await world.as('leoDad').post(`/messages/${message.id}/reply`, { text: 'Ok' });

    const forAuthor = (await world.as('admin').get(`/messages/${message.id}`)).body;
    expect(forAuthor.replies.map((one: { text: string }) => one.text)).toEqual(['Gracias', 'Ok']);
    expect(forAuthor.replies[0]).toMatchObject({ sent: false, recipientCount: null });
    const forLeo = (await world.as('leoDad').get(`/messages/${message.id}`)).body;
    expect(forLeo.replies.map((one: { text: string }) => one.text)).toEqual(['Ok']);
    expect(forLeo.recipients).toBeNull();
    expect((await world.as('anaGrandma').get(`/messages/${message.id}`)).body.replies).toEqual([]);

    // La empresa contesta la respuesta: le llega solo a la mamá.
    const back = await world.as('admin').post(`/messages/${reply.body.id}/reply`, { text: 'De nada' });
    expect(world.noticed(back.body.id)).toEqual(['anaMom']);
    // Quien lo escribió, o a quien no le llegó, no lo contesta.
    expect((await world.as('admin').post(`/messages/${message.id}/reply`, { text: 'Hola' })).status).toBe(404);
    expect((await world.as('solMom').post(`/messages/${message.id}/reply`, { text: 'Hola' })).status).toBe(404);
    expect((await world.as('solMom').get(`/messages/${message.id}`)).status).toBe(404);
    expect((await world.as('solMom').get(`/messages/${reply.body.id}`)).status).toBe(404);
  });

  it('[N-19] read by X of Y, and who', async () => {
    const world = await messageWorld();
    const { body: message } = await world.send('admin', {
      scope: 'ROUTE',
      routeId: world.route.id,
      text: 'Mañana no hay viaje',
    });
    expect((await world.as('anaGrandma').post(`/messages/${message.id}/read`)).status).toBe(204);
    world.clock.advance(60_000);
    // Leerlo de nuevo no cambia cuándo.
    await world.as('anaGrandma').post(`/messages/${message.id}/read`);
    const detail = (await world.as('admin').get(`/messages/${message.id}`)).body;
    expect(detail).toMatchObject({ recipientCount: 3, readCount: 1 });
    expect(detail.recipients).toEqual(
      (['anaMom', 'anaGrandma', 'leoDad'] as const).map((who) => {
        const found = world.memory.users.find((one) => one.id === world.user(who).userId)!;
        return {
          userId: found.id.toString(),
          firstName: found.firstName,
          lastName: found.lastName,
          readAt: who === 'anaGrandma' ? '2026-12-16T12:00:00.000Z' : null,
        };
      }),
    );
    expect((await world.as('anaGrandma').get('/messages')).body.data[0].readAt).toBe('2026-12-16T12:00:00.000Z');
    // Solo quien lo recibió lo marca.
    expect((await world.as('admin').post(`/messages/${message.id}/read`)).status).toBe(404);
    expect((await world.as('solMom').post(`/messages/${message.id}/read`)).status).toBe(404);
  });

  it('[N-10] the list goes from the newest, in pages, and only inside the active company', async () => {
    const world = await messageWorld();
    for (const text of ['Uno', 'Dos', 'Tres']) await world.send('admin', { scope: 'ALL', text });
    const first = (await world.as('solMom').get('/messages?limit=2')).body;
    expect(first.data.map((one: { text: string }) => one.text)).toEqual(['Tres', 'Dos']);
    expect(first.nextBefore).toBe('2');
    const second = (await world.as('solMom').get(`/messages?limit=2&before=${first.nextBefore}`)).body;
    expect(second).toMatchObject({ data: [{ text: 'Uno' }], nextBefore: null });
    expect((await world.as('solMom').get('/messages?limit=1')).body).toMatchObject({
      data: [{ text: 'Tres' }],
      nextBefore: '3',
    });
    expect((await world.as('solMom').get('/messages?limit=3')).body.nextBefore).toBeNull();
    expect((await world.as('admin').get('/messages')).body.data.map((one: { sent: boolean }) => one.sent)).toEqual([
      true,
      true,
      true,
    ]);
    for (const limit of [0, 51, 'x']) {
      expect((await world.as('admin').get(`/messages?limit=${limit}`)).body.error.fields).toEqual({
        limit: 'Elegí de 1 a 50 mensajes.',
      });
    }

    // Otra empresa no los ve.
    const other = world.memory.createCompany({ name: 'Otra' });
    const outsider = await world.userWith(['ADMIN'], other.id);
    const theirs = world.api().get('/api/v1/messages').set(world.bearer(outsider.token));
    expect((await theirs).body.data).toEqual([]);
    expect((await world.api().get('/api/v1/messages/1').set(world.bearer(outsider.token))).status).toBe(404);
  });

  it('[N-20] messages are never deleted', async () => {
    const world = await messageWorld();
    const { body: message } = await world.send('admin', { scope: 'ALL', text: 'Hola' });
    expect((await world.as('admin').delete(`/messages/${message.id}`)).status).toBe(404);
    expect(world.memory.messages).toHaveLength(1);
  });

  it('[N-10] validates the text and the audience; a long text is cut in the notice', async () => {
    const world = await messageWorld();
    const fields = async (body: object) => (await world.send('admin', body)).body.error.fields;
    expect(await fields({ scope: 'ALL', text: '  ' })).toEqual({ text: 'Escribí el mensaje.' });
    expect(await fields({ scope: 'ALL' })).toEqual({ text: 'Escribí el mensaje.' });
    expect(await fields({ scope: 'ALL', text: 'a'.repeat(1001) })).toEqual({
      text: 'El mensaje puede tener hasta 1000 letras.',
    });
    expect(await fields({ scope: 'TODOS', text: 'Hola' })).toEqual({ scope: 'Elegí a quién mandarlo.' });
    expect(await fields({ text: 'Hola' })).toEqual({ scope: 'Elegí a quién mandarlo.' });
    expect(Object.keys(await fields({ scope: 'ROUTE', text: 'Hola' }))).toEqual(['routeId']);
    expect((await world.as('anaMom').post('/messages/1/reply', {})).body.error.fields).toEqual({
      text: 'Escribí el mensaje.',
    });

    const long = await world.send('admin', { scope: 'ALL', text: 'a'.repeat(1000) });
    expect(long.body.text).toHaveLength(1000);
    expect(world.memory.notifications.at(-1)!.body).toBe(`${'a'.repeat(499)}…`);
    await world.send('admin', { scope: 'ALL', text: 'b'.repeat(500) });
    expect(world.memory.notifications.at(-1)!.body).toBe('b'.repeat(500));
  });
});
