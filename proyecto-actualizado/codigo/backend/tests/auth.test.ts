import { describe, expect, it } from 'vitest';
import { errorResponseSchema, meResponseSchema, sessionResponseSchema } from '@micros/shared';
import { createRateLimiter } from '../src/middleware/rate-limit';
import { hashPassword } from '../src/lib/password';
import { authMessages, DUMMY_HASH } from '../src/services/auth.service';
import { authApp, newUser, PASSWORD } from './helpers/auth';

const MINUTE = 60_000;

describe('registro y login (A-05, RN-74)', () => {
  it('[A-05] creates an account with email and password and opens a session', async () => {
    const { api } = authApp();
    const response = await api().post('/api/v1/auth/register').send(newUser());

    expect(response.status).toBe(201);
    const body = sessionResponseSchema.parse(response.body);
    expect(body.me).toMatchObject({ email: 'ana1@test.local', firstName: 'Ana', hasPassword: true, companies: [] });
    expect(body.tokens.accessTokenExpiresIn).toBe(15 * 60);
  });

  it('[A-05] logs in with email and password', async () => {
    const { register, login } = authApp();
    await register();
    const response = await login('ana1@test.local');

    expect(response.status).toBe(200);
    expect(sessionResponseSchema.parse(response.body).me.email).toBe('ana1@test.local');
  });

  it('[RN-74] keeps one account per email, without caring about capitals or spaces', async () => {
    const { api, register, login } = authApp();
    await register();
    const again = await api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(), email: '  ANA1@Test.Local ' });

    expect(again.status).toBe(409);
    expect(again.body.error).toEqual({
      code: 'EMAIL_TAKEN',
      message: authMessages.emailTaken,
      fields: { email: authMessages.emailTaken },
    });
    expect((await login('ANA1@test.local')).status).toBe(200);
  });

  it('[UX-09] explains each invalid field of the registration in simple words', async () => {
    const { api } = authApp();
    const response = await api()
      .post('/api/v1/auth/register')
      .send({ firstName: '', lastName: 'Pérez', phone: 'abc', email: 'no-es-email', password: 'corta' });

    expect(response.status).toBe(400);
    expect(errorResponseSchema.parse(response.body).error.fields).toEqual({
      firstName: 'Escribí tu nombre.',
      phone: 'Revisá el celular: solo números, espacios y el + del país.',
      email: 'Revisá el email: no parece válido.',
      password: 'La contraseña tiene que tener al menos 8 caracteres.',
    });
  });

  it('[A-07] answers the same message for an unknown email and for a wrong password', async () => {
    const { register, login } = authApp();
    await register();
    const unknown = await login('nadie@test.local');
    const wrong = await login('ana1@test.local', 'otra-clave');

    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
    expect(wrong.body.error).toEqual({ code: 'INVALID_CREDENTIALS', message: authMessages.invalidCredentials });
  });
});

describe('bloqueo por intentos (A-07)', () => {
  it('[A-07] blocks the email after 5 failures in 15 minutes and explains how long to wait', async () => {
    const { register, login, clock } = authApp();
    await register();
    for (let i = 0; i < 5; i++) {
      expect((await login('ana1@test.local', 'mal')).status).toBe(401);
      clock.advance(MINUTE);
    }

    const blocked = await login('ana1@test.local');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('LOGIN_BLOCKED');
    expect(blocked.body.error.message).toBe(authMessages.loginBlocked(14));
    expect(Number(blocked.headers['retry-after'])).toBe(14 * 60);

    clock.advance(14 * MINUTE);
    expect((await login('ana1@test.local')).status).toBe(200);
  });

  // Hace muchos pedidos (scrypt en cada login, o todos los roles contra todos los endpoints): con la
  // máquina cargada (CI, mutation testing) pasa los 5 s por defecto.
  it('[A-07] blocks the IP after 30 failures in 15 minutes, whatever the email', async () => {
    const { register, login } = authApp();
    await register();
    for (let i = 0; i < 30; i++) await login(`otro${i}@test.local`, 'mal');

    const blocked = await login('ana1@test.local');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toBe(authMessages.loginBlocked(15));
  }, 20_000);

  it('[A-07] counts again from zero after a successful login', async () => {
    const { register, login, clock } = authApp();
    await register();
    for (let i = 0; i < 4; i++) await login('ana1@test.local', 'mal');
    clock.advance(1000);
    expect((await login('ana1@test.local')).status).toBe(200);
    clock.advance(1000);
    for (let i = 0; i < 4; i++) await login('ana1@test.local', 'mal');

    expect((await login('ana1@test.local')).status).toBe(200);
  });

  it('[A-07] the strict rate limiter protects login', async () => {
    const strict = createRateLimiter({ windowMs: MINUTE, max: 2 });
    const general = createRateLimiter({ windowMs: MINUTE, max: 1000 });
    const { login } = authApp({ rateLimiters: { strict, general } });
    await login('a@test.local');
    await login('a@test.local');

    expect((await login('a@test.local')).body.error.code).toBe('TOO_MANY_REQUESTS');
  });
});

describe('sesión con renovación (A-06)', () => {
  it('[A-06] the access token lasts 15 minutes and the session renews itself', async () => {
    const { api, register, clock, bearer } = authApp();
    const { tokens } = await register();
    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(200);

    clock.advance(15 * MINUTE + 1000);
    const expired = await api().get('/api/v1/me').set(bearer(tokens.accessToken));
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');

    const renewed = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(renewed.status).toBe(200);
    expect(renewed.body.refreshToken).not.toBe(tokens.refreshToken);
    expect((await api().get('/api/v1/me').set(bearer(renewed.body.accessToken))).status).toBe(200);
  });

  it('[A-06] a stolen token: reusing a rotated refresh token closes every session of the user', async () => {
    const { api, register, login, clock, bearer } = authApp();
    const { tokens } = await register();
    const other = (await login('ana1@test.local')).body.tokens;
    const renewed = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });

    clock.advance(60_000 + 1);
    const reuse = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('TOKEN_REUSED');

    expect((await api().post('/api/v1/auth/refresh').send({ refreshToken: renewed.body.refreshToken })).status).toBe(
      401,
    );
    expect((await api().get('/api/v1/me').set(bearer(other.accessToken))).status).toBe(401);
  });

  it('[A-06] two renewals at the same time are not taken as a stolen token', async () => {
    const { api, register } = authApp();
    const { tokens } = await register();
    const first = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    const second = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((await api().post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken })).status).toBe(200);
  });

  it('[A-06] a refresh token closed by logout or past 30 days no longer works', async () => {
    const { api, register, login, clock, bearer } = authApp();
    const { tokens } = await register();
    await api().post('/api/v1/auth/logout').set(bearer(tokens.accessToken));
    const closed = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(closed.body.error.code).toBe('SESSION_INVALID');

    const fresh = (await login('ana1@test.local')).body.tokens;
    clock.advance(30 * 24 * 60 * MINUTE + 1000);
    const old = await api().post('/api/v1/auth/refresh').send({ refreshToken: fresh.refreshToken });
    expect(old.body.error.code).toBe('SESSION_EXPIRED');

    const unknown = await api().post('/api/v1/auth/refresh').send({ refreshToken: 'nada' });
    expect(unknown.body.error.code).toBe('SESSION_INVALID');
  });

  it('[A-06] a renewal within the grace window fails if the session was closed meanwhile', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const renewed = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    await api().post('/api/v1/auth/logout').set(bearer(renewed.body.accessToken));

    const late = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(late.body.error.code).toBe('SESSION_INVALID');
  });

  it('[A-07] an unknown email is checked against a hash with the shape of a real one (same time)', async () => {
    const shape = (hash: string) => hash.split('$').map((part, i) => (i === 0 ? part : part.length));
    expect(shape(DUMMY_HASH)).toEqual(shape(await hashPassword('cualquiera')));
  });

  it('[A-10] a deleted account cannot use its open session, not even to log out', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens, me } = await register();
    memory.users.find((user) => user.id === BigInt(me.id))!.status = 'DELETED';
    const response = await api().post('/api/v1/auth/logout').set(bearer(tokens.accessToken));
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('SESSION_INVALID');
  });

  it('[A-06] the grace window for simultaneous renewals is 60 seconds, inclusive', async () => {
    const { api, register, clock } = authApp();
    const { tokens } = await register();
    await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    clock.advance(60_000);
    const late = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(late.status).toBe(200);
  });

  it('[A-06] a token closed by logout is not taken as stolen, even after the grace window', async () => {
    const { api, register, login, clock, bearer } = authApp();
    const { tokens } = await register();
    const other = (await login('ana1@test.local')).body.tokens;
    await api().post('/api/v1/auth/logout').set(bearer(tokens.accessToken));
    clock.advance(5 * MINUTE);

    const reuse = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(reuse.body.error.code).toBe('SESSION_INVALID');
    // Las otras sesiones siguen abiertas.
    expect((await api().post('/api/v1/auth/refresh').send({ refreshToken: other.refreshToken })).status).toBe(200);
  });

  it('[A-06] the refresh token lasts exactly 30 days', async () => {
    const { api, register, login, clock } = authApp();
    const { tokens } = await register();
    const second = (await login('ana1@test.local')).body.tokens;
    clock.advance(30 * 24 * 60 * MINUTE - 1);
    expect((await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken })).status).toBe(200);
    clock.advance(1);
    const expired = await api().post('/api/v1/auth/refresh').send({ refreshToken: second.refreshToken });
    expect(expired.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('[A-10] a deleted account cannot renew its session', async () => {
    const { api, register, memory } = authApp();
    const { tokens, me } = await register();
    memory.users.find((user) => user.id === BigInt(me.id))!.status = 'DELETED';
    const response = await api().post('/api/v1/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(response.body.error.code).toBe('SESSION_INVALID');
  });

  it('[A-04] the token carries the active company of the user', async () => {
    const { api, register, login, memory, bearer } = authApp();
    const { me } = await register();
    const user = memory.users.find((candidate) => candidate.id === BigInt(me.id))!;
    user.activeCompanyId = 9n;
    memory.addCompany(user.id, { id: 9n, name: 'Transporte', status: 'ACTIVE', roles: ['DRIVER'] });

    const { tokens } = (await login('ana1@test.local')).body;
    const response = await api().get('/api/v1/me').set(bearer(tokens.accessToken));
    expect(meResponseSchema.parse(response.body)).toMatchObject({
      activeCompanyId: '9',
      companies: [{ id: '9', name: 'Transporte', roles: ['DRIVER'] }],
    });
  });

  it('[E-09] [RNF-19] each company of the user says its time zone', async () => {
    const { api, register, login, memory, bearer } = authApp();
    const { me } = await register();
    const userId = BigInt(me.id);
    memory.addCompany(userId, { id: 9n, name: 'Transporte Sol', status: 'ACTIVE', roles: ['ADMIN'] });
    memory.addCompany(userId, { id: 10n, name: 'Viajes Norte', status: 'TRIAL', roles: ['GUARDIAN'] });
    memory.companies.find((company) => company.id === 10n)!.timeZone = 'America/Argentina/Buenos_Aires';

    const { tokens } = (await login('ana1@test.local')).body;
    const response = await api().get('/api/v1/me').set(bearer(tokens.accessToken));
    expect(meResponseSchema.parse(response.body).companies).toEqual([
      { id: '9', name: 'Transporte Sol', status: 'ACTIVE', roles: ['ADMIN'], timeZone: 'America/Montevideo' },
      {
        id: '10',
        name: 'Viajes Norte',
        status: 'TRIAL',
        roles: ['GUARDIAN'],
        timeZone: 'America/Argentina/Buenos_Aires',
      },
    ]);
  });

  it('asks to log in when there is no token or it is not valid', async () => {
    const { api, bearer } = authApp();
    const missing = await api().get('/api/v1/me');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('UNAUTHENTICATED');

    const forged = await api().get('/api/v1/me').set(bearer('a.b.c'));
    expect(forged.body.error.code).toBe('SESSION_INVALID');
  });
});

describe('cerrar sesión (A-12, A-14)', () => {
  it('[A-12] logout closes the current session and removes the push token of the device', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens } = await register();
    const family = memory.sessions[0]!.tokenFamily;
    memory.attachDevice(family);

    expect((await api().post('/api/v1/auth/logout').set(bearer(tokens.accessToken))).status).toBe(204);
    expect(memory.devices).toHaveLength(0);
    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(401);
  });

  it('[A-14] logging out everywhere closes every session but the current one', async () => {
    const { api, register, login, bearer } = authApp();
    const { tokens } = await register();
    const phone = (await login('ana1@test.local')).body.tokens;

    expect((await api().post('/api/v1/auth/logout-all').set(bearer(tokens.accessToken))).status).toBe(204);
    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(200);
    expect((await api().get('/api/v1/me').set(bearer(phone.accessToken))).status).toBe(401);
    expect((await api().post('/api/v1/auth/refresh').send({ refreshToken: phone.refreshToken })).status).toBe(401);
  });
});

describe('recuperar contraseña (A-08)', () => {
  const linkToken = (text: string) => new URL(text.match(/https?:\/\/\S+/)![0]).searchParams.get('token')!;

  it('[A-08] sends a link by mail that works once, and closes every session', async () => {
    const { api, register, login, mailer, bearer } = authApp();
    const { tokens } = await register();
    expect((await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' })).status).toBe(204);

    const mail = mailer.lastTo('ana1@test.local')!;
    expect(mail.subject).toBe('Crear una contraseña nueva en MICROS');
    const token = linkToken(mail.text);
    expect(mail.text).toBe(
      [
        'Hola, Ana:',
        '',
        'Pediste crear una contraseña nueva. Entrá a este link y elegila:',
        `http://localhost:5173/reset-password?token=${token}`,
        '',
        'El link sirve una sola vez y vence en 1 hora.',
        'Si no lo pediste vos, ignorá este mail: tu contraseña sigue igual.',
      ].join('\n'),
    );

    const reset = await api().post('/api/v1/auth/reset-password').send({ token, password: 'nueva-clave-1' });
    expect(reset.status).toBe(204);
    expect((await login('ana1@test.local', 'nueva-clave-1')).status).toBe(200);
    expect((await login('ana1@test.local', PASSWORD)).status).toBe(401);
    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(401);

    const again = await api().post('/api/v1/auth/reset-password').send({ token, password: 'otra-clave-2' });
    expect(again.status).toBe(400);
    expect(again.body.error).toEqual({ code: 'RESET_LINK_INVALID', message: authMessages.resetLinkInvalid });
  });

  it('[A-08] the link expires in 1 hour', async () => {
    const { api, register, mailer, clock } = authApp();
    await register(1);
    await register(2);
    const linkFor = async (email: string) => {
      await api().post('/api/v1/auth/forgot-password').send({ email });
      return linkToken(mailer.lastTo(email)!.text);
    };
    const reset = (token: string) =>
      api().post('/api/v1/auth/reset-password').send({ token, password: 'nueva-clave-1' });
    const first = await linkFor('ana1@test.local');
    const second = await linkFor('ana2@test.local');

    clock.advance(60 * MINUTE - 1);
    expect((await reset(first)).status).toBe(204);
    clock.advance(1);
    expect((await reset(second)).body.error.code).toBe('RESET_LINK_INVALID');
  });

  it('[A-08] an unknown link, or one of a deleted account, does not work', async () => {
    const { api, register, mailer, memory } = authApp();
    const { me } = await register();
    const unknown = await api()
      .post('/api/v1/auth/reset-password')
      .send({ token: 'x'.repeat(43), password: 'nueva-clave-1' });
    expect(unknown.body.error).toEqual({ code: 'RESET_LINK_INVALID', message: authMessages.resetLinkInvalid });

    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' });
    const token = linkToken(mailer.lastTo('ana1@test.local')!.text);
    memory.users.find((user) => user.id === BigInt(me.id))!.status = 'DELETED';
    const deleted = await api().post('/api/v1/auth/reset-password').send({ token, password: 'nueva-clave-1' });
    expect(deleted.body.error.code).toBe('RESET_LINK_INVALID');
  });

  it('[A-08] answers the same whether the email exists or not, and sends nothing to an unknown one', async () => {
    const { api, register, mailer } = authApp();
    await register();
    const known = await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' });
    const unknown = await api().post('/api/v1/auth/forgot-password').send({ email: 'nadie@test.local' });

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(mailer.outbox.map((mail) => mail.to)).toEqual(['ana1@test.local']);
  });

  it('sends at most 3 links per account every 15 minutes', async () => {
    const { api, register, mailer } = authApp();
    await register();
    for (let i = 0; i < 5; i++) await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' });

    expect(mailer.outbox).toHaveLength(3);
  });

  it('an old link stops working when a new password is set with another one', async () => {
    const { api, register, mailer } = authApp();
    await register();
    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' });
    const first = linkToken(mailer.outbox[0]!.text);
    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' });
    const second = linkToken(mailer.outbox[1]!.text);

    expect(
      (await api().post('/api/v1/auth/reset-password').send({ token: second, password: 'nueva-clave-1' })).status,
    ).toBe(204);
    expect(
      (await api().post('/api/v1/auth/reset-password').send({ token: first, password: 'nueva-clave-2' })).status,
    ).toBe(400);
  });

  it('keeps answering the same when the mail server fails, and logs it', async () => {
    const { api, register, mailer, logLines } = authApp();
    await register();
    mailer.send = async () => {
      throw new Error('smtp down');
    };

    expect((await api().post('/api/v1/auth/forgot-password').send({ email: 'ana1@test.local' })).status).toBe(204);
    expect(logLines.find((line) => line.msg === 'password reset mail failed')).toMatchObject({
      level: 50,
      err: { message: 'smtp down' },
    });
  });
});
