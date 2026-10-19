import type { Server } from 'socket.io';

/**
 * Lo que se manda en vivo por Socket.IO. Cada viaje tiene su sala (`viaje:<id>`) y cada
 * empresa la suya (`empresa:<id>`, para la vista "En vivo" de la web). Sin servidor de
 * sockets (tests de la API) los envíos no hacen nada.
 */

export type Posicion = {
  lat: number;
  lng: number;
  velocidad: number | null;
  rumbo: number | null;
  registradaEn: string;
};

let servidor: Server | undefined;

export const registrarServidorSockets = (io: Server | undefined) => {
  servidor = io;
};

export const salaViaje = (viajeId: string) => `viaje:${viajeId}`;
export const salaEmpresa = (empresaId: string) => `empresa:${empresaId}`;
// El admin del sistema ve los viajes de todas las empresas
export const SALA_TODAS = 'empresas:todas';

// Última posición de cada viaje en curso: la que reciben al entrar los que miran el mapa
const ultimas = new Map<string, Posicion>();

export const ultimaPosicion = (viajeId: string) => ultimas.get(viajeId);

export function guardarUltimaPosicion(viajeId: string, posicion: Posicion) {
  const anterior = ultimas.get(viajeId);
  if (!anterior || anterior.registradaEn <= posicion.registradaEn) ultimas.set(viajeId, posicion);
  return ultimas.get(viajeId) as Posicion;
}

export const olvidarPosicion = (viajeId: string) => ultimas.delete(viajeId);

export function emitirPosicion(viajeId: string, empresaId: string, posicion: Posicion) {
  servidor?.to([salaViaje(viajeId), salaEmpresa(empresaId), SALA_TODAS]).emit('posicion', { viajeId, ...posicion });
}

// Cambios del viaje (estado, llegada, pasajeros marcados): los clientes vuelven a pedir el detalle
export function emitirCambioViaje(viajeId: string, empresaId: string, cambio: Record<string, unknown>) {
  servidor?.to([salaViaje(viajeId), salaEmpresa(empresaId), SALA_TODAS]).emit('viaje', { viajeId, ...cambio });
}

// Cada usuario conectado está en su sala: ahí le llegan sus avisos y mensajes
export const salaUsuario = (usuarioId: string) => `usuario:${usuarioId}`;

export function emitirAviso(usuarioId: string, aviso: Record<string, unknown>) {
  servidor?.to(salaUsuario(usuarioId)).emit('aviso', aviso);
}
