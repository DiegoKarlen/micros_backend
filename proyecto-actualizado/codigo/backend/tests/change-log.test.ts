import { describe, expect, it } from 'vitest';
import { changeLogListSchema } from '@micros/shared';
import { companyWorld } from './helpers/companies';

/** Filas del registro escritas a mano, en una hora dada (UTC). */
async function world() {
  const context = companyWorld();
  const admin = await context.userWith(['ADMIN']);
  const driver = await context.userWith(['DRIVER']);
  // Lo que dejó el alta de los usuarios no interesa acá.
  context.memory.changeLog.length = 0;
  let n = 1000n;
  const add = (createdAt: string, entry: Partial<(typeof context.memory.changeLog)[number]> = {}) =>
    context.memory.changeLog.push({
      id: n++,
      companyId: context.company.id,
      userId: admin.userId,
      entity: 'company_member',
      entityId: 7n,
      action: 'UPDATE',
      before: { status: 'ACTIVE' },
      after: { status: 'INACTIVE' },
      createdAt: new Date(createdAt),
      ...entry,
    });
  const list = (query = '') => context.api().get(`/api/v1/change-log${query}`).set(context.bearer(admin.token));
  return { ...context, admin, driver, add, list };
}

describe('registro de cambios (E-09, RN-71)', () => {
  it('[E-09] lists the changes of the company, newest first, with who, when, before and after', async () => {
    const { add, list, admin, company } = await world();
    add('2026-12-10T12:00:00Z', {
      entity: 'company',
      entityId: company.id,
      action: 'UPDATE',
      before: { name: 'Sur' },
      after: { name: 'Norte' },
    });
    add('2026-12-12T12:00:00Z', {
      entity: 'company_member',
      // Un miembro que no está en la empresa: sin nombre.
      entityId: 999n,
      action: 'DEACTIVATE',
      before: { role: 'DRIVER', status: 'ACTIVE' },
      after: { role: 'DRIVER', status: 'INACTIVE', unassignedRouteIds: [5n] },
    });

    const response = await list();
    expect(response.status).toBe(200);
    expect(changeLogListSchema.parse(response.body)).toEqual({
      total: 2,
      data: [
        {
          id: '1001',
          createdAt: '2026-12-12T12:00:00.000Z',
          author: 'Ana Pérez',
          user: { id: admin.userId.toString(), firstName: 'Ana', lastName: 'Pérez', isSystemAdmin: false },
          entity: 'company_member',
          entityId: '999',
          passengerId: null,
          passengerName: null,
          familyName: null,
          memberName: null,
          action: 'DEACTIVATE',
          before: { role: 'DRIVER', status: 'ACTIVE' },
          // Los ids guardados en el JSON salen como texto.
          after: { role: 'DRIVER', status: 'INACTIVE', unassignedRouteIds: ['5'] },
        },
        expect.objectContaining({ id: '1000', entity: 'company', before: { name: 'Sur' }, after: { name: 'Norte' } }),
      ],
    });
  });

  it('[E-09] a change made by the system alone shows «Sistema» as its author (17/12)', async () => {
    const { add, list, services, memory, company, clock } = await world();
    company.status = 'TRIAL';
    company.trialEndsOn = '2026-12-16';
    await services.membership.endTrials();
    add('2026-12-01T12:00:00Z');
    const response = await list();
    expect(response.body.data).toEqual([
      {
        id: expect.any(String),
        createdAt: clock().toISOString(),
        author: 'Sistema',
        user: null,
        entity: 'company',
        entityId: company.id.toString(),
        passengerId: null,
        passengerName: null,
        familyName: null,
        memberName: null,
        action: 'UPDATE',
        before: { status: 'TRIAL' },
        after: { status: 'ACTIVE' },
      },
      expect.objectContaining({
        author: expect.stringMatching(/^Ana /),
        user: expect.objectContaining({ firstName: 'Ana' }),
      }),
    ]);
    expect(memory.changeLog.at(0)).toMatchObject({ userId: null, companyId: company.id });
  });

  it('[RN-08] never shows the changes of another company, nor the ones without company', async () => {
    const { add, list, other } = await world();
    add('2026-12-10T12:00:00Z');
    add('2026-12-11T12:00:00Z', { companyId: other.id });
    add('2026-12-12T12:00:00Z', { companyId: null });
    const response = await list();
    expect(response.body.total).toBe(1);
    expect(response.body.data.map((row: { id: string }) => row.id)).toEqual(['1000']);
  });

  it('[E-09] filters by kind of data and by one of them', async () => {
    const { add, list } = await world();
    add('2026-12-10T12:00:00Z', { entity: 'company_member', entityId: 7n });
    add('2026-12-11T12:00:00Z', { entity: 'company_member', entityId: 8n });
    add('2026-12-12T12:00:00Z', { entity: 'invitation', entityId: 7n });
    const ids = async (query: string) => (await list(query)).body.data.map((row: { id: string }) => row.id);
    expect(await ids('?entity=company_member')).toEqual(['1001', '1000']);
    expect(await ids('?entity=company_member&entityId=7')).toEqual(['1000']);
    expect(await ids('?entity=invitation')).toEqual(['1002']);
  });

  it('[E-09] filters by passenger: everything that touched that child, of any kind', async () => {
    const { add, list, memory, company } = await world();
    const tomas = memory.addPassenger(company.id);
    const sofia = memory.addPassenger(company.id, { firstName: 'Sofía' });
    add('2026-12-10T12:00:00Z', { entity: 'passenger', entityId: tomas.id, passengerId: tomas.id });
    add('2026-12-11T12:00:00Z', { entity: 'family_member', entityId: 9n, passengerId: tomas.id });
    add('2026-12-12T12:00:00Z', { entity: 'invitation', entityId: 3n, passengerId: sofia.id });
    add('2026-12-13T12:00:00Z', { entity: 'passenger', entityId: sofia.id, passengerId: sofia.id });
    const ids = async (query: string) => (await list(query)).body.data.map((row: { id: string }) => row.id);
    expect(await ids(`?passengerId=${tomas.id}`)).toEqual(['1001', '1000']);
    expect(await ids(`?passengerId=${sofia.id}&entity=passenger`)).toEqual(['1003']);
    expect((await list(`?passengerId=${tomas.id}`)).body.data[0].passengerId).toBe(tomas.id.toString());
    expect(await ids('?passengerId=999999')).toEqual([]);
  });

  it('[E-09] [RN-71] each row says the name of its passenger, also after the passenger is deactivated', async () => {
    const { add, list, memory, company } = await world();
    const tomas = memory.addPassenger(company.id);
    const valentina = memory.addPassenger(company.id, {
      firstName: 'Valentina',
      lastName: 'Silva',
      status: 'INACTIVE',
    });
    add('2026-12-10T12:00:00Z', { entity: 'company', entityId: company.id, passengerId: null });
    add('2026-12-11T12:00:00Z', { entity: 'passenger', entityId: tomas.id, passengerId: tomas.id });
    add('2026-12-12T12:00:00Z', {
      entity: 'passenger',
      entityId: valentina.id,
      passengerId: valentina.id,
      action: 'DEACTIVATE',
      before: { status: 'READY' },
      after: { status: 'INACTIVE' },
    });
    const response = await list();
    expect(
      changeLogListSchema
        .parse(response.body)
        .data.map(({ passengerId, passengerName }) => [passengerId, passengerName]),
    ).toEqual([
      [valentina.id.toString(), 'Valentina Silva'],
      [tomas.id.toString(), 'Tomás Pérez'],
      [null, null],
    ]);
  });

  it('[E-09] the due day and the payments of a family say the name of the family', async () => {
    const { add, list, memory, company, other } = await world();
    const silva = memory.addFamilyGroup(company.id, 'Familia Silva');
    const rocha = memory.addFamilyGroup(company.id, 'Familia Rocha');
    const foreign = memory.addFamilyGroup(other.id, 'Familia Ajena');
    add('2026-12-10T12:00:00Z', {
      entity: 'family',
      entityId: silva.id,
      before: { feeDueDay: null },
      after: { feeDueDay: 5 },
    });
    add('2026-12-11T12:00:00Z', {
      entity: 'fee_payment',
      entityId: 50n,
      action: 'CREATE',
      before: null,
      after: { familyId: rocha.id.toString(), month: '2026-12', paidOn: '2026-12-11', note: null },
    });
    // Deshacer un pago lo guarda en before.
    add('2026-12-12T12:00:00Z', {
      entity: 'fee_payment',
      entityId: 50n,
      action: 'DEACTIVATE',
      before: { familyId: silva.id.toString(), month: '2026-12', paidOn: '2026-12-11', note: null },
      after: null,
    });
    // Un id de otra empresa (RN-08) o un pago sin familia guardada no tienen nombre.
    add('2026-12-13T12:00:00Z', { entity: 'family', entityId: foreign.id });
    add('2026-12-14T12:00:00Z', { entity: 'fee_payment', entityId: 51n, before: null, after: { month: '2026-12' } });
    add('2026-12-15T12:00:00Z', { entity: 'fee_payment', entityId: 52n, before: null, after: null });
    // Otra tabla con el mismo id que una familia no la nombra.
    add('2026-12-16T12:00:00Z', { entity: 'vehicle', entityId: silva.id });

    const response = await list();
    expect(
      changeLogListSchema
        .parse(response.body)
        .data.map(({ entity, familyName, memberName }) => [entity, familyName, memberName]),
    ).toEqual([
      ['vehicle', null, null],
      ['fee_payment', null, null],
      ['fee_payment', null, null],
      ['family', null, null],
      ['fee_payment', 'Familia Silva', null],
      ['fee_payment', 'Familia Rocha', null],
      ['family', 'Familia Silva', null],
    ]);
  });

  it('[E-09] [RN-71] a change of a team member says who, also after the member is deactivated', async () => {
    const { add, list, api, bearer, driver, admin, other, memberId, userWith, memory } = await world();
    // Todos los usuarios de prueba se llaman Ana Pérez: el conductor, otro nombre.
    Object.assign(
      memory.users.find((user) => user.id === driver.userId)!,
      { firstName: 'Juan', lastName: 'Gómez' },
    );
    const driverMember = memberId(driver.userId, 'DRIVER');
    const adminMember = memberId(admin.userId, 'ADMIN');
    const outsider = await userWith(['DRIVER'], other.id);
    add('2026-12-10T12:00:00Z', { entity: 'company_member', entityId: adminMember, action: 'CREATE' });
    add('2026-12-11T12:00:00Z', { entity: 'company_member', entityId: memberId(outsider.userId, 'DRIVER', other.id) });
    add('2026-12-12T12:00:00Z', { entity: 'vehicle', entityId: driverMember });
    const deactivated = await api()
      .patch(`/api/v1/members/${driverMember}`)
      .set(bearer(admin.token))
      .send({ status: 'INACTIVE' });
    expect(deactivated.status).toBe(200);

    const response = await list();
    expect(response.status).toBe(200);
    expect(
      changeLogListSchema
        .parse(response.body)
        .data.map(({ entity, action, memberName }) => [entity, action, memberName]),
    ).toEqual([
      ['company_member', 'DEACTIVATE', 'Juan Gómez'],
      ['vehicle', 'UPDATE', null],
      ['company_member', 'UPDATE', null],
      ['company_member', 'CREATE', 'Ana Pérez'],
    ]);
  });

  it('[E-09] [RNF-19] filters by dates of the company time zone, both days included', async () => {
    const { add, list } = await world();
    // Montevideo es UTC-3: el 15/12 local va de 03:00 UTC del 15 a 03:00 UTC del 16.
    add('2026-12-15T02:59:59.999Z'); // 14/12 local
    add('2026-12-15T03:00:00.000Z'); // 15/12 00:00 local
    add('2026-12-16T02:59:59.999Z'); // 15/12 23:59 local
    add('2026-12-16T03:00:00.000Z'); // 16/12 local
    const ids = async (query: string) => (await list(query)).body.data.map((row: { id: string }) => row.id);
    expect(await ids('?from=2026-12-15&to=2026-12-15')).toEqual(['1002', '1001']);
    expect(await ids('?from=2026-12-15')).toEqual(['1003', '1002', '1001']);
    expect(await ids('?to=2026-12-14')).toEqual(['1000']);
  });

  it('[E-09] is paginated', async () => {
    const { add, list } = await world();
    for (let day = 1; day <= 5; day++) add(`2026-12-0${day}T12:00:00Z`);
    const page = await list('?page=2&pageSize=2');
    expect(page.body.total).toBe(5);
    expect(page.body.data.map((row: { id: string }) => row.id)).toEqual(['1002', '1001']);
    expect((await list('?page=4&pageSize=2')).body).toEqual({ total: 5, data: [] });
  });

  it('[D-45] shows that the system administrator did it', async () => {
    const context = await world();
    const systemAdmin = await context.systemAdmin();
    const response = await context.list('?entity=company');
    expect(response.body.data).toEqual([
      expect.objectContaining({
        action: 'ENTER',
        user: expect.objectContaining({ id: systemAdmin.userId.toString(), isSystemAdmin: true }),
        after: { asSystemAdmin: true },
      }),
    ]);
  });

  it('[UX-09] says what to fix in the filters', async () => {
    const { list } = await world();
    const errorOf = async (query: string) => (await list(query)).body.error;
    expect(await errorOf('?entityId=7')).toEqual({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
      fields: { entity: 'Para ver un dato puntual, elegí también su tipo.' },
    });
    expect((await errorOf('?from=2026-12-16&to=2026-12-15')).fields).toEqual({
      to: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    });
    expect((await errorOf('?from=2026-02-30')).fields).toEqual({
      from: 'Revisá la fecha desde: tiene que ser AAAA-MM-DD.',
    });
    expect((await errorOf('?to=16/12/2026')).fields).toEqual({
      to: 'Revisá la fecha hasta: tiene que ser AAAA-MM-DD.',
    });
    expect((await errorOf('?entity=Passenger')).fields).toEqual({ entity: 'Elegí qué tipo de dato querés ver.' });
    expect((await errorOf('?entity=invitation&entityId=abc')).fields).toEqual({ entityId: 'El id no es válido.' });
    expect((await errorOf('?passengerId=-1')).fields).toEqual({ passengerId: 'El pasajero no es válido.' });
    expect((await list('?from=2026-12-16&to=2026-12-16')).status).toBe(200);
  });

  it('[E-09] [A-11] only the administrator of the company sees it', async () => {
    const { api, bearer, driver } = await world();
    const response = await api().get('/api/v1/change-log').set(bearer(driver.token));
    expect(response.status).toBe(403);
  });
});
