import type { NextFunction, Request, Response } from 'express';
import type { RolMembresia } from '../generated/prisma/enums';
import { cargarUsuarioConAcceso, puedeEntrar } from '../services/accesoService';
import { verificarTokenAcceso } from '../services/sesionService';
import { ErrorHttp, noAutenticado, sinPermiso } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';

export const HEADER_EMPRESA = 'x-empresa-id';

/**
 * Exige un token de acceso válido. En cada request recarga el usuario y sus membresías
 * vigentes: si la empresa se suspendió, esa membresía deja de contar en el acto.
 * Si no le queda ninguna (y no es admin del sistema) responde 401 para que el cliente
 * cierre la sesión.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const encabezado = req.headers.authorization;
  if (!encabezado?.startsWith('Bearer ')) throw noAutenticado();

  const carga = verificarTokenAcceso(encabezado.slice('Bearer '.length));
  const usuario = await cargarUsuarioConAcceso(carga.id);
  if (!usuario) throw new ErrorHttp(401, 'Sesión inválida', 'SESION_INVALIDA');
  if (carga.v !== usuario.tokenVersion) {
    throw new ErrorHttp(401, 'La sesión ya no es válida. Ingresá de nuevo.', 'SESION_REVOCADA');
  }
  if (!puedeEntrar(usuario)) {
    throw new ErrorHttp(401, 'No tenés ninguna empresa activa', 'SIN_EMPRESA_ACTIVA');
  }

  req.usuario = usuario;
  next();
}

/**
 * Resuelve la empresa activa y rechaza el acceso a cualquier otra.
 * - Con header x-empresa-id: tiene que ser una empresa con membresía vigente del usuario
 *   (el admin del sistema puede entrar a cualquier empresa que exista).
 * - Sin header: si el usuario tiene una sola empresa vigente se usa esa; si tiene varias, 400.
 */
export async function requireEmpresaScope(req: Request, _res: Response, next: NextFunction) {
  const usuario = req.usuario;
  if (!usuario) throw noAutenticado();

  const pedida = req.header(HEADER_EMPRESA)?.trim();

  if (pedida) {
    const membresia = usuario.membresias.find((m) => m.empresaId === pedida);
    if (membresia) {
      req.empresaActiva = { id: membresia.empresaId, roles: membresia.roles, pais: membresia.pais, zonaHoraria: membresia.zonaHoraria };
      return next();
    }
    if (usuario.esAdminSistema) {
      const existe = await obtenerPrisma().empresa.findUnique({ where: { id: pedida }, select: { id: true, pais: true, zonaHoraria: true } });
      if (!existe) throw new ErrorHttp(404, 'Empresa no encontrada', 'EMPRESA_NO_ENCONTRADA');
      req.empresaActiva = { id: pedida, roles: [], pais: existe.pais, zonaHoraria: existe.zonaHoraria };
      return next();
    }
    throw sinPermiso('No tenés acceso a esa empresa', 'EMPRESA_AJENA');
  }

  if (usuario.membresias.length === 1) {
    const [membresia] = usuario.membresias;
    req.empresaActiva = { id: membresia.empresaId, roles: membresia.roles, pais: membresia.pais, zonaHoraria: membresia.zonaHoraria };
    return next();
  }

  throw new ErrorHttp(400, `Indicá la empresa con el header ${HEADER_EMPRESA}`, 'EMPRESA_REQUERIDA');
}

/**
 * Exige alguno de los roles en la empresa activa. El admin del sistema pasa siempre.
 * Va después de requireEmpresaScope.
 */
export function requireRol(...roles: RolMembresia[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.usuario) throw noAutenticado();
    if (req.usuario.esAdminSistema) return next();
    const propios = req.empresaActiva?.roles ?? [];
    if (!propios.some((rol) => roles.includes(rol))) throw sinPermiso();
    next();
  };
}


// Solo el admin del sistema. Va después de requireAuth.
export function requireAdminSistema(req: Request, _res: Response, next: NextFunction) {
  if (!req.usuario) throw noAutenticado();
  if (!req.usuario.esAdminSistema) throw sinPermiso();
  next();
}

// Cadena habitual de una ruta de empresa: sesión, empresa activa y alguno de los roles.
export const accesoEmpresa = (...roles: RolMembresia[]) => [requireAuth, requireEmpresaScope, requireRol(...roles)];
