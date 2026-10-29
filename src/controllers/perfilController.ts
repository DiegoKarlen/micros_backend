import type { Request, Response } from 'express';
import { z } from 'zod';
import { cargarUsuarioConAcceso } from '../services/accesoService';
import { emitirSesion, revocarTodasLasSesiones } from '../services/sesionService';
import type { UsuarioAutenticado } from '../tipos/express';
import { hashearContrasena, verificarContrasena } from '../utils/contrasenas';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaTelefono } from '../utils/esquemas';
import { esquemaContrasena } from '../utils/politicaContrasena';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken } from '../utils/tokens';

// Datos del usuario y de sus membresías vigentes (las de empresas suspendidas no aparecen).
export const datosDelUsuario = (usuario: UsuarioAutenticado) => ({
  id: usuario.id,
  nombre: usuario.nombre,
  apellido: usuario.apellido,
  email: usuario.email,
  telefono: usuario.telefono,
  esAdminSistema: usuario.esAdminSistema,
  membresias: usuario.membresias.map((membresia) => ({
    empresa: { id: membresia.empresaId, razonSocial: membresia.razonSocial, pais: membresia.pais, zonaHoraria: membresia.zonaHoraria },
    roles: membresia.roles,
  })),
});

export function obtenerPerfil(req: Request, res: Response): void {
  if (!req.usuario) throw noAutenticado();
  res.json(datosDelUsuario(req.usuario));
}

const usuarioDe = (req: Request) => {
  if (!req.usuario) throw noAutenticado();
  return req.usuario;
};

export const esquemaActualizarPerfil = z.object({
  nombre: z.string().trim().min(1, 'Completá el nombre').max(100),
  apellido: z.string().trim().min(1, 'Completá el apellido').max(100),
  telefono: esquemaTelefono.transform((t) => (t === '' ? null : t)).nullish(),
});

// Nombre, apellido y teléfono. El email no se cambia (es el usuario de ingreso).
export async function actualizarPerfil(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const datos = req.body as z.infer<typeof esquemaActualizarPerfil>;
  await obtenerPrisma().usuario.update({
    where: { id: usuario.id },
    data: { nombre: datos.nombre, apellido: datos.apellido, telefono: datos.telefono ?? null },
  });
  res.json(datosDelUsuario({ ...usuario, nombre: datos.nombre, apellido: datos.apellido, telefono: datos.telefono ?? null }));
}

export const esquemaCambiarContrasena = z.object({
  contrasenaActual: z.string().min(1).max(200),
  contrasenaNueva: esquemaContrasena,
});

async function comprobarContrasena(usuarioId: string, contrasena: string) {
  const guardado = await obtenerPrisma().usuario.findUniqueOrThrow({ where: { id: usuarioId }, select: { passwordHash: true } });
  if (!(await verificarContrasena(contrasena, guardado.passwordHash))) {
    throw new ErrorHttp(400, 'La contraseña actual no es correcta', 'CONTRASENA_INCORRECTA');
  }
}

/**
 * Cambiar la contraseña con la sesión abierta: pide la actual, cierra todas las sesiones
 * (los otros celulares y navegadores tienen que volver a entrar) y devuelve una sesión nueva
 * para este.
 */
export async function cambiarContrasena(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const { contrasenaActual, contrasenaNueva } = req.body as z.infer<typeof esquemaCambiarContrasena>;
  await comprobarContrasena(usuario.id, contrasenaActual);
  await obtenerPrisma().usuario.update({ where: { id: usuario.id }, data: { passwordHash: await hashearContrasena(contrasenaNueva) } });
  await revocarTodasLasSesiones(usuario.id);
  const actualizado = await cargarUsuarioConAcceso(usuario.id);
  if (!actualizado) throw noAutenticado();
  res.json(await emitirSesion(actualizado, req.get('user-agent') ?? ''));
}

export const esquemaEliminarCuenta = z.object({ contrasena: z.string().min(1).max(200) });

/**
 * Borrar la cuenta (lo pide Google Play). No se borran datos de la empresa ni los mensajes
 * (regla: los mensajes no se borran nunca): el usuario queda anónimo e inactivo, sin
 * membresías, sin vínculos con hijos, sin dispositivos, sesiones ni avisos, y deja de ser
 * conductor de sus recorridos. No se puede si es admin del sistema, si es el único
 * responsable de una empresa activa o si tiene un viaje en curso.
 */
export async function eliminarCuenta(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const { contrasena } = req.body as z.infer<typeof esquemaEliminarCuenta>;
  await comprobarContrasena(usuario.id, contrasena);
  const prisma = obtenerPrisma();

  if (usuario.esAdminSistema) {
    throw new ErrorHttp(409, 'La cuenta de administración del sistema no se borra desde acá', 'ADMIN_SISTEMA');
  }
  const responsables = await prisma.membresia.findMany({
    where: { usuarioId: usuario.id, rol: 'empresa', activa: true, empresa: { estado: 'activa' } },
    select: { empresaId: true, empresa: { select: { razonSocial: true } } },
  });
  for (const { empresaId, empresa } of responsables) {
    const otros = await prisma.membresia.count({ where: { empresaId, rol: 'empresa', activa: true, usuarioId: { not: usuario.id } } });
    if (!otros) {
      throw new ErrorHttp(409, `Sos el único responsable de ${empresa.razonSocial}: invitá a otra persona antes de borrar tu cuenta`, 'UNICO_RESPONSABLE');
    }
  }
  if (await prisma.viaje.count({ where: { conductorId: usuario.id, estado: 'en_curso' } })) {
    throw new ErrorHttp(409, 'Tenés un viaje en curso: terminalo antes de borrar tu cuenta', 'VIAJE_EN_CURSO');
  }

  const id = usuario.id;
  await prisma.$transaction([
    prisma.recorrido.updateMany({ where: { conductorId: id }, data: { conductorId: null } }),
    prisma.padrePasajero.deleteMany({ where: { padreId: id } }),
    prisma.membresia.updateMany({ where: { usuarioId: id }, data: { activa: false } }),
    prisma.dispositivo.deleteMany({ where: { usuarioId: id } }),
    prisma.preferenciaAviso.deleteMany({ where: { usuarioId: id } }),
    prisma.notificacion.deleteMany({ where: { usuarioId: id } }),
    prisma.recuperacionContrasena.deleteMany({ where: { usuarioId: id } }),
    prisma.tokenRenovacion.deleteMany({ where: { usuarioId: id } }),
    prisma.usuario.update({
      where: { id },
      data: {
        nombre: 'Usuario',
        apellido: 'eliminado',
        email: `eliminado-${id}@micros.invalid`,
        telefono: null,
        passwordHash: await hashearContrasena(generarToken()),
        activo: false,
        tokenVersion: { increment: 1 },
      },
    }),
  ]);
  res.status(204).end();
}
