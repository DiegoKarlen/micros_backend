import { createRealtime, type RealtimeTarget } from '../../src/lib/realtime';

export interface SentEvent {
  rooms: string[];
  event: string;
  payload: object;
}

/** El Realtime de verdad, conectado a un servidor falso que anota lo que se manda y a quién se corta. */
export function memoryRealtime() {
  const sent: SentEvent[] = [];
  const disconnected: string[] = [];
  const target: RealtimeTarget = {
    to: (room) => ({
      emit: (event, payload) => sent.push({ rooms: [room].flat(), event, payload }),
    }),
    in: (room) => ({
      disconnectSockets: (close) => {
        disconnected.push(`${room}${close ? '' : ' (sin cerrar)'}`);
      },
    }),
  };
  const realtime = createRealtime();
  realtime.attach(target);
  return { realtime, sent, disconnected };
}
