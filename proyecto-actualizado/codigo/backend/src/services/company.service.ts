import type { Company, CompanySessionResponse, RegisterCompanyRequest, UpdateCompanyRequest } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays, dateInZone } from '../lib/dates';
import { notFound } from '../lib/errors';
import type { ChangeLogRepository } from '../repositories/change-log.repository';
import type { CompanyRecord, CompanyRepository } from '../repositories/company.repository';
import type { MembershipRepository } from '../repositories/membership.repository';
import type { ParameterRepository } from '../repositories/parameter.repository';
import type { UserRepository } from '../repositories/user.repository';
import type { AccountService } from './account.service';
import { companyScopeOf, noCompanyAccessError, type Access } from './permission.service';
import type { AuthContext, SessionService } from './session.service';

/** Días de prueba si el parámetro no está cargado (RN-01, D-27). */
export const DEFAULT_TRIAL_DAYS = 30;
export const TRIAL_DAYS_PARAMETER = 'trial_days';

export interface CompanyService {
  /** Registra una empresa: queda como su administrador y como empresa activa, en prueba (P-01, P-14, RN-01). */
  register(auth: AuthContext, input: RegisterCompanyRequest): Promise<CompanySessionResponse>;
  /** Datos de la empresa activa (E-01). */
  getCurrent(access: Access): Promise<Company>;
  /** Cambia nombre, contacto, país y zona horaria de la empresa activa (E-01). */
  updateCurrent(access: Access, input: UpdateCompanyRequest): Promise<Company>;
  /** Elige la empresa activa entre las suyas y da tokens nuevos (A-04). */
  selectActive(auth: AuthContext, companyId: bigint): Promise<CompanySessionResponse>;
  /** El administrador del sistema entra a cualquier empresa; queda registrado (P-12, RN-06). */
  enterAsSystemAdmin(access: Access, companyId: bigint): Promise<CompanySessionResponse>;
}

export function toCompanyDto(company: CompanyRecord): Company {
  return { ...company, id: company.id.toString(), createdAt: company.createdAt.toISOString() };
}

export function createCompanyService(deps: {
  companies: CompanyRepository;
  memberships: MembershipRepository;
  users: UserRepository;
  parameters: ParameterRepository;
  changeLog: ChangeLogRepository;
  sessions: SessionService;
  accounts: AccountService;
  clock: Clock;
}): CompanyService {
  const { companies, memberships, users, parameters, changeLog, sessions, accounts, clock } = deps;

  async function trialDays(): Promise<number> {
    const stored = await parameters.getValue(TRIAL_DAYS_PARAMETER);
    const value = stored === null || stored.trim() === '' ? NaN : Number(stored);
    return Number.isInteger(value) && value >= 0 ? value : DEFAULT_TRIAL_DAYS;
  }

  /** Tokens nuevos con esa empresa activa, mis datos y la empresa. */
  async function withCompany(auth: AuthContext, company: CompanyRecord): Promise<CompanySessionResponse> {
    const tokens = await sessions.switchCompany(auth, company.id);
    return { tokens, me: await accounts.getMe(auth.userId), company: toCompanyDto(company) };
  }

  async function current(access: Access): Promise<CompanyRecord> {
    const company = await companies.findCurrent(companyScopeOf(access));
    if (!company) throw notFound();
    return company;
  }

  return {
    async register(auth, input) {
      const now = clock();
      const days = await trialDays();
      // La fecha de alta es la del país de la empresa (RNF-19).
      const today = dateInZone(now, input.timeZone);
      const company = await companies.register(
        {
          ...input,
          // Con cero días de prueba arranca activa (RN-01, D-27).
          status: days > 0 ? 'TRIAL' : 'ACTIVE',
          // La prueba es gratis; el primer período empieza el primer vencimiento después de esta fecha (D-42).
          trialEndsOn: addDays(today, days),
          // Vence todos los meses el día en que se registró; se guarda para poder cambiarlo (D-42, 16/12).
          billingDay: Number(today.slice(8, 10)),
        },
        auth.userId,
        now,
      );
      return withCompany(auth, company);
    },

    getCurrent: async (access) => toCompanyDto(await current(access)),

    async updateCurrent(access, input) {
      await current(access);
      const changes = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
      return toCompanyDto(await companies.updateCurrent(companyScopeOf(access), changes, access.userId, clock()));
    },

    async selectActive(auth, companyId) {
      // Solo entre las suyas, vigentes. Una ajena o cerrada responde 404, nunca 403 (RN-08).
      if (!(await memberships.accessibleCompanyIds(auth.userId)).includes(companyId)) {
        const access = await memberships.accessIn(auth.userId, companyId);
        throw noCompanyAccessError(access && access.roles.length > 0 ? 'UNAVAILABLE' : 'NO_LINK');
      }
      const company = await companies.findById(companyId);
      if (!company) throw notFound();
      // La app recuerda la última elegida (A-04).
      await users.setActiveCompany(auth.userId, companyId);
      return withCompany(auth, company);
    },

    async enterAsSystemAdmin(access, companyId) {
      const company = await companies.findById(companyId);
      if (!company) throw notFound();
      const auth = { userId: access.userId, sessionId: access.sessionId, activeCompanyId: null };
      await users.setActiveCompany(access.userId, companyId);
      // Cada entrada queda en el registro de cambios de la empresa, con su usuario (P-12, RN-71).
      await changeLog.record(
        {
          companyId,
          userId: access.userId,
          entity: 'company',
          entityId: companyId,
          action: 'ENTER',
          after: { asSystemAdmin: true },
        },
        clock(),
      );
      return withCompany(auth, company);
    },
  };
}
