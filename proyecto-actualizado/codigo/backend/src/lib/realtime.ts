/**
 * Lo que los services mandan en vivo (doc 8, «Tiempo real»). Los services no conocen Socket.IO: le
 * dicen a esta pieza a qué sala va cada evento. `realtime/socket-server.ts` la conecta con el
 * servidor de sockets cuando arranca; antes de eso, y en los tests, no manda nada a ningún lado.
 */
export interface Realtime {
  /** A la sala de cada usuario (`user:{id}`). */
  toUsers(userIds: bigint[], event: string, payload: object): void;
  /** A la sala de la empresa (`company:{id}`): sus administradores (E-10). */
  toCompany(companyId: bigint, event: string, payload: object): void;
  /** Corta sus conexiones: le cambiaron los roles o se le cerró la sesión. Se vuelve a conectar con lo que tenga ahora. */
  disconnectUser(userId: bigint): void;
}

export const userRoom = (userId: bigint) => `user:${userId}`;
export const companyRoom = (companyId: bigint) => `company:${companyId}`;

/** Lo mínimo de Socket.IO que se usa para mandar. */
export interface RealtimeTarget {
  to(room: string | string[]): { emit(event: string, payload: object): unknown };
  in(room: string): { disconnectSockets(close?: boolean): void };
}

/** El Realtime de los services, que empieza mudo hasta que `attach` le da el servidor de sockets. */
export function createRealtime(): Realtime & { attach(target: RealtimeTarget): void } {
  let target: RealtimeTarget | null = null;
  return {
    attach(next) {
      target = next;
    },
    toUsers(userIds, event, payload) {
      if (userIds.length > 0) target?.to(userIds.map(userRoom)).emit(event, payload);
    },
    toCompany(companyId, event, payload) {
      target?.to(companyRoom(companyId)).emit(event, payload);
    },
    disconnectUser(userId) {
      target?.in(userRoom(userId)).disconnectSockets(true);
    },
  };
}
