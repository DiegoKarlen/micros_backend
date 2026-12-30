import type {
  CompanySessionResponse,
  CreateInvitationRequest,
  Invitation,
  InvitationLinkResponse,
  InvitationList,
  InvitationPreview,
  InvitationRole,
  InvitationStatus,
  ListInvitationsQuery,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import type { Logger } from '../lib/logger';
import type { Mailer } from '../lib/mailer';
import { canInvite } from '../lib/permissions';
import { hashToken, randomToken } from '../lib/tokens';
import { OPEN_COMPANY_STATUSES } from '../repositories/company-access.repository';
import type { CompanyRepository } from '../repositories/company.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { InvitationRecord, InvitationRepository } from '../repositories/invitation.repository';
import type { MemberRepository } from '../repositories/member.repository';
import type { PassengerRepository } from '../repositories/passenger.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { UserRepository } from '../repositories/user.repository';
import type { ChangeLogService } from './change-log.service';
import { toCompanyDto } from './company.service';
import type { ParameterService } from './parameter.service';
import { companyScopeOf, noCompanyAccessError, type Access } from './permission.service';
import type { AuthContext, SessionService } from './session.service';
import type { UserService } from './user.service';

/** Vigencia de una invitación si el parámetro no está cargado (RN-02). */
export const DEFAULT_INVITATION_DAYS = 7;
export const INVITATION_DAYS_PARAMETER = 'invitation_valid_days';
const DAY_MS = 24 * 60 * 60 * 1000;

export const invitationMessages = {
  notFound: 'Ese link de invitación no existe. Pedile a quien te invitó que te mande uno nuevo.',
  used: 'Esta invitación ya se usó. Si ya tenés cuenta, ingresá con ella; si no, pedí un link nuevo.',
  expired: 'Esta invitación venció. Pedile a quien te invitó que te mande un link nuevo.',
  canceled: 'Esta invitación se canceló. Pedile a quien te invitó que te mande un link nuevo.',
  roleNotAllowed: 'No podés invitar a alguien con ese rol.',
  passengerInactive: 'Ese pasajero está dado de baja: no se puede invitar a su familia.',
  notPending: 'Solo se puede cancelar una invitación pendiente.',
  notRenewable: 'Esta invitación ya se aceptó o se canceló: no se puede mandar de nuevo.',
} as const;

const ROLE_NAMES: Record<InvitationRole, string> = {
  ADMIN: 'administrador de la empresa',
  DRIVER: 'conductor',
  GUARDIAN: 'responsable',
  AUTHORIZED: 'autorizado',
};

const isFamilyRole = (role: InvitationRole): role is 'GUARDIAN' | 'AUTHORIZED' =>
  role === 'GUARDIAN' || role === 'AUTHORIZED';

/** En qué quedó una invitación (E-08). */
export function statusOf(invitation: InvitationRecord, now: Date): InvitationStatus {
  if (invitation.usedAt) return 'ACCEPTED';
  if (invitation.canceledAt) return 'CANCELED';
  return invitation.expiresAt <= now ? 'EXPIRED' : 'PENDING';
}

const personDto = (person: { id: bigint; firstName: string; lastName: string }) => ({
  ...person,
  id: person.id.toString(),
});

export function toInvitationDto(invitation: InvitationRecord, now: Date): Invitation {
  return {
    id: invitation.id.toString(),
    role: invitation.role,
    name: invitation.name,
    mobilePhone: invitation.mobilePhone,
    email: invitation.email,
    passenger: invitation.passenger ? personDto(invitation.passenger) : null,
    invitedBy: personDto(invitation.inviter),
    status: statusOf(invitation, now),
    expiresAt: invitation.expiresAt.toISOString(),
    usedAt: invitation.usedAt?.toISOString() ?? null,
    canceledAt: invitation.canceledAt?.toISOString() ?? null,
    createdAt: invitation.createdAt.toISOString(),
  };
}

export interface InvitationService {
  /** Invita a alguien: devuelve el link y el texto para WhatsApp, solo a quien invita (A-01, E-06, F-15, RN-03). */
  create(access: Access, input: CreateInvitationRequest): Promise<InvitationLinkResponse>;
  /**
   * La crea dentro de una transacción ya abierta: la usa el alta de un pasajero (E-04). Devuelve
   * cómo entregarla, para llamarlo recién cuando la transacción terminó bien (sale el mail).
   */
  issue(access: Access, input: CreateInvitationRequest, tx: Tx): Promise<() => Promise<InvitationLinkResponse>>;
  /** Las invitaciones de la empresa: pendientes, aceptadas, vencidas o canceladas (E-08). */
  list(access: Access, query: ListInvitationsQuery): Promise<InvitationList>;
  /** Un link nuevo para una pendiente o vencida; el anterior deja de servir (E-08, E-12). */
  resend(access: Access, id: bigint): Promise<InvitationLinkResponse>;
  /** Cancela una pendiente (E-08). */
  cancel(access: Access, id: bigint): Promise<void>;
  /** Lo que se muestra antes de aceptar; sin sesión (A-16, F-01). */
  preview(token: string): Promise<InvitationPreview>;
  /** Acepta con la cuenta de la sesión: vincula, deja la empresa como activa y da tokens nuevos (F-01, A-01). */
  accept(auth: AuthContext, token: string): Promise<CompanySessionResponse>;
  /** Tira el error que corresponde si el link ya no sirve. Para revisarlo antes de crear una cuenta. */
  assertUsable(token: string): Promise<void>;
  /**
   * Acepta dentro de una transacción ya abierta: la usa el registro con invitación, para que la
   * cuenta y el vínculo se creen juntos (doc 8, POST /auth/register).
   */
  redeem(userId: bigint, token: string, tx: Tx): Promise<void>;
}

export function createInvitationService(deps: {
  invitations: InvitationRepository;
  passengers: PassengerRepository;
  familyMembers: FamilyMemberRepository;
  members: MemberRepository;
  companies: CompanyRepository;
  users: UserRepository;
  transactions: Transactions;
  parameters: ParameterService;
  changeLog: ChangeLogService;
  sessions: SessionService;
  userService: UserService;
  mailer: Mailer;
  logger: Logger;
  clock: Clock;
  invitationUrl: string;
}): InvitationService {
  const { invitations, passengers, familyMembers, members, companies, users, transactions } = deps;
  const { parameters, changeLog, sessions, userService, mailer, logger, clock } = deps;

  const validDays = () => parameters.getNonNegativeInteger(INVITATION_DAYS_PARAMETER, DEFAULT_INVITATION_DAYS);
  const linkOf = (token: string) => `${deps.invitationUrl}?token=${encodeURIComponent(token)}`;

  /** Si quien pide es administrador (o el del sistema que entró, P-12), ve y maneja todas las de la empresa. */
  const isAdmin = (access: Access) => access.roles.has('ADMIN');

  async function find(access: Access, id: bigint): Promise<InvitationRecord> {
    const invitation = await invitations.findById(companyScopeOf(access), id);
    // De otra empresa, o de otro responsable: no existe para él (RN-08).
    if (!invitation || (!isAdmin(access) && invitation.invitedBy !== access.userId)) throw notFound();
    return invitation;
  }

  /** El link, el texto para WhatsApp y, si hay email, el mail (E-06). */
  async function deliver(
    scope: CompanyScope,
    invitation: InvitationRecord,
    token: string,
    days: number,
  ): Promise<InvitationLinkResponse> {
    // La invitación es de la empresa activa: la empresa existe.
    const company = (await companies.findCurrent(scope))!;
    const link = linkOf(token);
    const passenger = invitation.passenger ? ` de ${invitation.passenger.firstName}` : '';
    const invite = `${invitation.inviter.firstName} te invita a sumarte a ${company.name} en MICROS como ${ROLE_NAMES[invitation.role]}${passenger}.`;
    const whatsappText = [
      `Hola, ${invitation.name}. ${invite}`,
      `Para aceptar, entrá a este link (sirve una vez y vence en ${days} ${days === 1 ? 'día' : 'días'}):`,
      link,
    ].join('\n');
    if (invitation.email) {
      try {
        await mailer.send({
          to: invitation.email,
          subject: `Te invitaron a ${company.name}`,
          text: whatsappText,
        });
      } catch (error) {
        // El link igual se puede mandar por WhatsApp: un mail que falla no hace fallar la invitación.
        logger.error({ err: error }, 'invitation mail failed');
      }
    }
    return { invitation: toInvitationDto(invitation, clock()), link, whatsappText };
  }

  /** El error de un link que ya no sirve (F-01: dice qué pasó y cómo pedir uno nuevo). */
  function unusable(status: InvitationStatus): AppError | null {
    if (status === 'ACCEPTED') return new AppError(409, 'INVITATION_USED', invitationMessages.used);
    if (status === 'CANCELED') return new AppError(409, 'INVITATION_CANCELED', invitationMessages.canceled);
    if (status === 'EXPIRED') return new AppError(409, 'INVITATION_EXPIRED', invitationMessages.expired);
    return null;
  }

  async function usable(token: string, tx?: Tx) {
    const invitation = await invitations.findByTokenHash(hashToken(token), tx);
    if (!invitation) throw new AppError(404, 'INVITATION_NOT_FOUND', invitationMessages.notFound);
    const error = unusable(statusOf(invitation, clock()));
    if (error) throw error;
    // Una empresa suspendida o de baja no suma gente (RN-05): 404, con su código (D-45).
    if (!OPEN_COMPANY_STATUSES.includes(invitation.company.status)) throw noCompanyAccessError(true);
    return invitation;
  }

  async function redeem(userId: bigint, token: string, tx: Tx): Promise<InvitationRecord> {
    const invitation = await usable(token, tx);
    const scope = { companyId: invitation.companyId };
    const now = clock();
    // Atómico: si otro pedido la usó recién, no se usa dos veces (RN-02).
    if (!(await invitations.markUsed(invitation.id, userId, now, tx))) {
      throw new AppError(409, 'INVITATION_USED', invitationMessages.used);
    }

    let link: { entity: string; entityId: bigint; action: 'CREATE' | 'UPDATE'; after: Record<string, unknown> };
    if (isFamilyRole(invitation.role)) {
      // Familia: queda vinculado al pasajero de la invitación (F-01). Un responsable que ya lo era
      // no pasa a autorizado por aceptar otra invitación.
      const previous = await familyMembers.find(scope, userId, invitation.passengerId!, tx);
      const type = previous?.active && previous.type === 'GUARDIAN' ? 'GUARDIAN' : invitation.role;
      const id = await familyMembers.activate(
        scope,
        { userId, passengerId: invitation.passengerId!, type, invitedBy: invitation.invitedBy },
        now,
        tx,
      );
      link = {
        entity: 'family_member',
        entityId: id,
        action: previous ? 'UPDATE' : 'CREATE',
        after: { type, passengerId: invitation.passengerId, active: true },
      };
    } else {
      const role = invitation.role as 'ADMIN' | 'DRIVER';
      const { member, previousStatus } = await members.activateRole(scope, userId, role, now, tx);
      link = {
        entity: 'company_member',
        entityId: member.id,
        action: previousStatus ? 'UPDATE' : 'CREATE',
        after: { role, status: 'ACTIVE' },
      };
    }
    // Pasa a trabajar con esa empresa (A-04).
    await users.setActiveCompany(userId, invitation.companyId, tx);

    // La aceptación y el vínculo quedan en el registro de cambios (RN-71).
    await changeLog.record(
      {
        companyId: invitation.companyId,
        userId,
        entity: 'invitation',
        entityId: invitation.id,
        passengerId: invitation.passengerId,
        action: 'UPDATE',
        before: { status: 'PENDING' },
        after: { status: 'ACCEPTED', usedBy: userId },
      },
      tx,
    );
    await changeLog.record(
      {
        companyId: invitation.companyId,
        userId,
        entity: link.entity,
        entityId: link.entityId,
        passengerId: invitation.passengerId,
        action: link.action,
        after: { ...link.after, invitationId: invitation.id },
      },
      tx,
    );
    return invitation;
  }

  async function issue(access: Access, input: CreateInvitationRequest, tx: Tx) {
    const scope = companyScopeOf(access);
    const passengerId = input.passengerId ? BigInt(input.passengerId) : null;
    const now = clock();
    const days = await validDays();
    const token = randomToken();
    const created = await invitations.create(
      scope,
      {
        role: input.role,
        passengerId,
        name: input.name,
        mobilePhone: input.mobilePhone,
        email: input.email ?? null,
        // Solo se guarda el hash: el token está únicamente en el link (RN-02).
        tokenHash: hashToken(token),
        invitedBy: access.userId,
        expiresAt: new Date(now.getTime() + days * DAY_MS),
      },
      now,
      tx,
    );
    await changeLog.record(
      {
        companyId: scope.companyId,
        userId: access.userId,
        entity: 'invitation',
        entityId: created.id,
        passengerId,
        action: 'CREATE',
        after: { role: created.role, passengerId: created.passengerId, name: created.name },
      },
      tx,
    );
    return () => deliver(scope, created, token, days);
  }

  return {
    issue,

    async create(access, input) {
      const scope = companyScopeOf(access);
      // Quién invita a quién (RN-03): el conductor y el autorizado no llegan acá (A-11).
      if (!canInvite(access.roles, input.role)) {
        throw new AppError(403, 'FORBIDDEN', invitationMessages.roleNotAllowed);
      }
      if (input.passengerId) {
        const passengerId = BigInt(input.passengerId);
        const passenger = await passengers.findById(scope, passengerId);
        // Un pasajero de otra empresa, o que no es su hijo, no existe para él (RN-08, RN-03).
        if (!passenger) throw notFound();
        if (!isAdmin(access) && !(await familyMembers.isActiveGuardian(scope, access.userId, passengerId))) {
          throw notFound();
        }
        if (passenger.status === 'INACTIVE') {
          throw new AppError(409, 'PASSENGER_INACTIVE', invitationMessages.passengerInactive);
        }
      }

      const deliverIt = await transactions.run((tx) => issue(access, input, tx));
      return deliverIt();
    },

    async list(access, query) {
      const now = clock();
      const { data, total } = await invitations.list(companyScopeOf(access), query, now);
      return { data: data.map((invitation) => toInvitationDto(invitation, now)), total, validDays: await validDays() };
    },

    async resend(access, id) {
      const scope = companyScopeOf(access);
      const invitation = await find(access, id);
      const status = statusOf(invitation, clock());
      if (status === 'ACCEPTED' || status === 'CANCELED') {
        throw new AppError(409, 'INVITATION_NOT_RENEWABLE', invitationMessages.notRenewable);
      }
      const now = clock();
      const days = await validDays();
      const token = randomToken();
      const renewed = await transactions.run(async (tx) => {
        const updated = await invitations.renew(
          scope,
          id,
          hashToken(token),
          new Date(now.getTime() + days * DAY_MS),
          tx,
        );
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'invitation',
            entityId: id,
            passengerId: invitation.passengerId,
            action: 'UPDATE',
            before: { status, expiresAt: invitation.expiresAt },
            after: { status: 'PENDING', expiresAt: updated.expiresAt },
          },
          tx,
        );
        return updated;
      });
      return deliver(scope, renewed, token, days);
    },

    async cancel(access, id) {
      const scope = companyScopeOf(access);
      const invitation = await find(access, id);
      if (statusOf(invitation, clock()) !== 'PENDING') {
        throw new AppError(409, 'INVITATION_NOT_PENDING', invitationMessages.notPending);
      }
      await transactions.run(async (tx) => {
        await invitations.cancel(scope, id, clock(), tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'invitation',
            entityId: id,
            passengerId: invitation.passengerId,
            action: 'DEACTIVATE',
            before: { status: 'PENDING' },
            after: { status: 'CANCELED' },
          },
          tx,
        );
      });
    },

    async preview(token) {
      const invitation = await invitations.findByTokenHash(hashToken(token));
      if (!invitation) throw new AppError(404, 'INVITATION_NOT_FOUND', invitationMessages.notFound);
      return {
        company: invitation.company,
        role: invitation.role,
        name: invitation.name,
        invitedBy: { firstName: invitation.inviter.firstName, lastName: invitation.inviter.lastName },
        passenger: invitation.passenger
          ? { firstName: invitation.passenger.firstName, lastName: invitation.passenger.lastName }
          : null,
        status: statusOf(invitation, clock()),
        expiresAt: invitation.expiresAt.toISOString(),
      };
    },

    async accept(auth, token) {
      const invitation = await transactions.run((tx) => redeem(auth.userId, token, tx));
      // Recién se vinculó a esa empresa: existe.
      const company = (await companies.findById(invitation.companyId))!;
      const tokens = await sessions.switchCompany(auth, invitation.companyId);
      return { tokens, me: await userService.getMe(auth.userId), company: toCompanyDto(company) };
    },

    async assertUsable(token) {
      await usable(token);
    },

    async redeem(userId, token, tx) {
      await redeem(userId, token, tx);
    },
  };
}
