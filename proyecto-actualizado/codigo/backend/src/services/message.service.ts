import type {
  Message,
  MessageDetail,
  MessageList,
  MessageListQuery,
  ReplyMessageRequest,
  SendMessageRequest,
} from '@micros/shared';
import { AppError, notFound } from '../lib/errors';
import type { DestinationRepository } from '../repositories/destination.repository';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { FamilyFilter, MessageRecord, MessageRepository } from '../repositories/message.repository';
import type { PassengerRepository } from '../repositories/passenger.repository';
import { isAdmin } from './family-access';
import type { NotificationService } from './notification.service';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteEditor } from './route-editor';

export const messageTexts = {
  onlyOwnRoutes: 'Podés mandar mensajes solo a las familias de tus recorridos.',
  onlyToCompany: 'Podés escribirle solo a la empresa, sobre uno de tus hijos.',
  onlyFamilies: 'A la empresa le escriben las familias. Elegí a qué familias mandarlo.',
  noRecipients: 'Este mensaje no le llega a nadie todavía.',
  clientIdTaken: 'Ese identificador ya lo usa otro mensaje. Mandalo de nuevo.',
  newTitle: (name: string) => `Mensaje de ${name}`,
  replyTitle: (name: string) => `Respuesta de ${name}`,
};

/** El largo del cuerpo de un aviso. */
const BODY_MAX = 500;

/**
 * MessageService (doc 8, módulo 15). Quién manda a quién (RN-55): la empresa a todas las familias, a
 * las de un recorrido, a las de un destino o a los responsables de un pasajero; el conductor, a las de
 * sus recorridos; un responsable, a la empresa sobre su hijo (F-18). Cada mensaje llega como aviso
 * (N-10). Una respuesta va solo a quien escribió el mensaje (N-13, RN-54). Nada se borra (N-20).
 */
export interface MessageService {
  /**
   * Con `clientId` (el celular del conductor sin señal, V-19, V-13), el mismo envío repetido devuelve el
   * mensaje que ya se mandó, sin mandarlo otra vez (`created: false`).
   */
  send(access: Access, input: SendMessageRequest): Promise<{ message: Message; created: boolean }>;
  reply(access: Access, id: bigint, input: ReplyMessageRequest): Promise<Message>;
  list(access: Access, query: MessageListQuery): Promise<MessageList>;
  get(access: Access, id: bigint): Promise<MessageDetail>;
  markRead(access: Access, id: bigint): Promise<void>;
}

const name = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;
const idOrNull = (id: bigint | null) => id?.toString() ?? null;

function toDto(message: MessageRecord, userId: bigint): Message {
  const sent = message.author.id === userId;
  const mine = message.recipients.find((one) => one.user.id === userId);
  return {
    id: message.id.toString(),
    scope: message.scope,
    routeId: idOrNull(message.routeId),
    destinationId: idOrNull(message.destinationId),
    passengerId: idOrNull(message.passengerId),
    replyToId: idOrNull(message.replyToId),
    text: message.text,
    author: { ...message.author, id: message.author.id.toString() },
    sent,
    readAt: mine?.readAt?.toISOString() ?? null,
    recipientCount: sent ? message.recipients.length : null,
    readCount: sent ? message.recipients.filter((one) => one.readAt !== null).length : null,
    createdAt: message.createdAt.toISOString(),
  };
}

export function createMessageService(deps: {
  messages: MessageRepository;
  passengers: PassengerRepository;
  destinations: DestinationRepository;
  familyMembers: FamilyMemberRepository;
  routeEditor: RouteEditor;
  notifications: NotificationService;
  clock: () => Date;
}): MessageService {
  const { messages, passengers, destinations, familyMembers, routeEditor, notifications, clock } = deps;

  /** A quién le llega y qué queda guardado del alcance. */
  async function audienceOf(access: Access, input: SendMessageRequest) {
    const scope = companyScopeOf(access);
    const family = async (filter: FamilyFilter) => messages.families(scope, filter, await routeEditor.todayIn(scope));
    if (input.scope === 'COMPANY') {
      const passengerId = BigInt(input.passengerId);
      if (!(await familyMembers.isActiveGuardian(scope, access.userId, passengerId))) throw notFound();
      return { passengerId, recipientIds: await messages.admins(scope) };
    }
    if (input.scope === 'ROUTE') {
      // El conductor ve solo sus recorridos: uno ajeno no existe para él.
      const route = await routeEditor.find(access, BigInt(input.routeId));
      return { routeId: route.id, recipientIds: await family({ routeId: route.id }) };
    }
    if (!isAdmin(access)) throw new AppError(403, 'FORBIDDEN', messageTexts.onlyOwnRoutes);
    if (input.scope === 'ALL') return { recipientIds: await family({}) };
    if (input.scope === 'DESTINATION') {
      const destination = await destinations.findById(scope, BigInt(input.destinationId));
      if (!destination) throw notFound();
      return { destinationId: destination.id, recipientIds: await family({ destinationId: destination.id }) };
    }
    const passenger = await passengers.findById(scope, BigInt(input.passengerId));
    if (!passenger) throw notFound();
    // A una familia: solo los responsables (N-11).
    return {
      passengerId: passenger.id,
      recipientIds: await family({ passengerId: passenger.id, guardiansOnly: true }),
    };
  }

  async function deliver(access: Access, message: MessageRecord, title: string) {
    await notifications.notify(companyScopeOf(access), {
      type: 'MESSAGE',
      userIds: message.recipients.map((one) => one.user.id),
      title,
      body: message.text.length > BODY_MAX ? `${message.text.slice(0, BODY_MAX - 1)}…` : message.text,
      messageId: message.id,
      passengerId: message.passengerId,
      data: { messageId: message.id.toString() },
    });
  }

  /** Uno que mandó o recibió esa persona; si no, no existe para ella. */
  async function visible(access: Access, id: bigint) {
    const message = await messages.find(companyScopeOf(access), id);
    const reaches = message?.recipients.some((one) => one.user.id === access.userId);
    if (!message || (message.author.id !== access.userId && !reaches)) throw notFound();
    return { message, received: reaches === true };
  }

  return {
    async send(access, input) {
      // A la empresa escribe la familia; a las familias, la empresa y el conductor (RN-55).
      const allowed =
        input.scope === 'COMPANY' ? access.roles.has('GUARDIAN') : isAdmin(access) || access.roles.has('DRIVER');
      if (!allowed) {
        throw new AppError(
          403,
          'FORBIDDEN',
          input.scope === 'COMPANY' ? messageTexts.onlyFamilies : messageTexts.onlyToCompany,
        );
      }
      const scope = companyScopeOf(access);
      const clientId = input.clientId ?? null;
      const sent = async () => {
        const found = clientId && (await messages.findByClientId(scope, access.userId, clientId));
        return found ? { message: toDto(found, access.userId), created: false } : null;
      };
      const repeated = await sent();
      if (repeated) return repeated;
      const {
        recipientIds,
        routeId = null,
        destinationId = null,
        passengerId = null,
      } = await audienceOf(access, input);
      const others = recipientIds.filter((userId) => userId !== access.userId);
      if (others.length === 0) throw new AppError(409, 'NO_RECIPIENTS', messageTexts.noRecipients);
      const draft = {
        authorId: access.userId,
        scope: input.scope,
        routeId,
        destinationId,
        passengerId,
        replyToId: null,
        text: input.text,
        recipientIds: others,
        createdAt: clock(),
      };
      const message = clientId
        ? await messages.createOnce(scope, { ...draft, clientId })
        : await messages.create(scope, draft);
      if (message === 'TAKEN') {
        // Dos envíos iguales a la vez: el otro ya lo mandó. Si es de otra persona, el celular arma otro.
        const other = await sent();
        if (other) return other;
        throw new AppError(409, 'CLIENT_ID_TAKEN', messageTexts.clientIdTaken);
      }
      await deliver(access, message, messageTexts.newTitle(name(message.author)));
      return { message: toDto(message, access.userId), created: true };
    },

    async reply(access, id, { text }) {
      const { message, received } = await visible(access, id);
      // Contesta quien lo recibió, y le llega solo a quien lo escribió (N-13, RN-54).
      if (!received) throw notFound();
      const answer = await messages.create(companyScopeOf(access), {
        authorId: access.userId,
        scope: message.scope,
        routeId: message.routeId,
        destinationId: message.destinationId,
        passengerId: message.passengerId,
        replyToId: message.id,
        text,
        recipientIds: [message.author.id],
        createdAt: clock(),
      });
      await deliver(access, answer, messageTexts.replyTitle(name(answer.author)));
      return toDto(answer, access.userId);
    },

    async list(access, { before, limit }) {
      const rows = await messages.list(companyScopeOf(access), access.userId, {
        ...(before !== undefined && { before: BigInt(before) }),
        limit: limit + 1,
      });
      const page = rows.slice(0, limit);
      return {
        data: page.map((row) => toDto(row, access.userId)),
        nextBefore: rows.length > limit ? page.at(-1)!.id.toString() : null,
      };
    },

    async get(access, id) {
      const { message, received } = await visible(access, id);
      const replies = await messages.replies(companyScopeOf(access), id);
      return {
        ...toDto(message, access.userId),
        // Quien lo recibió ve solo sus respuestas (RN-54).
        replies: replies
          .filter((one) => !received || one.author.id === access.userId)
          .map((one) => toDto(one, access.userId)),
        recipients: received
          ? null
          : message.recipients.map(({ user, readAt }) => ({
              userId: user.id.toString(),
              firstName: user.firstName,
              lastName: user.lastName,
              readAt: readAt?.toISOString() ?? null,
            })),
      };
    },

    async markRead(access, id) {
      if (!(await messages.markRead(companyScopeOf(access), id, access.userId, clock()))) throw notFound();
    },
  };
}
