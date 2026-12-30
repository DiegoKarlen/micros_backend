import { describe, expect, it } from 'vitest';
import type { Fetch } from '../src/lib/places';
import {
  createPushSender,
  EXPO_BATCH_SIZE,
  EXPO_TIMEOUT_MS,
  expoPush,
  PUSH_UNAVAILABLE,
  type PushMessage,
} from '../src/lib/push';
import { memoryLogger } from './helpers/app';

const URL = 'http://expo.test/push/send';

/** Un servicio de Expo falso: guarda cada pedido y contesta lo que diga `answer`. Nunca sale a internet. */
function fakeExpo(answer: (messages: { to: string }[]) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; messages: Record<string, unknown>[] }[] = [];
  const fetch: Fetch = async (url, init) => {
    const messages = JSON.parse(String(init.body)) as { to: string }[];
    calls.push({ url, init, messages });
    return answer(messages);
  };
  return { fetch, calls };
}

const ok = (messages: { to: string }[]) =>
  Response.json({ data: messages.map((_, index) => ({ status: 'ok', id: `ticket-${index}` })) });

const message = (to: string): PushMessage => ({
  to,
  title: 'Subió',
  body: 'Ana subió al micro',
  data: { tripId: '7' },
});

describe('servicio de push de Expo (N-09, N-14)', () => {
  it('[N-09] sends each notice to Expo with its title, body, data and sound', async () => {
    const { fetch, calls } = fakeExpo(ok);
    const { logger } = memoryLogger();
    const sender = expoPush({ url: URL, fetch, logger });
    expect(await sender.send([message('ExponentPushToken[a]'), message('ExponentPushToken[b]')])).toEqual([
      { status: 'ACCEPTED' },
      { status: 'ACCEPTED' },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(URL);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({ accept: 'application/json', 'content-type': 'application/json' });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(EXPO_TIMEOUT_MS).toBe(10_000);
    expect(calls[0]!.messages).toEqual([
      {
        to: 'ExponentPushToken[a]',
        title: 'Subió',
        body: 'Ana subió al micro',
        data: { tripId: '7' },
        sound: 'default',
      },
      {
        to: 'ExponentPushToken[b]',
        title: 'Subió',
        body: 'Ana subió al micro',
        data: { tripId: '7' },
        sound: 'default',
      },
    ]);
  });

  it('[N-09] sends the access token only when there is one', async () => {
    const { fetch, calls } = fakeExpo(ok);
    const { logger } = memoryLogger();
    await expoPush({ url: URL, accessToken: 'secreto', fetch, logger }).send([message('t')]);
    await expoPush({ url: URL, accessToken: '', fetch, logger }).send([message('t')]);
    expect(calls.map(({ init }) => init.headers)).toEqual([
      { accept: 'application/json', 'content-type': 'application/json', authorization: 'Bearer secreto' },
      { accept: 'application/json', 'content-type': 'application/json' },
    ]);
  });

  it('[N-09] sends at most 100 per request, keeping the order of the answers', async () => {
    const { fetch, calls } = fakeExpo(ok);
    const { logger } = memoryLogger();
    const many = Array.from({ length: EXPO_BATCH_SIZE * 2 + 1 }, (_, index) => message(`t${index}`));
    const results = await expoPush({ url: URL, fetch, logger }).send(many);
    expect(EXPO_BATCH_SIZE).toBe(100);
    expect(calls.map((call) => call.messages.length)).toEqual([100, 100, 1]);
    expect(calls.map((call) => call.messages[0]!.to)).toEqual(['t0', 't100', 't200']);
    expect(results).toHaveLength(201);
    expect(await expoPush({ url: URL, fetch, logger }).send([])).toEqual([]);
    expect(calls).toHaveLength(3);
  });

  it('[N-14] a phone Expo says is no longer registered comes back as an invalid token', async () => {
    const { fetch } = fakeExpo(() =>
      Response.json({
        data: [
          { status: 'ok', id: 'x' },
          {
            status: 'error',
            message: '"ExponentPushToken[b]" is not a registered push notification recipient',
            details: { error: 'DeviceNotRegistered' },
          },
          { status: 'error', message: 'Message too big', details: { error: 'MessageTooBig' } },
          { status: 'error', message: 'Something else' },
        ],
      }),
    );
    const { logger } = memoryLogger();
    expect(await expoPush({ url: URL, fetch, logger }).send(['a', 'b', 'c', 'd'].map(message))).toEqual([
      { status: 'ACCEPTED' },
      { status: 'FAILED', error: 'DeviceNotRegistered', invalidToken: true },
      { status: 'FAILED', error: 'MessageTooBig', invalidToken: false },
      { status: 'FAILED', error: 'Error', invalidToken: false },
    ]);
  });

  it('[N-14] a request that fails leaves its notices FAILED and in the log, and the rest go on', async () => {
    let request = 0;
    const { fetch, calls } = fakeExpo((messages) => {
      request += 1;
      if (request === 1) return new Response('{"errors":[{"code":"INTERNAL"}]}', { status: 500 });
      if (request === 2) return Response.json({ data: [] });
      if (request === 3) throw new Error('network down');
      return ok(messages);
    });
    const { logger, lines: logLines } = memoryLogger();
    const many = Array.from({ length: EXPO_BATCH_SIZE * 3 + 1 }, (_, index) => message(`t${index}`));
    const results = await expoPush({ url: URL, fetch, logger }).send(many);
    expect(calls).toHaveLength(4);
    expect(results.slice(0, 300)).toEqual(Array(300).fill({ status: 'FAILED', error: PUSH_UNAVAILABLE }));
    expect(results.slice(300)).toEqual([{ status: 'ACCEPTED' }]);
    const failed = logLines.filter((line) => line.msg === 'expo push failed');
    expect(failed.map((line) => [line.messages, (line.err as { message: string }).message])).toEqual([
      [100, 'expo push responded 500'],
      [100, 'expo push answered another number of tickets'],
      [100, 'network down'],
    ]);
    // Ni los tokens ni los textos van al log.
    expect(JSON.stringify(logLines)).not.toContain('t0');
    expect(JSON.stringify(logLines)).not.toContain('Ana subió');
  });

  it('[N-09] uses Expo unless push is turned off', async () => {
    const { fetch, calls } = fakeExpo(ok);
    const { logger } = memoryLogger();
    const config = { EXPO_PUSH_URL: URL, EXPO_ACCESS_TOKEN: 'tok' };
    expect(createPushSender({ PUSH_PROVIDER: 'none', ...config }, { fetch, logger })).toBeNull();
    const expo = createPushSender({ PUSH_PROVIDER: 'expo', ...config }, { fetch, logger })!;
    expect(await expo.send([message('t')])).toEqual([{ status: 'ACCEPTED' }]);
    expect(calls.map(({ url, init }) => [url, (init.headers as Record<string, string>).authorization])).toEqual([
      [URL, 'Bearer tok'],
    ]);
  });
});
