import { describe, expect, it } from 'vitest';
import { companyScopeOf, permissionMessages } from '../src/services/permission.service';
import { companyWorld } from './helpers/companies';

/**
 * El PermissionService y el UserService revisan la cuenta en cada pedido, aunque requireAuth ya lo
 * haya hecho: una cuenta borrada entre los dos pasos no pasa. Se prueban llamando al service.
 */
describe('permission service (A-11, RN-05, RN-08)', () => {
  it('[A-10] a deleted account is not authorized, nor gets its data', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    world.memory.users.find((u) => u.id === admin.userId)!.status = 'DELETED';
    const auth = { userId: admin.userId, sessionId: 's', activeCompanyId: world.company.id };

    for (const attempt of [
      world.services.permissions.authorize(auth, 'member.list'),
      world.services.users.getMe(admin.userId),
    ]) {
      await expect(attempt).rejects.toMatchObject({
        status: 401,
        code: 'SESSION_INVALID',
        message: 'Tu sesión ya no es válida. Ingresá de nuevo.',
      });
    }
  });

  it('[RN-08] a company that does not exist answers 404 NOT_FOUND', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const auth = { userId: admin.userId, sessionId: 's', activeCompanyId: 999_999n };
    await expect(world.services.permissions.authorize(auth, 'member.list')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: permissionMessages.noCompanyAccess,
    });
  });

  it('[P-12] a platform action only for the system administrator, who gets no company', async () => {
    const world = companyWorld();
    const admin = await world.userWith(['ADMIN']);
    const auth = { userId: admin.userId, sessionId: 's', activeCompanyId: world.company.id };
    await expect(world.services.permissions.authorize(auth, 'admin.company.enter')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    world.memory.makeSystemAdmin(admin.userId);
    const access = await world.services.permissions.authorize(auth, 'admin.company.enter');
    expect(access).toEqual({
      userId: admin.userId,
      sessionId: 's',
      companyId: null,
      roles: new Set(['SYSTEM_ADMIN']),
      asSystemAdmin: false,
    });
  });

  it('[P-12] in a company, the system administrator counts as its administrator', async () => {
    const world = companyWorld();
    const user = await world.userWith(['DRIVER']);
    world.memory.makeSystemAdmin(user.userId);
    const auth = { userId: user.userId, sessionId: 's', activeCompanyId: world.company.id };
    const access = await world.services.permissions.authorize(auth, 'member.list');
    expect(access).toEqual({
      userId: user.userId,
      sessionId: 's',
      companyId: world.company.id,
      roles: new Set(['DRIVER', 'SYSTEM_ADMIN', 'ADMIN']),
      asSystemAdmin: true,
    });
  });

  it('[P-12] a system administrator who is also an administrator of the company works as one of them', async () => {
    const world = companyWorld();
    const user = await world.userWith(['ADMIN']);
    world.memory.makeSystemAdmin(user.userId);
    const auth = { userId: user.userId, sessionId: 's', activeCompanyId: world.company.id };
    const access = await world.services.permissions.authorize(auth, 'member.list');
    expect(access.asSystemAdmin).toBe(false);
    // Por eso puede usar «Yo manejo», que el administrador del sistema no tiene.
    const drive = await world.api().post('/api/v1/members/drive-myself').set(world.bearer(user.token));
    expect(drive.status).toBe(200);
  });

  it('[A-04] the active company is only written when it changes', async () => {
    const world = companyWorld();
    const user = await world.userWith(['ADMIN']);
    const writes: (bigint | null)[] = [];
    const users = world.memory.repositories.users;
    const original = users.setActiveCompany.bind(users);
    users.setActiveCompany = async (userId, companyId) => {
      writes.push(companyId);
      return original(userId, companyId);
    };
    const stored = world.memory.users.find((u) => u.id === user.userId)!;

    // Ya era la activa: no se vuelve a escribir.
    expect(await world.services.permissions.resolveActiveCompany(stored)).toBe(world.company.id);
    // Sin activa y con una sola empresa, se elige y se guarda.
    expect(await world.services.permissions.resolveActiveCompany({ ...stored, activeCompanyId: null })).toBe(
      world.company.id,
    );
    expect(writes).toEqual([world.company.id]);

    // Sin empresas y sin activa: sigue sin activa, sin escribir nada.
    const alone = await world.userWith([]);
    const lonely = world.memory.users.find((u) => u.id === alone.userId)!;
    writes.length = 0;
    expect(await world.services.permissions.resolveActiveCompany(lonely)).toBeNull();
    expect(writes).toEqual([]);
  });

  it('[RN-08] a company action always needs the active company', () => {
    expect(() =>
      companyScopeOf({ userId: 1n, sessionId: 's', companyId: null, roles: new Set(), asSystemAdmin: false }),
    ).toThrow('company action without an active company');
    expect(
      companyScopeOf({ userId: 1n, sessionId: 's', companyId: 7n, roles: new Set(), asSystemAdmin: false }),
    ).toEqual({ companyId: 7n });
  });
});
