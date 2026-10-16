import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { crearApp } from './app';
import { configuracion, esProduccion } from './utils/configuracion';

const app = crearApp();
const servidorHttp = createServer(app);

export const io = new Server(servidorHttp, {
  cors: { origin: esProduccion ? configuracion.FRONTEND_URL : true },
});

servidorHttp.listen(configuracion.PUERTO, () => {
  console.log(`API escuchando en el puerto ${configuracion.PUERTO}`);
});
