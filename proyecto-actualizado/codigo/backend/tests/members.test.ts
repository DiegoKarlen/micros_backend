import { describe, expect, it } from 'vitest';
import { memberDetailSchema, memberListSchema, memberSchema } from '@micros/shared';
import { memberMessages } from '../src/services/member.service';
import { companyWorld } from './helpers/companies';

describe('miembros de la empresa (E-02)', () => {
  it('[E-02] lists administrators and drivers, filtered by role and status, paginated', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver1 = await world.userWith(['DRIVER']);
    await world.userWith(['DRIVER']);
    // Una familia no es miembro: no aparece.
    await world.userWith(['GUARDIAN']);
    world.memory.members.find((m) => m.userId === driver1.userId)!.status = 'INACTIVE';
    const list = (query: string) => world.api().get(`/api/v1/members${query}`).set(world.bearer(admin.token));

    const all = memberListSchema.parse((await list('')).body);
    expect(all.total).toBe(3);
    expect((await list('?role=DRIVER')).body.total).toBe(2);
    expect((await list('?role=DRIVER&status=ACTIVE')).body.total).toBe(1);
    expect((await list('?role=ADMIN')).body.data).toMatchObject([{ userId: admin.userId.toString(), role: 'ADMIN' }]);
    const page2 = await list('?pageSize=2&page=2');
    expect(page2.body).toMatchObject({ total: 3 });
    expect(page2.body.data).toHaveLength(1);
    expect((await list('?role=GUARDIAN')).status).toBe(400);
  });

  it('[E-02] [RN-09] the list brings the routes of each driver; an administrator, none', async () => {
    const world = companyWorld();
    // Ana es administradora y también maneja: su fila de administradora va sin recorridos.
    const admin = await world.userWith(['ADMIN', 'DRIVER']);
    const juan = await world.userWith(['DRIVER']);
    const idle = await world.userWith(['DRIVER']);
    const ida = world.memory.addRoute(world.company.id, juan.userId, 'Ida al colegio');
    const vuelta = world.memory.addRoute(world.company.id, juan.userId, 'Vuelta a casa', {
      direction: 'RETURN',
      status: 'DRAFT',
    });
    const own = world.memory.addRoute(world.company.id, admin.userId, 'Club');
    world.memory.addRoute(world.other.id, juan.userId, 'De otra empresa');

    const response = await world.api().get('/api/v1/members').set(world.bearer(admin.token));
    expect(response.status).toBe(200);
    const routesOf = (userId: bigint, role: 'ADMIN' | 'DRIVER') =>
      memberListSchema
        .parse(response.body)
        .data.find((member) => member.userId === userId.toString() && member.role === role)!.routes;
    expect(routesOf(juan.userId, 'DRIVER')).toEqual([
      { id: ida.id.toString(), name: 'Ida al colegio', direction: 'OUTBOUND', status: 'ACTIVE' },
      { id: vuelta.id.toString(), name: 'Vuelta a casa', direction: 'RETURN', status: 'DRAFT' },
    ]);
    expect(routesOf(admin.userId, 'DRIVER')).toEqual([
      { id: own.id.toString(), name: 'Club', direction: 'OUTBOUND', status: 'ACTIVE' },
    ]);
    expect(routesOf(admin.userId, 'ADMIN')).toEqual([]);
    expect(routesOf(idle.userId, 'DRIVER')).toEqual([]);
    // Con el filtro de rol, lo mismo.
    const drivers = await world.api().get('/api/v1/members?role=DRIVER').set(world.bearer(admin.token));
    expect(
      memberListSchema.parse(drivers.body).data.map((member) => [member.userId, member.routes.map((r) => r.name)]),
    ).toEqual(
      expect.arrayContaining([
        [juan.userId.toString(), ['Ida al colegio', 'Vuelta a casa']],
        [idle.userId.toString(), []],
      ]),
    );
  });

  it('[E-02] shows a member with the routes assigned to it', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.addRoute(world.company.id, driver.userId, 'Vuelta escuela');
    world.memory.addRoute(world.company.id, driver.userId, 'Ida escuela');
    world.memory.addRoute(world.other.id, driver.userId, 'De otra empresa');

    const response = await world
      .api()
      .get(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token));

    expect(response.status).toBe(200);
    const member = memberDetailSchema.parse(response.body);
    expect(member).toMatchObject({ userId: driver.userId.toString(), email: driver.email, role: 'DRIVER' });
    expect(member.routes.map((route) => route.name)).toEqual(['Ida escuela', 'Vuelta escuela']);
  });

  it('[E-02] changes the role of a member', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    const response = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token))
      .send({ role: 'ADMIN' });

    expect(response.status).toBe(200);
    expect(memberSchema.parse(response.body)).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'company_member',
      action: 'UPDATE',
      userId: admin.userId,
      before: { role: 'DRIVER', status: 'ACTIVE' },
      after: { role: 'ADMIN', status: 'ACTIVE' },
    });
  });

  it('[E-02] a role the person already has in the company is not repeated', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const both = await world.userWith(['ADMIN', 'DRIVER']);
    const response = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(both.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token))
      .send({ role: 'ADMIN' });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'ROLE_TAKEN', message: memberMessages.roleTaken });
  });

  it('[E-02] deactivates and reactivates a member; the deactivation only touches this company', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.addCompany(driver.userId, { id: world.other.id, roles: ['DRIVER'] });
    const id = world.memberId(driver.userId, 'DRIVER');

    const removed = await world.api().delete(`/api/v1/members/${id}`).set(world.bearer(admin.token));
    expect(removed.status).toBe(204);
    const stored = world.memory.members.find((m) => m.id === id)!;
    expect(stored).toMatchObject({ status: 'INACTIVE', deactivatedAt: expect.any(Date) });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: admin.userId,
      entity: 'company_member',
      action: 'DEACTIVATE',
      entityId: id,
      before: { role: 'DRIVER', status: 'ACTIVE' },
    });
    // Sin recorridos ni vehículos, no hay nada más que anotar.
    expect(world.memory.changeLog.at(-1)!.after).toEqual({ role: 'DRIVER', status: 'INACTIVE' });
    expect(
      world.memory.members.find((m) => m.userId === driver.userId && m.companyId === world.other.id),
    ).toMatchObject({ status: 'ACTIVE' });

    const back = await world
      .api()
      .patch(`/api/v1/members/${id}`)
      .set(world.bearer(admin.token))
      .send({ status: 'ACTIVE' });
    expect(back.body).toMatchObject({ status: 'ACTIVE', deactivatedAt: null });
  });

  it('[E-02] a person who deleted the account is not reactivated', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    await world.api().delete('/api/v1/me').set(world.bearer(driver.token)).send({ password: 'clave-segura-1' });

    const response = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token))
      .send({ status: 'ACTIVE' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('ACCOUNT_DELETED');
  });

  it('[E-02] Yo manejo adds the driver role to the administrator, with the same account', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const response = await world.api().post('/api/v1/members/drive-myself').set(world.bearer(admin.token));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ userId: admin.userId.toString(), role: 'DRIVER', status: 'ACTIVE' });
    const me = await world.api().get('/api/v1/me').set(world.bearer(admin.token));
    expect(me.body.companies[0].roles.sort()).toEqual(['ADMIN', 'DRIVER']);

    // Si lo apaga y lo vuelve a prender, se reactiva el mismo vínculo.
    const id = BigInt(response.body.id);
    await world.api().delete(`/api/v1/members/${id}`).set(world.bearer(admin.token));
    const again = await world.api().post('/api/v1/members/drive-myself').set(world.bearer(admin.token));
    expect(again.body).toMatchObject({ id: id.toString(), status: 'ACTIVE' });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: admin.userId,
      entity: 'company_member',
      action: 'UPDATE',
      entityId: id,
      before: { role: 'DRIVER', status: 'INACTIVE' },
      after: { role: 'DRIVER', status: 'ACTIVE' },
    });
  });

  it('[E-02] Yo manejo the first time creates the role, and that is logged', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const response = await world.api().post('/api/v1/members/drive-myself').set(world.bearer(admin.token));
    expect(world.memory.changeLog.at(-1)).toEqual(
      expect.objectContaining({
        companyId: world.company.id,
        userId: admin.userId,
        entity: 'company_member',
        entityId: BigInt(response.body.id),
        action: 'CREATE',
        before: null,
        after: { role: 'DRIVER', status: 'ACTIVE' },
      }),
    );
  });

  it('[E-02] deactivating a member that is already inactive keeps the date of the first deactivation', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    const id = world.memberId(driver.userId, 'DRIVER');
    const stored = world.memory.members.find((m) => m.id === id)!;
    const first = new Date('2026-12-01T00:00:00Z');
    Object.assign(stored, { status: 'INACTIVE', deactivatedAt: first });

    const response = await world.api().delete(`/api/v1/members/${id}`).set(world.bearer(admin.token));
    expect(response.status).toBe(204);
    expect(stored.deactivatedAt).toEqual(first);
    expect(world.memory.changeLog.at(-1)).toMatchObject({ action: 'UPDATE' });
  });

  it('[E-02] the member of a deleted account can still be deactivated or changed while inactive', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.users.find((u) => u.id === driver.userId)!.status = 'DELETED';
    const id = world.memberId(driver.userId, 'DRIVER');
    const send = (method: 'patch' | 'delete', body?: object) =>
      world.api()[method](`/api/v1/members/${id}`).set(world.bearer(admin.token)).send(body);

    expect((await send('delete')).status).toBe(204);
    expect((await send('patch', { role: 'ADMIN' })).status).toBe(200);
  });
});

describe('ninguna empresa sin administrador (RN-07, D-44)', () => {
  it('[RN-07] the only administrator cannot be deactivated, nor lose the role', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const id = world.memberId(admin.userId, 'ADMIN');
    const send = (method: 'patch' | 'delete', body?: object) =>
      world.api()[method](`/api/v1/members/${id}`).set(world.bearer(admin.token)).send(body);

    for (const response of [
      await send('delete'),
      await send('patch', { status: 'INACTIVE' }),
      await send('patch', { role: 'DRIVER' }),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({ code: 'LAST_ADMIN', message: memberMessages.lastAdmin });
    }
    expect(world.memory.members.find((m) => m.id === id)).toMatchObject({ role: 'ADMIN', status: 'ACTIVE' });
  });

  it('[RN-07] with another administrator it can be deactivated', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const second = await world.userWith(['ADMIN']);
    const response = await world
      .api()
      .delete(`/api/v1/members/${world.memberId(second.userId, 'ADMIN')}`)
      .set(world.bearer(admin.token));
    expect(response.status).toBe(204);
  });

  it('[RN-07] an administrator whose account was deleted does not count', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const gone = await world.userWith(['ADMIN']);
    // Reactivado a mano: una cuenta borrada nunca cuenta como administrador.
    world.memory.users.find((u) => u.id === gone.userId)!.status = 'DELETED';

    const response = await world
      .api()
      .patch(`/api/v1/members/${world.memberId(admin.userId, 'ADMIN')}`)
      .set(world.bearer(admin.token))
      .send({ role: 'DRIVER' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('LAST_ADMIN');
  });
});

describe('ninguna empresa sin administrador, con el administrador del sistema (RN-07, P-12)', () => {
  it('[RN-07] an administrator whose account was deleted can be deactivated: it no longer counts', async () => {
    const world = companyWorld();
    const gone = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.users.find((u) => u.id === gone.userId)!.status = 'DELETED';
    // Solo queda el administrador del sistema, que entra a la empresa (P-12).
    const systemAdmin = await world.systemAdmin();
    const send = (id: bigint) => world.api().delete(`/api/v1/members/${id}`).set(world.bearer(systemAdmin.token));

    expect((await send(world.memberId(driver.userId, 'DRIVER'))).status).toBe(204);
    expect((await send(world.memberId(gone.userId, 'ADMIN'))).status).toBe(204);
  });
});

describe('baja de un conductor (RN-09)', () => {
  it('[RN-09] a trip in progress does not block removing another role of the same person', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const both = await world.userWith(['ADMIN', 'DRIVER']);
    world.memory.setTripInProgress(both.userId, world.company.id);
    const route = world.memory.addRoute(world.company.id, both.userId);

    const response = await world
      .api()
      .delete(`/api/v1/members/${world.memberId(both.userId, 'ADMIN')}`)
      .set(world.bearer(admin.token));
    expect(response.status).toBe(204);
    // Sigue manejando: su recorrido no cambia.
    expect(route.driverId).toBe(both.userId);
  });

  it('[RN-09] a driver with a trip of this company in progress is not deactivated', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.setTripInProgress(driver.userId, world.company.id);
    const id = world.memberId(driver.userId, 'DRIVER');

    for (const response of [
      await world.api().delete(`/api/v1/members/${id}`).set(world.bearer(admin.token)),
      await world.api().patch(`/api/v1/members/${id}`).set(world.bearer(admin.token)).send({ role: 'ADMIN' }),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.error).toEqual({ code: 'TRIP_IN_PROGRESS', message: memberMessages.tripInProgress });
    }
  });

  it('[RN-09] a trip in progress in another company does not block it', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.setTripInProgress(driver.userId, world.other.id);
    const response = await world
      .api()
      .delete(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token));
    expect(response.status).toBe(204);
  });

  it('[RN-09] it also stops being the regular driver of its vehicles in this company (16/12)', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.addCompany(driver.userId, { id: world.other.id, roles: ['DRIVER'] });
    const mine = world.memory.addVehicle(world.company.id, driver.userId);
    const elsewhere = world.memory.addVehicle(world.other.id, driver.userId);

    await world
      .api()
      .delete(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token));

    expect(mine.regularDriverId).toBeNull();
    expect(elsewhere.regularDriverId).toBe(driver.userId);
    expect(world.memory.changeLog.at(-1)).toMatchObject({ after: { unassignedVehicleIds: [mine.id] } });
  });

  it('[RN-09] [D-34] its routes in this company are left without a driver, and that is logged', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const driver = await world.userWith(['DRIVER']);
    world.memory.addCompany(driver.userId, { id: world.other.id, roles: ['DRIVER'] });
    const mine = world.memory.addRoute(world.company.id, driver.userId);
    const elsewhere = world.memory.addRoute(world.other.id, driver.userId);

    await world
      .api()
      .delete(`/api/v1/members/${world.memberId(driver.userId, 'DRIVER')}`)
      .set(world.bearer(admin.token));

    expect(mine.driverId).toBeNull();
    expect(elsewhere.driverId).toBe(driver.userId);
    expect(world.memory.changeLog.at(-1)).toMatchObject({ after: { unassignedRouteIds: [mine.id] } });
  });
});

describe('aislamiento entre empresas (RN-08)', () => {
  it('[RN-08] a member of another company answers 404 to read, change and deactivate', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const foreign = await world.userWith(['DRIVER'], world.other.id);
    const id = world.memberId(foreign.userId, 'DRIVER', world.other.id);
    const url = `/api/v1/members/${id}`;

    for (const response of [
      await world.api().get(url).set(world.bearer(admin.token)),
      await world.api().patch(url).set(world.bearer(admin.token)).send({ status: 'INACTIVE' }),
      await world.api().delete(url).set(world.bearer(admin.token)),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    }
    expect(world.memory.members.find((m) => m.id === id)!.status).toBe('ACTIVE');
    // Y el listado solo trae a los de la empresa activa.
    const list = await world.api().get('/api/v1/members').set(world.bearer(admin.token));
    expect(list.body.data.map((m: { userId: string }) => m.userId)).toEqual([admin.userId.toString()]);
  });

  it('[RN-08] an invalid id is a validation error', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const response = await world.api().get('/api/v1/members/abc').set(world.bearer(admin.token));
    expect(response.status).toBe(400);
  });
});
