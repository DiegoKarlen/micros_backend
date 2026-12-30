import { z } from 'zod';
import { idSchema } from './companies';

export const MESSAGE_SCOPES = ['ALL', 'ROUTE', 'DESTINATION', 'FAMILY', 'COMPANY'] as const;
export const messageScopeSchema = z.enum(MESSAGE_SCOPES);

const textSchema = z
  .string({ error: 'Escribí el mensaje.' })
  .trim()
  .min(1)
  .max(1000, 'El mensaje puede tener hasta 1000 letras.');

/**
 * Lo arma el celular del conductor cuando manda sin señal (V-19, V-13): si el pedido llega dos veces, el
 * mensaje es uno solo. Opcional para la web.
 */
const clientIdSchema = z.uuid({ error: 'El identificador del mensaje en el celular no es válido.' }).optional();

/**
 * A quién va (RN-55): a todas las familias, a las de un recorrido, a las de un destino, a los
 * responsables de un pasajero, o de la familia a la empresa, sobre un hijo (F-18).
 */
export const sendMessageRequestSchema = z
  .discriminatedUnion(
    'scope',
    [
      z.object({ scope: z.literal('ALL'), text: textSchema, clientId: clientIdSchema }),
      z.object({ scope: z.literal('ROUTE'), routeId: idSchema, text: textSchema, clientId: clientIdSchema }),
      z.object({
        scope: z.literal('DESTINATION'),
        destinationId: idSchema,
        text: textSchema,
        clientId: clientIdSchema,
      }),
      z.object({ scope: z.literal('FAMILY'), passengerId: idSchema, text: textSchema, clientId: clientIdSchema }),
      z.object({ scope: z.literal('COMPANY'), passengerId: idSchema, text: textSchema, clientId: clientIdSchema }),
    ],
    { error: 'Elegí a quién mandarlo.' },
  )
  .meta({ id: 'SendMessageRequest' });

export const replyMessageRequestSchema = z.object({ text: textSchema }).meta({ id: 'ReplyMessageRequest' });

/** Un mensaje mandado o recibido (N-10). Los números de leídos van solo para quien lo mandó (N-19). */
export const messageSchema = z
  .object({
    id: z.string(),
    scope: messageScopeSchema,
    routeId: z.string().nullable(),
    destinationId: z.string().nullable(),
    passengerId: z.string().nullable(),
    /** La respuesta a otro mensaje (N-13). */
    replyToId: z.string().nullable(),
    text: z.string(),
    author: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
    /** Lo mandé yo. */
    sent: z.boolean(),
    /** Recibido: cuándo lo leí. Mandado: null. */
    readAt: z.string().nullable(),
    /** Mandado: a cuántos les llegó y cuántos lo leyeron. Recibido: null. */
    recipientCount: z.number().int().nullable(),
    readCount: z.number().int().nullable(),
    createdAt: z.string(),
  })
  .meta({ id: 'Message' });

export const messageListQuerySchema = z
  .object({
    before: idSchema.optional(),
    limit: z.coerce.number({ error: 'Elegí de 1 a 50 mensajes.' }).int().min(1).max(50).default(20),
  })
  .meta({ id: 'MessageListQuery' });

/** Del más nuevo al más viejo; `nextBefore` pide la página siguiente, o null si no hay más. */
export const messageListSchema = z
  .object({ data: z.array(messageSchema), nextBefore: z.string().nullable() })
  .meta({ id: 'MessageList' });

/**
 * Un mensaje con sus respuestas: quien lo mandó ve todas; quien lo recibió, solo las suyas (RN-54).
 * `recipients` (quiénes lo leyeron, N-19) va solo para quien lo mandó.
 */
export const messageDetailSchema = messageSchema
  .extend({
    replies: z.array(messageSchema),
    recipients: z
      .array(
        z.object({
          userId: z.string(),
          firstName: z.string(),
          lastName: z.string(),
          readAt: z.string().nullable(),
        }),
      )
      .nullable(),
  })
  .meta({ id: 'MessageDetail' });

export type MessageScope = z.infer<typeof messageScopeSchema>;
export type SendMessageRequest = z.infer<typeof sendMessageRequestSchema>;
export type ReplyMessageRequest = z.infer<typeof replyMessageRequestSchema>;
export type Message = z.infer<typeof messageSchema>;
export type MessageListQuery = z.infer<typeof messageListQuerySchema>;
export type MessageList = z.infer<typeof messageListSchema>;
export type MessageDetail = z.infer<typeof messageDetailSchema>;
