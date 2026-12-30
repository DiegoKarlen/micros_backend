/**
 * El servicio de push (N-09, N-14). Cuál se usa (Expo o Firebase) está pendiente de decidir: mientras
 * tanto la API no manda push y los avisos quedan solo en la bandeja. Los tests usan `MemoryPushSender`.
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
