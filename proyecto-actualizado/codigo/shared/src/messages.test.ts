import { describe, expect, it } from 'vitest';
import { messageListQuerySchema, replyMessageRequestSchema, sendMessageRequestSchema } from './messages';

const issues = (result: { error?: { issues: { message: string; path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => [issue.path.join('.'), issue.message]);

describe('messages (N-10, N-13)', () => {
  it('[RN-55] each audience with its id, and the text trimmed, from 1 to 1000 letters', () => {
    expect(sendMessageRequestSchema.parse({ scope: 'ALL', text: ' Hola ' })).toEqual({ scope: 'ALL', text: 'Hola' });
    expect(sendMessageRequestSchema.parse({ scope: 'ROUTE', routeId: '3', text: 'Hola' })).toEqual({
      scope: 'ROUTE',
      routeId: '3',
      text: 'Hola',
    });
    for (const [scope, key] of [
      ['DESTINATION', 'destinationId'],
      ['FAMILY', 'passengerId'],
      ['COMPANY', 'passengerId'],
    ]) {
      expect(sendMessageRequestSchema.parse({ scope, [key!]: '7', text: 'Hola' })).toEqual({
        scope,
        [key!]: '7',
        text: 'Hola',
      });
      expect(issues(sendMessageRequestSchema.safeParse({ scope, text: 'Hola' }))?.map(([path]) => path)).toEqual([key]);
    }
    expect(sendMessageRequestSchema.parse({ scope: 'ALL', text: 'a'.repeat(1000) }).text).toHaveLength(1000);
    expect(issues(sendMessageRequestSchema.safeParse({ scope: 'ALL', text: 'a'.repeat(1001) }))).toEqual([
      ['text', 'El mensaje puede tener hasta 1000 letras.'],
    ]);
    expect(issues(sendMessageRequestSchema.safeParse({ scope: 'ALL', text: ' ' }))).toEqual([
      ['text', 'Escribí el mensaje.'],
    ]);
    expect(issues(sendMessageRequestSchema.safeParse({ scope: 'OTRO', text: 'Hola' }))).toEqual([
      ['scope', 'Elegí a quién mandarlo.'],
    ]);
    expect(issues(replyMessageRequestSchema.safeParse({}))).toEqual([['text', 'Escribí el mensaje.']]);
  });

  it('[V-19] [V-13] from any audience, the phone may add its UUID so a repeated send is one message', () => {
    const clientId = '6f1d3c1e-8a52-4f0c-9b9a-1a2b3c4d5e6f';
    for (const body of [
      { scope: 'ALL' },
      { scope: 'ROUTE', routeId: '3' },
      { scope: 'DESTINATION', destinationId: '3' },
      { scope: 'FAMILY', passengerId: '3' },
      { scope: 'COMPANY', passengerId: '3' },
    ]) {
      expect(sendMessageRequestSchema.parse({ ...body, text: 'Ya llegamos', clientId })).toEqual({
        ...body,
        text: 'Ya llegamos',
        clientId,
      });
      expect(issues(sendMessageRequestSchema.safeParse({ ...body, text: 'Hola', clientId: 'abc' }))).toEqual([
        ['clientId', 'El identificador del mensaje en el celular no es válido.'],
      ]);
    }
  });

  it('[N-10] pages of 1 to 50, 20 by default', () => {
    expect(messageListQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(messageListQuerySchema.parse({ limit: '50', before: '9' })).toEqual({ limit: 50, before: '9' });
    expect(messageListQuerySchema.parse({ limit: '1' })).toEqual({ limit: 1 });
    for (const limit of ['0', '51', '2.5', 'x']) {
      expect(issues(messageListQuerySchema.safeParse({ limit }))).toEqual([['limit', 'Elegí de 1 a 50 mensajes.']]);
    }
  });
});
