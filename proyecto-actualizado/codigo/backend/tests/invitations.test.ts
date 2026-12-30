import { describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/tokens';
import { createRateLimiter } from '../src/middleware/rate-limit';
import { invitationMessages } from '../src/services/invitation.service';
import { authApp, newUser } from './helpers/auth';
import { companyWorld } from './helpers/companies';

const DAY_MS = 24 * 60 * 60 * 1000;
const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;

/** Una empresa con un administrador, un pasajero y una forma rápida de invitar. */
async function invitationWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const passenger = world.memory.addPassenger(world.company.id, { firstName: 'Tomás', lastName: 'Pérez' });

  async function invite(body: object, token = admin.token) {
    return world.api().post('/api/v1/invitations').set(world.bearer(token)).send(body);
  }

  /** Invita y devuelve el token del link. */
  async function invited(body: object = { role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' }) {
    const response = await invite(body);
    if (response.status !== 201) throw new Error(JSON.stringify(response.body));
    return { id: response.body.invitation.id as string, token: tokenOf(response.body.link) };
  }

  const accept = (token: string, accessToken: string) =>
    world.api().post('/api/v1/invitations/accept').set(world.bearer(accessToken)).send({ token });

  /** Después de adelantar el reloj días, el token de acceso venció: el administrador vuelve a entrar. */
  async function relogin() {
    admin.token = (await world.login(admin.email)).body.tokens.accessToken;
  }

  return { ...world, admin, passenger, invite, invited, accept, relogin };
}

describe('crear una invitación (A-01, E-06, F-15, RN-02, RN-03)', () => {
  it('[A-01] [RN-03] the company administrator invites any role, and gets the link and the WhatsApp text', async () => {
    const { invite, passenger, memory, clock } = await invitationWorld();
    for (const body of [
      { role: 'ADMIN', name: 'Laura', mobilePhone: '099 000 001' },
      { role: 'DRIVER', name: 'Juan', mobilePhone: '099 000 002' },
      { role: 'GUARDIAN', name: 'Marta', mobilePhone: '099 000 003', passengerId: passenger.id.toString() },
      { role: 'AUTHORIZED', name: 'Abuela', mobilePhone: '099 000 004', passengerId: passenger.id.toString() },
    ]) {
      const response = await invite(body);
      expect(response.status, body.role).toBe(201);
      expect(response.body.invitation).toMatchObject({ role: body.role, name: body.name, status: 'PENDING' });
      expect(response.body.link).toMatch(/^http:\/\/localhost:5173\/invitation\?token=/);
      expect(response.body.whatsappText).toContain(response.body.link);
      expect(response.body.whatsappText).toContain(`Hola, ${body.name}.`);
    }
    expect(memory.invitations[2]).toMatchObject({ passengerId: passenger.id });
    expect(memory.invitations[0]).toMatchObject({ passengerId: null, createdAt: clock() });
  });

  it('[RN-02] keeps only the hash of the token, and the link lasts the configured days', async () => {
    const { invite, memory, clock, services } = await invitationWorld();
    const response = await invite({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' });
    const token = tokenOf(response.body.link);
    expect(memory.invitations[0]!.tokenHash).toBe(hashToken(token));
    expect(memory.invitations[0]!.tokenHash).not.toBe(token);
    expect(new Date(response.body.invitation.expiresAt).getTime()).toBe(clock().getTime() + 7 * DAY_MS);

    memory.parameters.set('invitation_valid_days', '3');
    services.parameters.invalidate();
    const shorter = await invite({ role: 'DRIVER', name: 'Pedro', mobilePhone: '099 111 333' });
    expect(new Date(shorter.body.invitation.expiresAt).getTime()).toBe(clock().getTime() + 3 * DAY_MS);
    expect(shorter.body.whatsappText).toContain('vence en 3 días');
  });

  it('[F-15] [RN-03] a guardian invites another guardian or an authorized person of their child', async () => {
    const world = await invitationWorld();
    const guardian = await world.userWith([]);
    world.memory.addFamily(guardian.userId, world.passenger.id, 'GUARDIAN');
    const session = (await world.login(guardian.email)).body.tokens.accessToken as string;
    const passengerId = world.passenger.id.toString();

    for (const role of ['GUARDIAN', 'AUTHORIZED']) {
      const response = await world.invite({ role, name: 'Abuela', mobilePhone: '099 000 004', passengerId }, session);
      expect(response.status, role).toBe(201);
      expect(response.body.whatsappText).toContain('de Tomás');
    }
    for (const role of ['ADMIN', 'DRIVER']) {
      const response = await world.invite({ role, name: 'Juan', mobilePhone: '099 000 005' }, session);
      expect(response.status, role).toBe(403);
      expect(response.body.error).toEqual({ code: 'FORBIDDEN', message: invitationMessages.roleNotAllowed });
    }
  });

  it('[RN-03] [RN-08] a guardian cannot invite for a child that is not theirs', async () => {
    const world = await invitationWorld();
    const guardian = await world.userWith(['GUARDIAN']);
    const response = await world.invite(
      { role: 'AUTHORIZED', name: 'Abuela', mobilePhone: '099 000 004', passengerId: world.passenger.id.toString() },
      guardian.token,
    );
    expect(response.status).toBe(404);
  });

  it('[RN-08] a passenger of another company does not exist', async () => {
    const world = await invitationWorld();
    const elsewhere = world.memory.addPassenger(world.other.id);
    const response = await world.invite({
      role: 'GUARDIAN',
      name: 'Marta',
      mobilePhone: '099 000 003',
      passengerId: elsewhere.id.toString(),
    });
    expect(response.status).toBe(404);
  });

  it('does not invite the family of a passenger that was deactivated', async () => {
    const world = await invitationWorld();
    const gone = world.memory.addPassenger(world.company.id, { status: 'INACTIVE' });
    const response = await world.invite({
      role: 'GUARDIAN',
      name: 'Marta',
      mobilePhone: '099 000 003',
      passengerId: gone.id.toString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PASSENGER_INACTIVE');
  });

  it('[A-01] the family needs a passenger, and only the family has one', async () => {
    const { invite, passenger } = await invitationWorld();
    const family = await invite({ role: 'GUARDIAN', name: 'Marta', mobilePhone: '099 000 003' });
    expect(family.status).toBe(400);
    expect(family.body.error.fields).toHaveProperty('passengerId');
    const driver = await invite({
      role: 'DRIVER',
      name: 'Juan',
      mobilePhone: '099 000 002',
      passengerId: passenger.id.toString(),
    });
    expect(driver.status).toBe(400);
    const phone = await invite({ role: 'DRIVER', name: 'Juan', mobilePhone: 'no' });
    expect(phone.status).toBe(400);
  });

  it('[A-01] [F-15] the WhatsApp text says who invites, to which company, with which role, and how long it lasts', async () => {
    const { invite, passenger, memory, services } = await invitationWorld();
    const passengerId = passenger.id.toString();
    const cases = [
      [{ role: 'ADMIN', name: 'Laura', mobilePhone: '099 000 001' }, 'como administrador de la empresa.'],
      [{ role: 'DRIVER', name: 'Juan', mobilePhone: '099 000 002' }, 'como conductor.'],
      [{ role: 'GUARDIAN', name: 'Marta', mobilePhone: '099 000 003', passengerId }, 'como responsable de Tomás.'],
      [{ role: 'AUTHORIZED', name: 'Abuela', mobilePhone: '099 000 004', passengerId }, 'como autorizado de Tomás.'],
    ] as const;
    for (const [body, role] of cases) {
      const response = await invite(body);
      expect(response.body.whatsappText, body.role).toBe(
        [
          `Hola, ${body.name}. Ana te invita a sumarte a Transportes Sur en MICROS ${role}`,
          'Para aceptar, entrá a este link (sirve una vez y vence en 7 días):',
          response.body.link,
        ].join('\n'),
      );
    }
    memory.parameters.set('invitation_valid_days', '1');
    services.parameters.invalidate();
    const oneDay = await invite({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 000 002' });
    expect(oneDay.body.whatsappText).toContain('vence en 1 día):');
  });

  it('[E-06] with an email, the invitation also goes by mail; without one, it does not', async () => {
    const { invite, mailer } = await invitationWorld();
    await invite({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' });
    expect(mailer.outbox).toHaveLength(0);
    const response = await invite({
      role: 'DRIVER',
      name: 'Juan',
      mobilePhone: '099 111 222',
      email: 'Juan@Test.local',
    });
    expect(response.body.invitation.email).toBe('juan@test.local');
    expect(mailer.outbox).toEqual([
      expect.objectContaining({ to: 'juan@test.local', subject: 'Te invitaron a Transportes Sur' }),
    ]);
    expect(mailer.outbox[0]!.text).toBe(response.body.whatsappText);
  });

  it('[E-06] a mail that fails does not stop the invitation: the link still goes by WhatsApp', async () => {
    const { invite, mailer, logLines } = await invitationWorld();
    mailer.send = async () => {
      throw new Error('smtp down');
    };
    const response = await invite({
      role: 'DRIVER',
      name: 'Juan',
      mobilePhone: '099 111 222',
      email: 'juan@test.local',
    });
    expect(response.status).toBe(201);
    expect(logLines.find((line) => line.msg === 'invitation mail failed')).toMatchObject({
      level: 50,
      err: { message: 'smtp down' },
    });
  });

  it('[RN-71] the invitation is logged', async () => {
    const { invite, memory, admin } = await invitationWorld();
    const response = await invite({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' });
    expect(memory.changeLog.at(-1)).toMatchObject({
      entity: 'invitation',
      entityId: BigInt(response.body.invitation.id),
      action: 'CREATE',
      userId: admin.userId,
      after: { role: 'DRIVER', passengerId: null, name: 'Juan' },
    });
  });
});

describe('estado de las invitaciones (E-08)', () => {
  it('[E-08] the company sees its invitations pending, accepted, expired and canceled, with a filter', async () => {
    const world = await invitationWorld();
    const accepted = await world.invited({ role: 'DRIVER', name: 'Aceptada', mobilePhone: '099 000 001' });
    const driver = await world.userWith([]);
    expect((await world.accept(accepted.token, driver.token)).status).toBe(200);
    const canceled = await world.invited({ role: 'DRIVER', name: 'Cancelada', mobilePhone: '099 000 002' });
    await world.api().delete(`/api/v1/invitations/${canceled.id}`).set(world.bearer(world.admin.token));
    await world.invited({ role: 'DRIVER', name: 'Vencida', mobilePhone: '099 000 003' });
    world.clock.advance(8 * DAY_MS);
    await world.relogin();
    await world.invited({ role: 'DRIVER', name: 'Pendiente', mobilePhone: '099 000 004' });
    // La de otra empresa no aparece (RN-08).
    world.memory.invitations.push({ ...world.memory.invitations[0]!, id: 999n, companyId: world.other.id });

    const all = await world.api().get('/api/v1/invitations').set(world.bearer(world.admin.token));
    expect(all.body.total).toBe(4);
    expect(all.body.data.map((i: { name: string; status: string }) => [i.name, i.status])).toEqual([
      ['Pendiente', 'PENDING'],
      ['Vencida', 'EXPIRED'],
      ['Cancelada', 'CANCELED'],
      ['Aceptada', 'ACCEPTED'],
    ]);
    expect(all.body.data[3]).toMatchObject({ usedAt: expect.any(String), invitedBy: { firstName: 'Ana' } });

    for (const [status, name] of [
      ['PENDING', 'Pendiente'],
      ['ACCEPTED', 'Aceptada'],
      ['EXPIRED', 'Vencida'],
      ['CANCELED', 'Cancelada'],
    ]) {
      const filtered = await world
        .api()
        .get(`/api/v1/invitations?status=${status}`)
        .set(world.bearer(world.admin.token));
      expect(
        filtered.body.data.map((i: { name: string }) => i.name),
        status,
      ).toEqual([name]);
    }
    const page = await world.api().get('/api/v1/invitations?page=2&pageSize=3').set(world.bearer(world.admin.token));
    expect(page.body).toMatchObject({ total: 4, data: [{ name: 'Aceptada' }] });
  });

  it('[E-08] [E-12] resending gives a new link to a pending or expired one; the old link stops working', async () => {
    const world = await invitationWorld();
    const first = await world.invited();
    world.clock.advance(8 * DAY_MS);
    await world.relogin();
    const resent = await world
      .api()
      .post(`/api/v1/invitations/${first.id}/resend`)
      .set(world.bearer(world.admin.token));
    expect(resent.status).toBe(200);
    expect(resent.body.invitation.status).toBe('PENDING');
    const newToken = tokenOf(resent.body.link);
    expect(newToken).not.toBe(first.token);
    expect((await world.api().get(`/api/v1/invitations/by-token/${first.token}`)).status).toBe(404);
    expect((await world.api().get(`/api/v1/invitations/by-token/${newToken}`)).body.status).toBe('PENDING');
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'invitation',
      action: 'UPDATE',
      before: { status: 'EXPIRED' },
      after: { status: 'PENDING' },
    });

    const driver = await world.userWith([]);
    await world.accept(newToken, driver.token);
    const again = await world.api().post(`/api/v1/invitations/${first.id}/resend`).set(world.bearer(world.admin.token));
    expect(again.status).toBe(409);
    expect(again.body.error).toEqual({ code: 'INVITATION_NOT_RENEWABLE', message: invitationMessages.notRenewable });

    const canceled = await world.invited();
    await world.api().delete(`/api/v1/invitations/${canceled.id}`).set(world.bearer(world.admin.token));
    const resendCanceled = await world
      .api()
      .post(`/api/v1/invitations/${canceled.id}/resend`)
      .set(world.bearer(world.admin.token));
    expect(resendCanceled.body.error.code).toBe('INVITATION_NOT_RENEWABLE');
  });

  it('[RN-03] a guardian resends only the invitations they sent', async () => {
    const world = await invitationWorld();
    const guardian = await world.userWith([]);
    world.memory.addFamily(guardian.userId, world.passenger.id, 'GUARDIAN');
    const session = (await world.login(guardian.email)).body.tokens.accessToken as string;
    const fromAdmin = await world.invited({
      role: 'AUTHORIZED',
      name: 'Abuela',
      mobilePhone: '099 000 004',
      passengerId: world.passenger.id.toString(),
    });
    const theirs = await world.invite(
      { role: 'AUTHORIZED', name: 'Tía', mobilePhone: '099 000 005', passengerId: world.passenger.id.toString() },
      session,
    );

    const other = await world.api().post(`/api/v1/invitations/${fromAdmin.id}/resend`).set(world.bearer(session));
    expect(other.status).toBe(404);
    const own = await world
      .api()
      .post(`/api/v1/invitations/${theirs.body.invitation.id}/resend`)
      .set(world.bearer(session));
    expect(own.status).toBe(200);
  });

  it('[E-08] canceling a pending invitation makes its link useless; only a pending one is canceled', async () => {
    const world = await invitationWorld();
    const { id, token } = await world.invited();
    const canceled = await world.api().delete(`/api/v1/invitations/${id}`).set(world.bearer(world.admin.token));
    expect(canceled.status).toBe(204);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.admin.userId,
      entity: 'invitation',
      entityId: BigInt(id),
      action: 'DEACTIVATE',
      before: { status: 'PENDING' },
      after: { status: 'CANCELED' },
    });

    const driver = await world.userWith([]);
    const accepted = await world.accept(token, driver.token);
    expect(accepted.status).toBe(409);
    expect(accepted.body.error).toEqual({ code: 'INVITATION_CANCELED', message: invitationMessages.canceled });

    const twice = await world.api().delete(`/api/v1/invitations/${id}`).set(world.bearer(world.admin.token));
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('INVITATION_NOT_PENDING');
  });

  it('[RN-08] an invitation of another company does not exist: resend and cancel answer 404', async () => {
    const world = await invitationWorld();
    const { id } = await world.invited();
    const otherAdmin = await world.userWith(['ADMIN'], world.other.id);
    for (const response of [
      await world.api().post(`/api/v1/invitations/${id}/resend`).set(world.bearer(otherAdmin.token)),
      await world.api().delete(`/api/v1/invitations/${id}`).set(world.bearer(otherAdmin.token)),
    ]) {
      expect(response.status).toBe(404);
    }
    const list = await world.api().get('/api/v1/invitations').set(world.bearer(otherAdmin.token));
    expect(list.body).toEqual({ data: [], total: 0, validDays: 7 });
  });

  it('[E-08] [RN-02] the list says how many days an invitation lasts, from the parameter', async () => {
    const world = await invitationWorld();
    const before = await world.api().get('/api/v1/invitations').set(world.bearer(world.admin.token));
    expect(before.status).toBe(200);
    expect(before.body.validDays).toBe(7);

    world.memory.parameters.set('invitation_valid_days', '12');
    world.services.parameters.invalidate();
    const after = await world.api().get('/api/v1/invitations').set(world.bearer(world.admin.token));
    expect(after.body.validDays).toBe(12);
    const { invitation } = (await world.invite({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' })).body;
    expect(new Date(invitation.expiresAt).getTime()).toBe(world.clock().getTime() + 12 * DAY_MS);
  });
});

describe('ver la invitación antes de aceptar (A-16, F-01)', () => {
  it('[A-16] without a session, shows the company, the role, who invited and the passenger', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited({
      role: 'GUARDIAN',
      name: 'Marta',
      mobilePhone: '099 000 003',
      passengerId: world.passenger.id.toString(),
    });
    const response = await world.api().get(`/api/v1/invitations/by-token/${token}`);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      company: { name: 'Transportes Sur', status: 'ACTIVE' },
      role: 'GUARDIAN',
      name: 'Marta',
      invitedBy: { firstName: 'Ana', lastName: 'Pérez' },
      passenger: { firstName: 'Tomás', lastName: 'Pérez' },
      status: 'PENDING',
      expiresAt: expect.any(String),
    });
  });

  it('[F-01] a used or expired link says what happened; an unknown one answers 404', async () => {
    const world = await invitationWorld();
    const used = await world.invited();
    await world.accept(used.token, (await world.userWith([])).token);
    expect((await world.api().get(`/api/v1/invitations/by-token/${used.token}`)).body.status).toBe('ACCEPTED');

    const old = await world.invited();
    world.clock.advance(7 * DAY_MS);
    expect((await world.api().get(`/api/v1/invitations/by-token/${old.token}`)).body.status).toBe('EXPIRED');

    const unknown = await world.api().get(`/api/v1/invitations/by-token/${'x'.repeat(43)}`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toEqual({ code: 'INVITATION_NOT_FOUND', message: invitationMessages.notFound });
    expect((await world.api().get('/api/v1/invitations/by-token/corto')).status).toBe(400);
  });

  it('[A-07] the public endpoints have the strict rate limiter', async () => {
    const { api } = authApp({
      rateLimiters: {
        general: createRateLimiter({ windowMs: 60_000, max: 1000 }),
        strict: createRateLimiter({ windowMs: 60_000, max: 1 }),
      },
    });
    const token = 'x'.repeat(43);
    expect((await api().get(`/api/v1/invitations/by-token/${token}`)).status).toBe(404);
    expect((await api().get(`/api/v1/invitations/by-token/${token}`)).status).toBe(429);
    expect((await api().post('/api/v1/invitations/accept').send({ token })).status).toBe(429);
  });
});

describe('aceptar la invitación (F-01, A-01)', () => {
  it('[F-01] [A-01] someone with an account accepts: gets the role, works with that company and gets new tokens', async () => {
    const world = await invitationWorld();
    const { token, id } = await world.invited();
    const driver = await world.userWith([]);
    const response = await world.accept(token, driver.token);

    expect(response.status).toBe(200);
    expect(response.body.company).toMatchObject({ id: world.company.id.toString() });
    expect(response.body.me.activeCompanyId).toBe(world.company.id.toString());
    expect(response.body.me.companies).toEqual([expect.objectContaining({ roles: ['DRIVER'] })]);
    const company = await world
      .api()
      .get('/api/v1/companies/current')
      .set(world.bearer(response.body.tokens.accessToken));
    expect(company.status).toBe(200);
    expect(world.memory.changeLog.slice(-2)).toEqual([
      expect.objectContaining({
        entity: 'invitation',
        entityId: BigInt(id),
        after: { status: 'ACCEPTED', usedBy: driver.userId },
      }),
      expect.objectContaining({
        entity: 'company_member',
        action: 'CREATE',
        userId: driver.userId,
        after: expect.objectContaining({ role: 'DRIVER', invitationId: BigInt(id) }),
      }),
    ]);
  });

  it('[A-02] someone already in another company keeps it and adds this one', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited({ role: 'ADMIN', name: 'Laura', mobilePhone: '099 000 001' });
    const person = await world.userWith(['DRIVER'], world.other.id);
    const response = await world.accept(token, person.token);
    expect(response.status).toBe(200);
    expect(response.body.me.companies.map((c: { name: string; roles: string[] }) => [c.name, c.roles])).toEqual([
      ['Otra empresa', ['DRIVER']],
      ['Transportes Sur', ['ADMIN']],
    ]);
    expect(response.body.me.activeCompanyId).toBe(world.company.id.toString());
  });

  it('[A-01] a role that was deactivated is reactivated', async () => {
    const world = await invitationWorld();
    const driver = await world.userWith(['DRIVER']);
    const member = world.memory.members.find((m) => m.userId === driver.userId)!;
    Object.assign(member, { status: 'INACTIVE', deactivatedAt: new Date() });
    const { token } = await world.invited();
    const response = await world.accept(token, (await world.login(driver.email)).body.tokens.accessToken);
    expect(response.status).toBe(200);
    expect(member).toMatchObject({ status: 'ACTIVE', deactivatedAt: null });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'company_member',
      entityId: member.id,
      action: 'UPDATE',
      after: { role: 'DRIVER', status: 'ACTIVE' },
    });
  });

  it('[F-01] [E-07] a family invitation links the person to the passenger, with the chosen role', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited({
      role: 'AUTHORIZED',
      name: 'Abuela',
      mobilePhone: '099 000 004',
      passengerId: world.passenger.id.toString(),
    });
    const grandma = await world.userWith([]);
    const response = await world.accept(token, grandma.token);
    expect(response.status).toBe(200);
    expect(response.body.me.companies).toEqual([expect.objectContaining({ roles: ['AUTHORIZED'] })]);
    expect(world.memory.familyRoles.at(-1)).toMatchObject({
      userId: grandma.userId,
      passengerId: world.passenger.id,
      role: 'AUTHORIZED',
      invitedBy: world.admin.userId,
    });
    expect(world.memory.changeLog.slice(-2)).toEqual([
      expect.objectContaining({
        companyId: world.company.id,
        userId: grandma.userId,
        entity: 'invitation',
        action: 'UPDATE',
        before: { status: 'PENDING' },
        after: { status: 'ACCEPTED', usedBy: grandma.userId },
      }),
      expect.objectContaining({
        companyId: world.company.id,
        entity: 'family_member',
        action: 'CREATE',
        after: {
          type: 'AUTHORIZED',
          passengerId: world.passenger.id,
          active: true,
          invitationId: world.memory.invitations.at(-1)!.id,
        },
      }),
    ]);
  });

  it('[F-14] a guardian does not become authorized by accepting another invitation for the same child', async () => {
    const world = await invitationWorld();
    const guardian = await world.userWith([]);
    world.memory.addFamily(guardian.userId, world.passenger.id, 'GUARDIAN');
    const { token } = await world.invited({
      role: 'AUTHORIZED',
      name: 'Marta',
      mobilePhone: '099 000 004',
      passengerId: world.passenger.id.toString(),
    });
    const response = await world.accept(token, (await world.login(guardian.email)).body.tokens.accessToken);
    expect(response.status).toBe(200);
    expect(world.memory.familyRoles.filter((f) => f.userId === guardian.userId)).toEqual([
      expect.objectContaining({ role: 'GUARDIAN', active: true }),
    ]);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'family_member',
      action: 'UPDATE',
      after: { type: 'GUARDIAN', active: true },
    });
  });

  it('[F-14] an authorized person invited again as authorized stays authorized', async () => {
    const world = await invitationWorld();
    const authorized = await world.userWith([]);
    world.memory.addFamily(authorized.userId, world.passenger.id, 'AUTHORIZED');
    const { token } = await world.invited({
      role: 'AUTHORIZED',
      name: 'Abuela',
      mobilePhone: '099 000 004',
      passengerId: world.passenger.id.toString(),
    });
    expect((await world.accept(token, authorized.token)).status).toBe(200);
    expect(world.memory.familyRoles.filter((f) => f.userId === authorized.userId)).toEqual([
      expect.objectContaining({ role: 'AUTHORIZED', active: true }),
    ]);
  });

  it('[F-14] a former guardian whose link was deactivated comes back with the role of the new invitation', async () => {
    const world = await invitationWorld();
    const former = await world.userWith([]);
    world.memory.addFamily(former.userId, world.passenger.id, 'GUARDIAN');
    world.memory.familyRoles.at(-1)!.active = false;
    const { token } = await world.invited({
      role: 'AUTHORIZED',
      name: 'Marta',
      mobilePhone: '099 000 004',
      passengerId: world.passenger.id.toString(),
    });
    expect((await world.accept(token, former.token)).status).toBe(200);
    expect(world.memory.familyRoles.filter((f) => f.userId === former.userId)).toEqual([
      expect.objectContaining({ role: 'AUTHORIZED', active: true }),
    ]);
  });

  it('[RN-02] if another request used the link in between, nothing is linked', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    const repository = world.memory.repositories.invitations;
    const markUsed = repository.markUsed.bind(repository);
    // Otro pedido la usa justo después de que este la revisó.
    repository.markUsed = async (id, _userId, now, tx) => {
      await markUsed(id, 999n, now, tx);
      return markUsed(id, _userId, now, tx);
    };
    const driver = await world.userWith([]);
    const response = await world.accept(token, driver.token);
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'INVITATION_USED', message: invitationMessages.used });
    expect(world.memory.members.some((m) => m.userId === driver.userId)).toBe(false);
  });

  it('[RN-02] a used link says it was used, even if the company is suspended later', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    await world.accept(token, (await world.userWith([])).token);
    Object.assign(world.company, { status: 'SUSPENDED' });
    const response = await world.accept(token, (await world.userWith([])).token);
    expect(response.body.error.code).toBe('INVITATION_USED');
  });

  it('[RN-02] a link works once', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    expect((await world.accept(token, (await world.userWith([])).token)).status).toBe(200);
    const second = await world.accept(token, (await world.userWith([])).token);
    expect(second.status).toBe(409);
    expect(second.body.error).toEqual({ code: 'INVITATION_USED', message: invitationMessages.used });
  });

  it('[RN-02] two accepts at the same time use it only once', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    const [a, b] = [await world.userWith([]), await world.userWith([])];
    const results = await Promise.all([world.accept(token, a.token), world.accept(token, b.token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(world.memory.members.filter((m) => m.role === 'DRIVER' && m.companyId === world.company.id)).toHaveLength(1);
  });

  it('[RN-02] a link expires after the configured days', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    world.clock.advance(7 * DAY_MS);
    const response = await world.accept(token, (await world.userWith([])).token);
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'INVITATION_EXPIRED', message: invitationMessages.expired });
  });

  it('[RN-05] a suspended company does not add people', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    Object.assign(world.company, { status: 'SUSPENDED' });
    const response = await world.accept(token, (await world.userWith([])).token);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('COMPANY_UNAVAILABLE');
  });

  it('[F-01] an unknown link answers 404, and accepting needs a session', async () => {
    const world = await invitationWorld();
    const unknown = await world.accept('x'.repeat(43), (await world.userWith([])).token);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toEqual({ code: 'INVITATION_NOT_FOUND', message: invitationMessages.notFound });
    const { token } = await world.invited();
    expect((await world.api().post('/api/v1/invitations/accept').send({ token })).status).toBe(401);
  });
});

describe('crear la cuenta con la invitación (A-05, F-01, POST /auth/register)', () => {
  it('[A-05] [F-01] someone without an account registers with the link and is already linked', async () => {
    const world = await invitationWorld();
    const { token, id } = await world.invited({
      role: 'GUARDIAN',
      name: 'Marta',
      mobilePhone: '099 000 003',
      passengerId: world.passenger.id.toString(),
    });
    const response = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(50), invitationToken: token });

    expect(response.status).toBe(201);
    expect(response.body.me).toMatchObject({
      email: 'ana50@test.local',
      activeCompanyId: world.company.id.toString(),
      companies: [expect.objectContaining({ name: 'Transportes Sur', roles: ['GUARDIAN'] })],
    });
    const userId = BigInt(response.body.me.id);
    expect(world.memory.invitations.find((i) => i.id === BigInt(id))).toMatchObject({ usedBy: userId });
    // La familia queda vinculada al pasajero, no como miembro de la empresa.
    expect(world.memory.familyRoles.filter((f) => f.userId === userId)).toEqual([
      expect.objectContaining({ passengerId: world.passenger.id, role: 'GUARDIAN', active: true }),
    ]);
    expect(world.memory.members.some((m) => m.userId === userId)).toBe(false);
  });

  it('[A-05] the account follows the usual rules: password of 8 or more and a phone', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    const short = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(51), password: 'corta', invitationToken: token });
    expect(short.status).toBe(400);
    const withoutPhone: Partial<ReturnType<typeof newUser>> = newUser(52);
    delete withoutPhone.phone;
    const noPhone = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...withoutPhone, invitationToken: token });
    expect(noPhone.status).toBe(400);
    expect(noPhone.body.error.fields).toHaveProperty('phone');
  });

  it('[F-01] with a link that does not work, no account is created', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    world.clock.advance(8 * DAY_MS);
    const expired = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(53), invitationToken: token });
    expect(expired.status).toBe(409);
    expect(expired.body.error.code).toBe('INVITATION_EXPIRED');
    // Sin la invitación, el mismo email se puede registrar: no quedó una cuenta a medias.
    expect((await world.api().post('/api/v1/auth/register').send(newUser(53))).status).toBe(201);
  });

  it('[F-01] a link that does not work is explained first, even if the email already has an account', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    await world.register(55);
    world.clock.advance(8 * DAY_MS);
    const response = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(55), invitationToken: token });
    expect(response.body.error.code).toBe('INVITATION_EXPIRED');
  });

  it('[A-05] an email that already has an account does not use the invitation', async () => {
    const world = await invitationWorld();
    const { token } = await world.invited();
    await world.register(54);
    const response = await world
      .api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(54), invitationToken: token });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_TAKEN');
    expect((await world.api().get(`/api/v1/invitations/by-token/${token}`)).body.status).toBe('PENDING');
  });
});

describe('historial del pasajero (E-09)', () => {
  it('[E-09] every change of a family invitation names its passenger, and the company filters by it', async () => {
    const world = await invitationWorld();
    const other = world.memory.addPassenger(world.company.id, { firstName: 'Lucía', lastName: 'Gómez' });
    const forTomas = {
      role: 'GUARDIAN',
      name: 'Marta',
      mobilePhone: '099 000 003',
      passengerId: world.passenger.id.toString(),
    };
    const accepted = await world.invited(forTomas);
    const resent = await world.invited({ ...forTomas, role: 'AUTHORIZED', name: 'Abuela' });
    const canceled = await world.invited({ ...forTomas, name: 'Tía' });
    await world.invited({ ...forTomas, passengerId: other.id.toString(), name: 'Pedro' });
    await world.invited({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 111 222' });
    await world.api().post(`/api/v1/invitations/${resent.id}/resend`).set(world.bearer(world.admin.token));
    await world.api().delete(`/api/v1/invitations/${canceled.id}`).set(world.bearer(world.admin.token));
    const marta = await world.userWith([]);
    expect((await world.accept(accepted.token, marta.token)).status).toBe(200);
    world.memory.changeLog.forEach((row, index) => (row.createdAt = new Date(Date.UTC(2026, 11, 1, 0, index))));

    const history = await world
      .api()
      .get(`/api/v1/change-log?passengerId=${world.passenger.id}&pageSize=100`)
      .set(world.bearer(world.admin.token));
    expect(history.status).toBe(200);
    const id = (value: string) => BigInt(value).toString();
    expect(
      history.body.data.map((row: { entity: string; entityId: string; action: string; passengerId: string }) => [
        row.entity,
        row.entityId,
        row.action,
        row.passengerId,
      ]),
    ).toEqual(
      [
        ['family_member', expect.any(String), 'CREATE'],
        ['invitation', id(accepted.id), 'UPDATE'],
        ['invitation', id(canceled.id), 'DEACTIVATE'],
        ['invitation', id(resent.id), 'UPDATE'],
        ['invitation', id(canceled.id), 'CREATE'],
        ['invitation', id(resent.id), 'CREATE'],
        ['invitation', id(accepted.id), 'CREATE'],
      ].map((row) => [...row, world.passenger.id.toString()]),
    );
    // Lo que no toca a un pasajero queda sin pasajero.
    const driver = await world
      .api()
      .get('/api/v1/change-log?entity=invitation&pageSize=100')
      .set(world.bearer(world.admin.token));
    expect(driver.body.data.filter((row: { passengerId: string | null }) => row.passengerId === null)).toEqual([
      expect.objectContaining({ action: 'CREATE', after: { role: 'DRIVER', passengerId: null, name: 'Juan' } }),
    ]);
  });
});
