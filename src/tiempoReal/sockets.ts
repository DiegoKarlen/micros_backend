import type { Server, Socket } from 'socket.io';
import { cargarUsuarioConAcceso, puedeEntrar } from '../services/accesoService';
import { verificarTokenAcceso } from '../services/sesionService';
import { buscarViaje, posicionActual, vistaDelUsuario } from '../services/viajesService';
import type { UsuarioAutenticado } from '../tipos/express';
import { registrarServidorSockets, SALA_TODAS, salaEmpresa, salaUsuario, salaViaje } from './emisor';

/**
 * Socket.IO autenticado con el token de acceso (handshake.auth.token).
 * - `unirse { viajeId }`: entra a la sala del viaje si puede verlo (un padre, solo si va un
 *   hijo suyo; la empresa, los de su empresa; el admin del sistema, todos).
 * - `unirseEmpresa { empresaId }`: la sala con todos los viajes de la empresa (rol empresa o admin).
 *   El admin del sistema sin empresaId entra a la de todas las empresas.
 * Al conectarse, cada uno entra a su sala (`usuario:<id>`), donde recibe `aviso`.
 * Las respuestas van por el callback: { ok: true, posicion } o { ok: false, error }.
 */

type Respuesta = (resultado: { ok: boolean; error?: string; posicion?: unknown }) => void;

export function configurarSockets(io: Server) {
  registrarServidorSockets(io);

  io.use(async (socket, siguiente) => {
    try {
      const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
      const carga = verificarTokenAcceso(token);
      const usuario = await cargarUsuarioConAcceso(carga.id);
      if (!usuario || usuario.tokenVersion !== carga.v || !puedeEntrar(usuario)) throw new Error('Sesión inválida');
      socket.data.usuario = usuario;
      siguiente();
    } catch {
      siguiente(new Error('NO_AUTENTICADO'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const usuario = socket.data.usuario as UsuarioAutenticado;
    void socket.join(salaUsuario(usuario.id));

    socket.on('unirse', async (datos: { viajeId?: unknown }, responder?: Respuesta) => {
      const viaje = typeof datos?.viajeId === 'string' ? await buscarViaje(datos.viajeId).catch(() => null) : null;
      if (!viaje || !vistaDelUsuario(usuario, viaje)) return responder?.({ ok: false, error: 'SIN_PERMISO' });
      await socket.join(salaViaje(viaje.id));
      responder?.({ ok: true, posicion: await posicionActual(viaje.id) });
    });

    socket.on('unirseEmpresa', async (datos: { empresaId?: unknown }, responder?: Respuesta) => {
      const empresaId = typeof datos?.empresaId === 'string' ? datos.empresaId : '';
      if (!empresaId && usuario.esAdminSistema) {
        await socket.join(SALA_TODAS);
        return responder?.({ ok: true });
      }
      const gestiona =
        usuario.esAdminSistema || usuario.membresias.some((m) => m.empresaId === empresaId && m.roles.includes('empresa'));
      if (!empresaId || !gestiona) return responder?.({ ok: false, error: 'SIN_PERMISO' });
      await socket.join(salaEmpresa(empresaId));
      responder?.({ ok: true });
    });

    socket.on('salir', async (datos: { viajeId?: unknown }) => {
      if (typeof datos?.viajeId === 'string') await socket.leave(salaViaje(datos.viajeId));
    });
  });
}
