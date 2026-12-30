import { describe, expect, it } from 'vitest';
import { companySchema, companySessionResponseSchema, meResponseSchema } from '@micros/shared';
import { permissionMessages } from '../src/services/permission.service';
import { authApp } from './helpers/auth';
import { companyWorld } from './helpers/companies';

// El reloj de los tests está en 2026-12-16T12:00:00Z.
const newCompany = {
  name: 'Transportes Sur',
  country: 'UY',
  timeZone: 'America/Montevideo',
  contactName: 'Laura Díaz',
  contactPhone: '+598 99 555 444',
  contactEmail: 'laura@sur.uy',
};

describe('registro de la empresa (P-01, P-14, RN-01)', () => {
  it('[P-01] [RN-01] the person becomes its first administrator and the company starts on a free trial', async () => {
    const { api, register, bearer, memory } = authApp();
    const { tokens, me } = await register();
    const response = await api().post('/api/v1/companies').set(bearer(tokens.accessToken)).send(newCompany);

    expect(response.status).toBe(201);
    const body = companySessionResponseSchema.parse(response.body);
    expect(body.company).toMatchObject({
      ...newCompany,
      status: 'TRIAL',
      trialEndsOn: '2027-01-15',
      billingDay: 16,
    });
    expect(body.me.activeCompanyId).toBe(body.company.id);
    expect(body.me.companies).toEqual([
      {
        id: body.company.id,
        name: 'Transportes Sur',
        status: 'TRIAL',
        roles: ['ADMIN'],
        timeZone: newCompany.timeZone,
      },
    ]);
    // Los tokens nuevos ya traen la empresa: puede administrarla enseguida, sin esperar aprobación.
    const members = await api().get('/api/v1/members').set(bearer(body.tokens.accessToken));
    expect(members.status).toBe(200);
    expect(members.body.data).toMatchObject([{ userId: me.id, role: 'ADMIN', status: 'ACTIVE' }]);
    expect(memory.changeLog).toContainEqual(
      expect.objectContaining({ entity: 'company', action: 'CREATE', userId: BigInt(me.id) }),
    );
  });

  it('[P-14] the trial lasts the configured days; with zero days the company starts active', async () => {
    const { api, register, bearer, memory } = authApp();
    const { tokens } = await register();
    memory.parameters.set('trial_days', '0');
    const response = await api().post('/api/v1/companies').set(bearer(tokens.accessToken)).send(newCompany);

    expect(response.body.company).toMatchObject({ status: 'ACTIVE', trialEndsOn: '2026-12-16' });
  });

  it('[P-14] without the parameter, the trial is 30 days', async () => {
    const { api, register, bearer, memory } = authApp();
    const { tokens } = await register();
    memory.parameters.delete('trial_days');
    const response = await api().post('/api/v1/companies').set(bearer(tokens.accessToken)).send(newCompany);

    expect(response.body.company.trialEndsOn).toBe('2027-01-15');
  });

  it('[D-42] [RNF-19] the billing day is the registration day in the time zone of the company', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    // A las 12:00 UTC del 16/12 ya es 17/12 en Nueva Zelanda.
    const response = await api()
      .post('/api/v1/companies')
      .set(bearer(tokens.accessToken))
      .send({ ...newCompany, country: 'NZ', timeZone: 'Pacific/Auckland' });

    expect(response.body.company).toMatchObject({ billingDay: 17, trialEndsOn: '2027-01-16' });
  });

  it('[P-01] [UX-09] the contact of the company is required, and each field says what is missing', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const response = await api()
      .post('/api/v1/companies')
      .set(bearer(tokens.accessToken))
      .send({ name: 'Sur', country: 'UY', timeZone: 'America/Montevideo' });

    expect(response.status).toBe(400);
    expect(response.body.error.fields).toEqual({
      contactName: 'Escribí el nombre del contacto de la empresa.',
      contactPhone: 'Escribí el teléfono del contacto.',
      contactEmail: 'Escribí el email del contacto.',
    });
  });

  it('[P-01] needs a session: the account comes first', async () => {
    const { api } = authApp();
    expect((await api().post('/api/v1/companies').send(newCompany)).status).toBe(401);
  });
});

describe('datos de la empresa (E-01)', () => {
  it('[E-01] the administrator and the driver see the data of the active company', async () => {
    const world = companyWorld();
    for (const roles of [['ADMIN'], ['DRIVER']] as const) {
      const { token } = await world.userWith([...roles]);
      const response = await world.api().get('/api/v1/companies/current').set(world.bearer(token));
      expect(response.status).toBe(200);
      expect(companySchema.parse(response.body)).toMatchObject({
        id: world.company.id.toString(),
        name: 'Transportes Sur',
      });
    }
  });

  it('[E-01] [RN-71] the administrator edits name, contact, country and time zone, and the change is logged', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const response = await world
      .api()
      .patch('/api/v1/companies/current')
      .set(world.bearer(admin.token))
      .send({ name: 'Sur Transportes', timeZone: 'America/Argentina/Buenos_Aires', country: 'ar' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      name: 'Sur Transportes',
      timeZone: 'America/Argentina/Buenos_Aires',
      country: 'AR',
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: admin.userId,
      entity: 'company',
      action: 'UPDATE',
      before: { name: 'Transportes Sur', timeZone: 'America/Montevideo', country: 'UY' },
      after: { name: 'Sur Transportes', timeZone: 'America/Argentina/Buenos_Aires', country: 'AR' },
    });
  });

  it('[P-04] the time zone has to be of the country, counting what the company already has', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const patch = (body: object) =>
      world.api().patch('/api/v1/companies/current').set(world.bearer(admin.token)).send(body);
    const refused = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Revisá los datos marcados y probá de nuevo.',
        fields: { timeZone: 'Elegí una zona horaria de ese país.' },
      },
    };
    const logged = world.memory.changeLog.length;

    // Uruguay con la hora de Buenos Aires, o Argentina con la de Montevideo: no.
    expect((await patch({ timeZone: 'America/Buenos_Aires' })).body).toEqual(refused);
    expect((await patch({ country: 'AR' })).body).toEqual(refused);
    expect((await patch({ country: 'AR', timeZone: 'America/Montevideo' })).body).toEqual(refused);
    expect(world.memory.changeLog).toHaveLength(logged);

    // Una empresa vieja con datos que no cierran igual cambia el nombre.
    const stored = world.memory.addCompany(admin.userId, { id: world.company.id, roles: ['ADMIN'] });
    stored.timeZone = 'Asia/Tokyo';
    expect((await patch({ name: 'Sur' })).body).toMatchObject({ name: 'Sur', country: 'UY', timeZone: 'Asia/Tokyo' });
    expect((await patch({ timeZone: 'America/Montevideo' })).body).toMatchObject({ timeZone: 'America/Montevideo' });
  });

  it('[E-01] asks for at least one field', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const response = await world.api().patch('/api/v1/companies/current').set(world.bearer(admin.token)).send({});
    expect(response.status).toBe(400);
  });
});

describe('empresa activa (A-04, A-02, RN-08)', () => {
  it('[A-04] with only one company, it is chosen by itself at login', async () => {
    const world = companyWorld();
    const driver = await world.userWith(['DRIVER']);
    const me = await world.api().get('/api/v1/me').set(world.bearer(driver.token));
    expect(meResponseSchema.parse(me.body).activeCompanyId).toBe(world.company.id.toString());
  });

  it('[A-04] with several companies, it chooses one and the new tokens work in it', async () => {
    const world = companyWorld();
    const { api, bearer, memory } = world;
    const person = await world.userWith(['ADMIN']);
    memory.addCompany(person.userId, { id: world.other.id, roles: ['DRIVER'] });
    const { tokens } = (await world.login(person.email)).body;

    // Con dos empresas y la última elegida vigente, sigue en esa.
    const before = await api().get('/api/v1/companies/current').set(bearer(tokens.accessToken));
    expect(before.body.id).toBe(world.company.id.toString());

    const switched = await api()
      .post('/api/v1/auth/active-company')
      .set(bearer(tokens.accessToken))
      .send({ companyId: world.other.id.toString() });
    expect(switched.status).toBe(200);
    const body = companySessionResponseSchema.parse(switched.body);
    expect(body.company.id).toBe(world.other.id.toString());
    expect(body.me.activeCompanyId).toBe(world.other.id.toString());

    const now = await api().get('/api/v1/companies/current').set(bearer(body.tokens.accessToken));
    expect(now.body.id).toBe(world.other.id.toString());
    // [A-02] En la otra empresa es conductor: no ve lo de administrador.
    const members = await api().get('/api/v1/members').set(bearer(body.tokens.accessToken));
    expect(members.status).toBe(403);
  });

  it('[A-04] the app remembers the last company chosen, also when the session is renewed', async () => {
    const world = companyWorld();
    const person = await world.userWith(['ADMIN']);
    world.memory.addCompany(person.userId, { id: world.other.id, roles: ['ADMIN'] });
    const switched = await world
      .api()
      .post('/api/v1/auth/active-company')
      .set(world.bearer(person.token))
      .send({ companyId: world.other.id.toString() });

    const renewed = await world
      .api()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: switched.body.tokens.refreshToken });
    const current = await world.api().get('/api/v1/companies/current').set(world.bearer(renewed.body.accessToken));
    expect(current.body.id).toBe(world.other.id.toString());

    const { tokens } = (await world.login(person.email)).body;
    const afterLogin = await world.api().get('/api/v1/companies/current').set(world.bearer(tokens.accessToken));
    expect(afterLogin.body.id).toBe(world.other.id.toString());
  });

  it('[A-04] with several companies and none chosen yet, it asks to choose', async () => {
    const world = companyWorld();
    const { me } = await world.register(1);
    world.memory.addCompany(BigInt(me.id), { id: world.company.id, roles: ['DRIVER'] });
    world.memory.addCompany(BigInt(me.id), { id: world.other.id, roles: ['GUARDIAN'] });
    const { tokens, me: loggedIn } = (await world.login('ana1@test.local')).body;

    expect(loggedIn.activeCompanyId).toBeNull();
    const response = await world.api().get('/api/v1/companies/current').set(world.bearer(tokens.accessToken));
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'COMPANY_REQUIRED', message: permissionMessages.companyRequired });
  });

  it('[RN-08] choosing a company without a current link answers 404, never 403', async () => {
    const world = companyWorld();
    const driver = await world.userWith(['DRIVER']);
    for (const companyId of [world.other.id.toString(), '999999']) {
      const response = await world
        .api()
        .post('/api/v1/auth/active-company')
        .set(world.bearer(driver.token))
        .send({ companyId });
      expect(response.status).toBe(404);
      expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: permissionMessages.noCompanyAccess });
    }
  });

  it('[RN-05] [P-02] a suspended company cuts the access to it; another active company keeps working', async () => {
    const world = companyWorld();
    const person = await world.userWith(['ADMIN']);
    world.memory.addCompany(person.userId, { id: world.other.id, roles: ['DRIVER'] });
    world.company.status = 'SUSPENDED';

    // Sigue siendo 404 (RN-08), con un código propio para que la app diga que no está disponible (16/12).
    const inSuspended = await world.api().get('/api/v1/companies/current').set(world.bearer(person.token));
    expect(inSuspended.status).toBe(404);
    expect(inSuspended.body.error).toEqual({
      code: 'COMPANY_UNAVAILABLE',
      message: permissionMessages.companyUnavailable,
    });
    const choose = await world
      .api()
      .post('/api/v1/auth/active-company')
      .set(world.bearer(person.token))
      .send({ companyId: world.company.id.toString() });
    expect(choose.status).toBe(404);
    expect(choose.body.error.code).toBe('COMPANY_UNAVAILABLE');

    // Al volver a entrar, la única empresa vigente se elige sola.
    const { tokens, me } = (await world.login(person.email)).body;
    expect(me.activeCompanyId).toBe(world.other.id.toString());
    const inOther = await world.api().get('/api/v1/companies/current').set(world.bearer(tokens.accessToken));
    expect(inOther.status).toBe(200);
  });

  it('[A-11] losing the role takes effect on the next request, without waiting for the token to expire', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    await world.userWith(['ADMIN']);
    world.memory.members.find((m) => m.userId === admin.userId)!.status = 'INACTIVE';

    const response = await world.api().get('/api/v1/members').set(world.bearer(admin.token));
    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: permissionMessages.noCompanyAccess });
  });
});

describe('administrador del sistema (P-12, RN-06)', () => {
  it('[P-12] enters any company, even a suspended one, and uses it as its administrator', async () => {
    const world = companyWorld();
    world.company.status = 'SUSPENDED';
    await world.userWith(['ADMIN']);
    const admin = await world.systemAdmin();

    const members = await world.api().get('/api/v1/members').set(world.bearer(admin.token));
    expect(members.status).toBe(200);
    expect(members.body.total).toBe(1);
    const company = await world.api().get('/api/v1/companies/current').set(world.bearer(admin.token));
    expect(company.body).toMatchObject({ id: world.company.id.toString(), status: 'SUSPENDED' });
  });

  it('[P-12] [RN-71] each entry is logged in the change log of the company, with its user', async () => {
    const world = companyWorld();
    const admin = await world.systemAdmin();

    expect(world.memory.changeLog).toContainEqual(
      expect.objectContaining({
        companyId: world.company.id,
        userId: admin.userId,
        entity: 'company',
        entityId: world.company.id,
        action: 'ENTER',
        after: { asSystemAdmin: true },
      }),
    );
  });

  it('[P-12] the answer says which company it is in, to show it at the top', async () => {
    const world = companyWorld();
    const user = await world.userWith([]);
    world.memory.makeSystemAdmin(user.userId);
    const response = await world
      .api()
      .post(`/api/v1/admin/companies/${world.other.id}/enter`)
      .set(world.bearer(user.token));

    expect(response.status).toBe(200);
    const body = companySessionResponseSchema.parse(response.body);
    expect(body.company.name).toBe('Otra empresa');
    expect(body.me).toMatchObject({ isSystemAdmin: true, activeCompanyId: world.other.id.toString() });
  });

  it('[P-12] a company that does not exist answers 404', async () => {
    const world = companyWorld();
    const user = await world.userWith([]);
    world.memory.makeSystemAdmin(user.userId);
    const response = await world.api().post('/api/v1/admin/companies/999999/enter').set(world.bearer(user.token));
    expect(response.status).toBe(404);
  });

  it('[P-12] the system administrator cannot add itself as a driver of the company', async () => {
    const world = companyWorld();
    const admin = await world.systemAdmin();
    const response = await world.api().post('/api/v1/members/drive-myself').set(world.bearer(admin.token));
    expect(response.status).toBe(403);
  });
});
