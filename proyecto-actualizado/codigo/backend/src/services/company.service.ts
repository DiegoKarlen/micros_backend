import {
  countryMessages,
  isTimeZoneOf,
  type AdminCompany,
  type AdminCompanyList,
  type AdminCompanyListQuery,
  type Company,
  type CompanySessionResponse,
  type RegisterCompanyRequest,
  type UpdateCompanyRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays, dateInZone } from '../lib/dates';
import { AppError, messages, notFound } from '../lib/errors';
import type {
  CompanyChanges,
  CompanyOverview,
  CompanyRecord,
  CompanyRepository,
} from '../repositories/company.repository';
import type { MemberRepository } from '../repositories/member.repository';
import type { Transactions } from '../repositories/transaction';
import type { UserRepository } from '../repositories/user.repository';
import type { ChangeLogService } from './change-log.service';
import type { ParameterService } from './parameter.service';
import type { UserService } from './user.service';
import { companyScopeOf, type Access } from './permission.service';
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
  /** El administrador del sistema entra a cualquier empresa; queda registrado (P-12, RN-06). */
  enterAsSystemAdmin(access: Access, companyId: bigint): Promise<CompanySessionResponse>;
  /** Todas las empresas, con estado, membresía, pasajeros activos y conductores (P-03). */
  listForSystemAdmin(query: AdminCompanyListQuery): Promise<AdminCompanyList>;
  /** Una empresa, con lo mismo que el listado (P-03). */
  getForSystemAdmin(companyId: bigint): Promise<AdminCompany>;
}

/**
 * Vencida: le debe al sistema un mes cuyo vencimiento ya pasó en su zona horaria. El día del
 * vencimiento todavía está a tiempo (P-03, P-16).
 */
function adminCompanyDto(overview: CompanyOverview, now: Date): AdminCompany {
  const due = overview.oldestUnpaidDueOn;
  // Sin períodos sin pagar, due es null, y «null» queda después de cualquier fecha.
  const overdue = `${due}` < dateInZone(now, overview.company.timeZone);
  return {
    ...toCompanyDto(overview.company),
    activePassengers: overview.activePassengers,
    drivers: overview.drivers,
    membership: overdue ? { standing: 'OVERDUE', overdueSince: due! } : { standing: 'UP_TO_DATE', overdueSince: null },
  };
}

export function toCompanyDto(company: CompanyRecord): Company {
  return { ...company, id: company.id.toString(), createdAt: company.createdAt.toISOString() };
}

export function createCompanyService(deps: {
  companies: CompanyRepository;
  members: MemberRepository;
  users: UserRepository;
  transactions: Transactions;
  parameters: ParameterService;
  changeLog: ChangeLogService;
  sessions: SessionService;
  userService: UserService;
  clock: Clock;
}): CompanyService {
  const { companies, members, users, transactions, parameters, changeLog, sessions, userService, clock } = deps;

  /** Tokens nuevos con esa empresa activa, mis datos y la empresa. */
  async function withCompany(auth: AuthContext, company: CompanyRecord): Promise<CompanySessionResponse> {
    const tokens = await sessions.switchCompany(auth, company.id);
    return { tokens, me: await userService.getMe(auth.userId), company: toCompanyDto(company) };
  }

  async function current(access: Access): Promise<CompanyRecord> {
    // authorize ya comprobó que la empresa activa existe y que tiene vínculo con ella.
    return (await companies.findCurrent(companyScopeOf(access)))!;
  }

  return {
    async register(auth, input) {
      const now = clock();
      const days = await parameters.getNonNegativeInteger(TRIAL_DAYS_PARAMETER, DEFAULT_TRIAL_DAYS);
      // La fecha de alta es la del país de la empresa (RNF-19).
      const today = dateInZone(now, input.timeZone);
      const data = {
        ...input,
        // Con cero días de prueba arranca activa (RN-01, D-27).
        status: days > 0 ? ('TRIAL' as const) : ('ACTIVE' as const),
        // La prueba es gratis; el primer período empieza el primer vencimiento después de esta fecha (D-42).
        trialEndsOn: addDays(today, days),
        // Vence todos los meses el día en que se registró; se guarda para poder cambiarlo (D-42, 16/12).
        billingDay: Number(today.slice(8, 10)),
      };
      const company = await transactions.run(async (tx) => {
        const created = await companies.create(data, now, tx);
        // Quien la registra queda como su primer administrador y con ella como empresa activa (RN-01).
        await members.activateRole({ companyId: created.id }, auth.userId, 'ADMIN', now, tx);
        await users.setActiveCompany(auth.userId, created.id, tx);
        await changeLog.record(
          {
            companyId: created.id,
            userId: auth.userId,
            entity: 'company',
            entityId: created.id,
            action: 'CREATE',
            after: data,
          },
          tx,
        );
        return created;
      });
      return withCompany(auth, company);
    },

    getCurrent: async (access) => toCompanyDto(await current(access)),

    async listForSystemAdmin({ status, membership }) {
      const now = clock();
      const all = (await companies.overviews({ status })).map((one) => adminCompanyDto(one, now));
      return { data: all.filter((one) => membership === undefined || one.membership.standing === membership) };
    },

    async getForSystemAdmin(companyId) {
      const [found] = await companies.overviews({ id: companyId });
      if (!found) throw notFound();
      return adminCompanyDto(found, clock());
    },

    async updateCurrent(access, input) {
      await current(access);
      const scope = companyScopeOf(access);
      // Zod deja solo los campos que vinieron en el body.
      const changes: CompanyChanges = input;
      const keys = Object.keys(changes) as (keyof CompanyChanges)[];
      const pick = (company: CompanyRecord) => Object.fromEntries(keys.map((key) => [key, company[key]]));
      const updated = await transactions.run(async (tx) => {
        const before = (await companies.findCurrent(scope, tx))!;
        // La zona horaria tiene que ser del país, contando lo que ya tenía guardado (P-04).
        const country = changes.country ?? before.country;
        const timeZone = changes.timeZone ?? before.timeZone;
        if ((changes.country || changes.timeZone) && !isTimeZoneOf(country, timeZone)) {
          const message = countryMessages.timeZoneOfCountry;
          throw new AppError(400, 'VALIDATION_ERROR', messages.validation, { timeZone: message });
        }
        const after = await companies.updateCurrent(scope, changes, tx);
        // El antes y el después de lo que cambió (RN-71).
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'company',
            entityId: scope.companyId,
            action: 'UPDATE',
            before: pick(before),
            after: pick(after),
          },
          tx,
        );
        return after;
      });
      return toCompanyDto(updated);
    },

    async enterAsSystemAdmin(access, companyId) {
      const company = await companies.findById(companyId);
      if (!company) throw notFound();
      const auth = { userId: access.userId, sessionId: access.sessionId, activeCompanyId: null };
      await users.setActiveCompany(access.userId, companyId);
      // Cada entrada queda en el registro de cambios de la empresa, con su usuario (P-12, RN-71).
      await changeLog.record({
        companyId,
        userId: access.userId,
        entity: 'company',
        entityId: companyId,
        action: 'ENTER',
        after: { asSystemAdmin: true },
      });
      return withCompany(auth, company);
    },
  };
}
