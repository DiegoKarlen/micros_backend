import type { Logger } from './logger';
import { readJson, type Fetch } from './places';

/**
 * El servicio de push (N-09, N-14): el de Expo (D-52), que llega a Android y a iOS con el token que da
 * la app. Los tests usan `MemoryPushSender` o un fetch falso: nunca salen a internet.
 */
export interface PushMessage {
  /** El token del celular. */
  to: string;
  title: string;
  body: string;
  /** Para que la app abra la pantalla que corresponde. */
  data: Record<string, unknown>;
}

/** Lo que dijo el servicio de cada mensaje, en el mismo orden. */
export interface PushResult {
  status: 'ACCEPTED' | 'FAILED';
  /** Por qué falló. */
  error?: string;
  /** El servicio dice que ese celular ya no existe: el token se borra (N-14). */
  invalidToken?: boolean;
}

/** Lo que queda en `push_delivery` cuando el servicio no contestó (N-14). */
export const PUSH_UNAVAILABLE = 'El servicio de push no respondió.';

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

/** Para los tests: guarda lo que se mandó y contesta lo que se le pida para cada token. */
export class MemoryPushSender implements PushSender {
  readonly sent: PushMessage[] = [];
  /** Cuántos mensajes llevó cada envío. */
  readonly batches: number[] = [];
  /** Lo que contesta para un token; los demás, aceptados. */
  readonly answers = new Map<string, PushResult>();
  /** Si se prende, el envío entero falla (el servicio no responde). */
  down = false;

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    if (this.down) throw new Error('push service unavailable');
    this.batches.push(messages.length);
    this.sent.push(...messages);
    return messages.map((message) => this.answers.get(message.to) ?? { status: 'ACCEPTED' });
  }
}

/** Expo recibe hasta 100 mensajes por pedido. */
export const EXPO_BATCH_SIZE = 100;
export const EXPO_TIMEOUT_MS = 10_000;

/** Lo que contesta Expo por cada mensaje (un «ticket»), en el mismo orden. */
interface ExpoTicket {
  status: 'ok' | 'error';
  details?: { error?: string };
}

/**
 * Habla con el servicio de push de Expo (N-09): manda de a 100 y, si Expo dice que el celular ya no
 * está registrado (`DeviceNotRegistered`), el token se borra (N-14). Un pedido que falla deja sus
 * mensajes `FAILED` y queda en el log, sin tokens; los demás pedidos siguen.
 */
export function expoPush(deps: { url: string; accessToken?: string; fetch: Fetch; logger: Logger }): PushSender {
  const headers: Record<string, string> = { accept: 'application/json', 'content-type': 'application/json' };
  if (deps.accessToken) headers.authorization = `Bearer ${deps.accessToken}`;
  const sendBatch = async (messages: PushMessage[]): Promise<PushResult[]> => {
    const response = await deps.fetch(deps.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(messages.map((message) => ({ ...message, sound: 'default' }))),
      signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
    });
    const { data } = (await readJson(response, 'expo push')) as { data: ExpoTicket[] };
    if (data.length !== messages.length) throw new Error('expo push answered another number of tickets');
    return data.map((ticket): PushResult => {
      if (ticket.status === 'ok') return { status: 'ACCEPTED' };
      // El código de Expo (DeviceNotRegistered, MessageTooBig…) y no su texto, que trae el token.
      const reason = ticket.details?.error ?? 'Error';
      return { status: 'FAILED', error: reason, invalidToken: reason === 'DeviceNotRegistered' };
    });
  };
  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (let start = 0; start < messages.length; start += EXPO_BATCH_SIZE) {
        const batch = messages.slice(start, start + EXPO_BATCH_SIZE);
        const answered = await sendBatch(batch).catch((error: unknown) => {
          deps.logger.error({ err: error, messages: batch.length }, 'expo push failed');
          return batch.map((): PushResult => ({ status: 'FAILED', error: PUSH_UNAVAILABLE }));
        });
        results.push(...answered);
      }
      return results;
    },
  };
}

export interface PushConfig {
  PUSH_PROVIDER: 'expo' | 'none';
  EXPO_PUSH_URL: string;
  EXPO_ACCESS_TOKEN?: string | undefined;
}

/** El servicio de push según la configuración; con `none`, ninguno: los avisos quedan solo en la bandeja. */
export function createPushSender(config: PushConfig, deps: { fetch: Fetch; logger: Logger }): PushSender | null {
  if (config.PUSH_PROVIDER === 'none') return null;
  return expoPush({ url: config.EXPO_PUSH_URL, accessToken: config.EXPO_ACCESS_TOKEN, ...deps });
}
