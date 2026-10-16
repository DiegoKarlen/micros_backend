import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { crearApp } from './app';
import { configurarSockets } from './tiempoReal/sockets';
import { configuracion, esProduccion } from './utils/configuracion';

// HTTP + Socket.IO sobre la misma app (sin escuchar, para poder levantarlo en los tests)
export function crearServidor() {
  const servidorHttp = createServer(crearApp());
  const io = new Server(servidorHttp, {
    cors: { origin: esProduccion ? configuracion.FRONTEND_URL : true },
  });
  configurarSockets(io);
  return { servidorHttp, io };
}
