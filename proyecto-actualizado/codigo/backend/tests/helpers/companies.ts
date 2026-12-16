import type { CompanyRole } from '@micros/shared';
import { authApp } from './auth';

/**
 * Dos empresas («Transportes Sur» y «Otra empresa») y una forma rápida de tener usuarios con roles
 * en ellas, ya logueados: con una sola empresa, la empresa activa se elige sola (A-04).
 */
export function companyWorld() {
  const context = authApp();
  const { memory, register, login, api, bearer } = context;
  const company = memory.createCompany({ name: 'Transportes Sur' });
  const other = memory.createCompany({ name: 'Otra empresa' });
  let next = 100;

  async function userWith(roles: CompanyRole[], companyId: bigint = company.id) {
    const n = next++;
    const { me } = await register(n);
    const userId = BigInt(me.id);
    if (roles.length > 0) memory.addCompany(userId, { id: companyId, roles });
    const { tokens } = (await login(`ana${n}@test.local`)).body;
    return {
      userId,
      email: `ana${n}@test.local`,
      token: tokens.accessToken as string,
      refreshToken: tokens.refreshToken as string,
    };
  }

  /** Un administrador del sistema que entró a la empresa (P-12). */
  async function systemAdmin(companyId: bigint = company.id) {
    const user = await userWith([]);
    memory.makeSystemAdmin(user.userId);
    const entered = await api().post(`/api/v1/admin/companies/${companyId}/enter`).set(bearer(user.token));
    if (entered.status !== 200) throw new Error(`enter failed: ${JSON.stringify(entered.body)}`);
    return { ...user, token: entered.body.tokens.accessToken as string };
  }

  /** El id de la fila de company_member de ese usuario y rol. */
  const memberId = (userId: bigint, role: 'ADMIN' | 'DRIVER', companyId: bigint = company.id) =>
    memory.members.find((m) => m.userId === userId && m.role === role && m.companyId === companyId)!.id;

  return { ...context, company, other, userWith, systemAdmin, memberId };
}
