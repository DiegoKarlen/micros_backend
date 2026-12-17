import { describe, expect, it } from 'vitest';
import { meResponseSchema } from '@micros/shared';
import { userMessages } from '../src/services/user.service';
import { authApp, newUser, PASSWORD } from './helpers/auth';

describe('mi cuenta (A-09)', () => {
  it('[A-09] shows my data, my companies and the active company', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const response = await api().get('/api/v1/me').set(bearer(tokens.accessToken));

    expect(response.status).toBe(200);
    expect(meResponseSchema.parse(response.body)).toMatchObject({
      email: 'ana1@test.local',
      firstName: 'Ana',
      lastName: 'Pérez',
      phone: '+598 99 123 456',
      isSystemAdmin: false,
      activeCompanyId: null,
      companies: [],
    });
  });

  it('[A-09] edits first name, last name and phone, but not the email', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const response = await api()
      .patch('/api/v1/me')
      .set(bearer(tokens.accessToken))
      .send({ firstName: 'Ana María', lastName: 'Gómez', phone: '099 111 222', email: 'otro@test.local' });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      firstName: 'Ana María',
      lastName: 'Gómez',
      phone: '099 111 222',
      email: 'ana1@test.local',
    });
  });

  it('[A-09] asks for at least one field to change', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const response = await api().patch('/api/v1/me').set(bearer(tokens.accessToken)).send({});

    expect(response.status).toBe(400);
    expect(response.body.error.fields).toEqual({ _: 'Mandá al menos un dato para cambiar.' });
  });

  it('[A-09] changing the password closes the other sessions and keeps the current one', async () => {
    const { api, register, login, bearer } = authApp();
    const { tokens } = await register();
    const other = (await login('ana1@test.local')).body.tokens;

    const response = await api()
      .put('/api/v1/me/password')
      .set(bearer(tokens.accessToken))
      .send({ currentPassword: PASSWORD, newPassword: 'nueva-clave-1' });
    expect(response.status).toBe(204);

    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(200);
    expect((await api().get('/api/v1/me').set(bearer(other.accessToken))).status).toBe(401);
    expect((await login('ana1@test.local', 'nueva-clave-1')).status).toBe(200);
  });

  it('[A-09] asks for the current password and says when it is wrong', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const missing = await api()
      .put('/api/v1/me/password')
      .set(bearer(tokens.accessToken))
      .send({ newPassword: 'nueva-clave-1' });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: userMessages.currentPasswordRequired,
      fields: { currentPassword: userMessages.currentPasswordRequired },
    });

    const wrong = await api()
      .put('/api/v1/me/password')
      .set(bearer(tokens.accessToken))
      .send({ currentPassword: 'mal', newPassword: 'nueva-clave-1' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toEqual({
      code: 'WRONG_PASSWORD',
      message: userMessages.wrongPassword,
      fields: { currentPassword: userMessages.wrongPassword },
    });
  });

  it('[A-09] lets an account without a password (Google) set one without the current one', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens, me } = await register();
    memory.users.find((user) => user.id === BigInt(me.id))!.passwordHash = null;
    // La app sabe que no tiene contraseña: no le pide la actual.
    const mine = await api().get('/api/v1/me').set(bearer(tokens.accessToken));
    expect(mine.body.hasPassword).toBe(false);

    const response = await api()
      .put('/api/v1/me/password')
      .set(bearer(tokens.accessToken))
      .send({ newPassword: 'nueva-clave-1' });
    expect(response.status).toBe(204);
  });
});

describe('borrar la cuenta (A-10, RN-07)', () => {
  it('[A-10] deletes the account logically: it cannot log in and its email is free again', async () => {
    const { api, register, login, memory, bearer } = authApp();
    const { tokens, me } = await register();

    const response = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(204);

    const user = memory.users.find((candidate) => candidate.id === BigInt(me.id))!;
    expect(user).toMatchObject({ status: 'DELETED', email: null, deletedEmail: 'ana1@test.local' });
    expect((await login('ana1@test.local')).status).toBe(401);
    expect((await api().get('/api/v1/me').set(bearer(tokens.accessToken))).status).toBe(401);

    const again = await api().post('/api/v1/auth/register').send(newUser());
    expect(again.status).toBe(201);
    expect(again.body.me.id).not.toBe(me.id);
  });

  it('[A-10] asks for the password to confirm', async () => {
    const { api, register, bearer } = authApp();
    const { tokens } = await register();
    const missing = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({});
    expect(missing.body.error.fields).toEqual({ password: userMessages.passwordRequired });

    const wrong = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({ password: 'mal' });
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
  });

  it('[RN-07] the system administrator cannot delete the account', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens, me } = await register();
    memory.makeSystemAdmin(BigInt(me.id));

    const response = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'SYSTEM_ADMIN', message: userMessages.systemAdmin });
  });

  it('[A-10] [RN-07] the only administrator of a company, even a suspended one, cannot delete the account', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens, me } = await register();
    memory.addCompany(BigInt(me.id), { status: 'SUSPENDED', roles: ['ADMIN'] });

    const response = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'ONLY_ADMIN', message: userMessages.onlyAdmin });
  });

  it('[A-10] someone with a trip in progress cannot delete the account, and is told why', async () => {
    const { api, register, memory, bearer } = authApp();
    const { tokens, me } = await register();
    memory.setTripInProgress(BigInt(me.id));

    const response = await api().delete('/api/v1/me').set(bearer(tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({ code: 'TRIP_IN_PROGRESS', message: userMessages.tripInProgress });
  });
});
