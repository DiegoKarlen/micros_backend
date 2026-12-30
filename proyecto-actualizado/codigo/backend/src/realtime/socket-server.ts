import type { Server as HttpServer } from 'node:http';
import type { RealtimeError } from '@micros/shared';
import { decodeJwt } from 'jose';
import { Server, type Socket } from 'socket.io';
import { AppError } from '../lib/errors';
import type { Logger } from '../lib/logger';
import { companyRoom, userRoom, type Realtime } from '../lib/realtime';
import type { Services } from '../services';
import type { AuthContext } from '../services/session.service';

/** Dónde atiende Socket.IO, debajo de la API. */
export const SOCKET_PATH = '/api/v1/socket';

const unauthenticated: RealtimeError = { code: 'UNAUTHENTICATED', message: 'Ingresá para seguir.' };
const unexpected: RealtimeError = { code: 'INTERNAL_ERROR', message: 'No pudimos conectarte. Probá de nuevo.' };

/** Un error de conexión que llega al cliente en `connect_error`, con `data: { code, message }`. */
function connectError(reason: RealtimeError) {
  return Object.assign(new Error(reason.message), { data: reason });
}

interface SocketData {
  auth: AuthContext;
  rooms: string[];
  expiresAt: number;
}

export interface SocketServerDeps {
  services: Pick<Services, 'sessions' | 'permissions'>;
  realtime: Realtime & { attach(target: Server): void };
  /** Igual que el CORS de la API (fuera de desarrollo, solo `FRONTEND_URL`). */
  cors: { restrict: boolean; allowedOrigins: string[] };
  logger: Logger;
  clock: () => Date;
}

/**
 * Socket.IO (doc 8, «Tiempo real»). Una conexión por usuario, con el token de acceso en
 * `auth: { token }`. El servidor decide las salas: la del usuario siempre y, si puede ver la flota de
 * la empresa activa del token (E-10), la de la empresa (RN-08). Cuando el token vence, corta: la app
 * se vuelve a conectar con el nuevo. Con un solo servidor alcanza el adapter en memoria; con varios,
 * se le suma el de Redis acá (`io.adapter(...)`), sin tocar nada más.
 */
export function attachSocketServer(http: HttpServer, deps: SocketServerDeps): Server {
  const { services, realtime, cors, logger, clock } = deps;
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(http, {
    path: SOCKET_PATH,
    serveClient: false,
    cors: { origin: cors.restrict ? cors.allowedOrigins : true },
  });

  io.use(async (socket, next) => {
    const token: unknown = socket.handshake.auth.token;
    if (typeof token !== 'string' || token === '') return next(connectError(unauthenticated));
    try {
      const auth = await services.sessions.authenticate(token);
      const rooms = [userRoom(auth.userId)];
      if (auth.activeCompanyId !== null) {
        const fleet = await services.permissions.authorize(auth, 'trip.fleet').then(
          () => true,
          () => false,
        );
        if (fleet) rooms.push(companyRoom(auth.activeCompanyId));
      }
      // El token ya pasó la firma: su vencimiento es el de verdad.
      socket.data = { auth, rooms, expiresAt: decodeJwt(token).exp! * 1000 };
      next();
    } catch (error) {
      if (error instanceof AppError) return next(connectError({ code: error.code, message: error.message }));
      logger.error({ err: error }, 'socket connection failed');
      next(connectError(unexpected));
    }
  });

  io.on('connection', (socket: Socket) => {
    const data = socket.data as SocketData;
    void socket.join(data.rooms);
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, data.expiresAt - clock().getTime()));
    socket.on('disconnect', () => clearTimeout(timer));
  });

  realtime.attach(io);
  return io;
}
