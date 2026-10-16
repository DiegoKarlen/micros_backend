import type { Request, Response } from 'express';
import type { UsuarioAutenticado } from '../tipos/express';
import { noAutenticado } from '../utils/errores';

// Datos del usuario y de sus membresías vigentes (las de empresas suspendidas no aparecen).
export const datosDelUsuario = (usuario: UsuarioAutenticado) => ({
  id: usuario.id,
  nombre: usuario.nombre,
  apellido: usuario.apellido,
  email: usuario.email,
  telefono: usuario.telefono,
  esAdminSistema: usuario.esAdminSistema,
  membresias: usuario.membresias.map((membresia) => ({
    empresa: { id: membresia.empresaId, razonSocial: membresia.razonSocial },
    roles: membresia.roles,
  })),
});

export function obtenerPerfil(req: Request, res: Response): void {
  if (!req.usuario) throw noAutenticado();
  res.json(datosDelUsuario(req.usuario));
}
