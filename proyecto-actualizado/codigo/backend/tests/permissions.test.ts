import { describe, expect, it } from 'vitest';
import { ACTIONS, can, PERMISSIONS, ROLES, type Action, type Role } from '../src/lib/permissions';
import { routeDocs } from '../src/routes';
import { companyWorld } from './helpers/companies';

/**
 * Cada endpoint con su acción y quién lo puede usar según la columna «Quién» del doc 8.
 * Si se suma una acción a la matriz, tiene que aparecer acá (RNF-18).
 */
const ENDPOINTS: {
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string;
  action: Action;
  doc8: Role[];
  body?: object;
  /** El service lo rechaza aunque la matriz lo deje, por una regla propia. */
  refusedFor?: Role;
}[] = [
  { method: 'get', path: '/companies/current', action: 'company.read', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'patch', path: '/companies/current', action: 'company.update', doc8: ['ADMIN'], body: { name: 'Sur' } },
  { method: 'get', path: '/members', action: 'member.list', doc8: ['ADMIN'] },
  { method: 'get', path: '/members/:member', action: 'member.read', doc8: ['ADMIN'] },
  {
    method: 'patch',
    path: '/members/:member',
    action: 'member.update',
    doc8: ['ADMIN'],
    body: { status: 'ACTIVE' },
  },
  { method: 'delete', path: '/members/:member', action: 'member.deactivate', doc8: ['ADMIN'] },
  // El administrador del sistema que entró no se suma como conductor de la empresa (member.service).
  {
    method: 'post',
    path: '/members/drive-myself',
    action: 'member.driveMyself',
    doc8: ['ADMIN'],
    refusedFor: 'SYSTEM_ADMIN',
  },
  { method: 'post', path: '/admin/companies/:company/enter', action: 'admin.company.enter', doc8: ['SYSTEM_ADMIN'] },
];

describe('matriz de permisos (A-11)', () => {
  it('[A-11] the matrix says the same as the «Quién» column of doc 8, for every action', () => {
    expect(ENDPOINTS.map((endpoint) => endpoint.action).sort()).toEqual([...ACTIONS].sort());
    for (const endpoint of ENDPOINTS) {
      // El administrador del sistema que entra a una empresa la usa como su administrador (P-12).
      const expected = new Set(endpoint.doc8);
      if (PERMISSIONS[endpoint.action].scope === 'company') expected.delete('SYSTEM_ADMIN');
      expect(new Set(PERMISSIONS[endpoint.action].roles), endpoint.action).toEqual(expected);
    }
  });

  it('[A-02] [A-11] every role against every endpoint: the server validates role and active company', async () => {
    const world = companyWorld();
    const { api, bearer, memberId } = world;
    // Un conductor de la empresa al que apuntan los endpoints /members/:id (otro, para no tocar al que pide).
    const target = await world.userWith(['DRIVER']);
    const tokens: Record<Role, string> = {
      SYSTEM_ADMIN: (await world.systemAdmin()).token,
      ADMIN: (await world.userWith(['ADMIN'])).token,
      DRIVER: (await world.userWith(['DRIVER'])).token,
      GUARDIAN: (await world.userWith(['GUARDIAN'])).token,
      AUTHORIZED: (await world.userWith(['AUTHORIZED'])).token,
    };

    const results: string[] = [];
    for (const endpoint of ENDPOINTS) {
      for (const role of ROLES) {
        const path = endpoint.path
          .replace(':member', memberId(target.userId, 'DRIVER').toString())
          .replace(':company', world.company.id.toString());
        const client = api();
        const response = await client[endpoint.method](`/api/v1${path}`)
          .set(bearer(tokens[role]))
          .send(endpoint.body ?? {});
        // El administrador del sistema que entró a la empresa cuenta como su administrador.
        const roles: Role[] = role === 'SYSTEM_ADMIN' ? ['SYSTEM_ADMIN', 'ADMIN'] : [role];
        const allowed = can(roles, endpoint.action) && endpoint.refusedFor !== role;
        const ok = allowed ? response.status < 400 : response.status === 403;
        if (!ok)
          results.push(`${role} ${endpoint.method} ${path}: ${response.status} ${JSON.stringify(response.body)}`);
        if (!allowed) expect(response.body.error.code).toBe('FORBIDDEN');
      }
    }
    expect(results).toEqual([]);
  });

  it('every endpoint of the matrix is in the API documentation, with the lock', () => {
    for (const endpoint of ENDPOINTS) {
      const path = endpoint.path.replace(':member', '{id}').replace(':company', '{id}');
      expect(
        routeDocs.find((doc) => doc.path === path && doc.method === endpoint.method),
        path,
      ).toMatchObject({
        auth: true,
      });
    }
  });

  it('[A-11] without a session, every endpoint asks to log in', async () => {
    const { api } = companyWorld();
    for (const endpoint of ENDPOINTS) {
      const path = endpoint.path.replace(':member', '1').replace(':company', '1');
      const client = api();
      const response = await client[endpoint.method](`/api/v1${path}`).send(endpoint.body ?? {});
      expect(response.status, path).toBe(401);
    }
  });

  it('[A-11] a company action without an active company asks to choose one', async () => {
    const world = companyWorld();
    // Sin ninguna empresa todavía: no hay empresa activa en el token.
    const { token } = await world.userWith([]);
    const response = await world.api().get('/api/v1/companies/current').set(world.bearer(token));
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('COMPANY_REQUIRED');
  });
});
