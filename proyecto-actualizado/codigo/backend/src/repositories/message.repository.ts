import type { MessageScope } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

interface Person {
  id: bigint;
  firstName: string;
  lastName: string;
}

export interface MessageRecord {
  id: bigint;
  scope: MessageScope;
  routeId: bigint | null;
  destinationId: bigint | null;
  passengerId: bigint | null;
  replyToId: bigint | null;
  text: string;
  createdAt: Date;
  author: Person;
  recipients: { user: Person; readAt: Date | null }[];
}

export interface NewMessage {
  authorId: bigint;
  scope: MessageScope;
  routeId: bigint | null;
  destinationId: bigint | null;
  passengerId: bigint | null;
  replyToId: bigint | null;
  text: string;
  recipientIds: bigint[];
  createdAt: Date;
}

/** De qué pasajeros activos son las familias que reciben (N-10, N-11, N-17). Sin filtro: todos. */
export interface FamilyFilter {
  /** Con una asignación vigente a ese recorrido el día `today` (AAAA-MM-DD). */
  routeId?: bigint;
  /** El destino de su ficha o de algún día de su plan semanal. */
  destinationId?: bigint;
  passengerId?: bigint;
  /** Solo los responsables, sin los autorizados (N-11). */
  guardiansOnly?: boolean;
}

/** MessageRepository (doc 8, módulo 15): los mensajes, a quién les llegaron y si lo leyeron (N-19). */
export interface MessageRepository {
  /** Las personas activas de la familia de esos pasajeros, sin repetir. */
  families(scope: CompanyScope, filter: FamilyFilter, today: string): Promise<bigint[]>;
  /** Los administradores activos de la empresa (F-18). */
  admins(scope: CompanyScope): Promise<bigint[]>;
  create(scope: CompanyScope, message: NewMessage, tx?: Tx): Promise<MessageRecord>;
  /**
   * Lo mismo, con el `clientId` del celular (V-19, V-13): `'TAKEN'` si ya hay un mensaje con ese
   * `clientId` (el mismo envío repetido, o dos a la vez).
   */
  createOnce(scope: CompanyScope, message: NewMessage & { clientId: string }): Promise<MessageRecord | 'TAKEN'>;
  /** El mensaje de esa persona con ese `clientId`, o null (V-13). */
  findByClientId(scope: CompanyScope, authorId: bigint, clientId: string): Promise<MessageRecord | null>;
  /** Los que mandó o recibió esa persona, del más nuevo al más viejo. */
  list(scope: CompanyScope, userId: bigint, page: { before?: bigint; limit: number }): Promise<MessageRecord[]>;
  find(scope: CompanyScope, id: bigint): Promise<MessageRecord | null>;
  /** Las respuestas a un mensaje, de la más vieja a la más nueva. */
  replies(scope: CompanyScope, id: bigint): Promise<MessageRecord[]>;
  /** Lo marca leído, si le llegó a esa persona y no lo había leído. False si no le llegó. */
  markRead(scope: CompanyScope, id: bigint, userId: bigint, now: Date): Promise<boolean>;
}

const person = { select: { id: true, firstName: true, lastName: true } } as const;
const select = {
  id: true,
  scope: true,
  routeId: true,
  destinationId: true,
  passengerId: true,
  replyToId: true,
  text: true,
  createdAt: true,
  author: person,
  messageRecipients: { select: { user: person, readAt: true }, orderBy: { userId: 'asc' } },
} as const;

type Row = Omit<MessageRecord, 'recipients'> & { messageRecipients: MessageRecord['recipients'] };
const toRecord = ({ messageRecipients, ...row }: Row): MessageRecord => ({ ...row, recipients: messageRecipients });

export function createMessageRepository(prisma: PrismaClient): MessageRepository {
  async function create(
    scope: CompanyScope,
    { recipientIds, ...message }: NewMessage & { clientId?: string },
    tx?: Tx,
  ) {
    const row = await dbOf(prisma, tx).message.create({
      data: companyData(scope, {
        ...message,
        messageRecipients: { create: recipientIds.map((userId) => ({ userId })) },
      }),
      select,
    });
    return toRecord(row);
  }

  return {
    async families(scope, { routeId, destinationId, passengerId, guardiansOnly }, day) {
      const today = new Date(day);
      const rows = await prisma.familyMember.findMany({
        where: {
          deactivatedAt: null,
          ...(guardiansOnly && { type: 'GUARDIAN' as const }),
          user: { status: 'ACTIVE' as const },
          passenger: companyWhere(scope, {
            deactivatedAt: null,
            ...(passengerId !== undefined && { id: passengerId }),
            ...(routeId !== undefined && {
              routeAssignments: {
                some: {
                  routeId,
                  deactivatedAt: null,
                  OR: [{ startDate: null }, { startDate: { lte: today } }],
                  AND: [{ OR: [{ endDate: null }, { endDate: { gte: today } }] }],
                },
              },
            }),
            ...(destinationId !== undefined && {
              OR: [{ destinationId }, { weeklyPlans: { some: { destinationId } } }],
            }),
          }),
        },
        select: { userId: true },
        distinct: ['userId'],
        orderBy: { userId: 'asc' },
      });
      return rows.map((row) => row.userId);
    },

    async admins(scope) {
      const rows = await prisma.companyMember.findMany({
        where: companyWhere(scope, {
          role: 'ADMIN' as const,
          status: 'ACTIVE' as const,
          user: { status: 'ACTIVE' as const },
        }),
        select: { userId: true },
        orderBy: { userId: 'asc' },
      });
      return rows.map((row) => row.userId);
    },

    create,

    async createOnce(scope, message) {
      try {
        return await create(scope, message);
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return 'TAKEN';
        throw error;
      }
    },

    async findByClientId(scope, authorId, clientId) {
      const row = await prisma.message.findFirst({ where: companyWhere(scope, { authorId, clientId }), select });
      return row && toRecord(row);
    },

    async list(scope, userId, { before, limit }) {
      const rows = await prisma.message.findMany({
        where: companyWhere(scope, {
          OR: [{ authorId: userId }, { messageRecipients: { some: { userId } } }],
          ...(before !== undefined && { id: { lt: before } }),
        }),
        select,
        orderBy: { id: 'desc' },
        take: limit,
      });
      return rows.map(toRecord);
    },

    async find(scope, id) {
      const row = await prisma.message.findFirst({ where: companyWhere(scope, { id }), select });
      return row && toRecord(row);
    },

    async replies(scope, id) {
      const rows = await prisma.message.findMany({
        where: companyWhere(scope, { replyToId: id }),
        select,
        orderBy: { id: 'asc' },
      });
      return rows.map(toRecord);
    },

    async markRead(scope, id, userId, now) {
      const found = await prisma.messageRecipient.count({
        where: { messageId: id, userId, message: companyWhere(scope) },
      });
      if (found === 0) return false;
      await prisma.messageRecipient.updateMany({
        where: { messageId: id, userId, readAt: null },
        data: { readAt: now },
      });
      return true;
    },
  };
}
