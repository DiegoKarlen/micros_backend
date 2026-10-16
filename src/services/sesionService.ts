/**
 * Sesiones (mismo esquema que MediGest).
 *
 * - Token de acceso: JWT de 15 minutos con { id, v }, donde v es usuario.tokenVersion.
 *   Si la versión cambió (logout de todas, cambio de contraseña), el token deja de valer.
 * - Token de renovación: valor aleatorio de 30 días; se guarda solo su sha256.
 *   Cada uso lo rota. Si un token ya rotado vuelve a aparecer fuera de la ventana de
 *   gracia, se toma como robado y se cierran todas las sesiones del usuario.
 */
import jwt from 'jsonwebtoken';
import { cargarUsuarioConAcceso, puedeEntrar } from './accesoService';
import type { UsuarioAutenticado } from '../tipos/express';
import { configuracion } from '../utils/configuracion';
import { ErrorHttp } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken, hashearToken } from '../utils/tokens';

export const DURACION_ACCESO = '15m';
export const DIAS_RENOVACION = 30;
// Dos pestañas que renuevan a la vez usan el mismo token: dentro de esta ventana no es robo.
export const VENTANA_REUSO_MS = 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

type CargaToken = { id: string; v: number };

const sesionInvalida = () => new ErrorHttp(401, 'Sesión inválida', 'SESION_INVALIDA');

export function firmarTokenAcceso(usuario: { id: string; tokenVersion: number }): string {
  const carga: CargaToken = { id: usuario.id, v: usuario.tokenVersion };
  return jwt.sign(carga, configuracion.JWT_SECRETO, { expiresIn: DURACION_ACCESO });
}

export function verificarTokenAcceso(token: string): CargaToken {
  let carga: unknown;
  try {
    carga = jwt.verify(token, configuracion.JWT_SECRETO);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      // Único 401 que el cliente resuelve renovando con /api/auth/renovar
      throw new ErrorHttp(401, 'La sesión expiró', 'TOKEN_VENCIDO');
    }
    throw sesionInvalida();
  }
  const { id, v } = carga as Partial<CargaToken>;
  if (typeof id !== 'string' || typeof v !== 'number') throw sesionInvalida();
  return { id, v };
}

async function crearTokenRenovacion(usuario: { id: string; tokenVersion: number }, agenteUsuario: string) {
  const token = generarToken();
  await obtenerPrisma().tokenRenovacion.create({
    data: {
      usuarioId: usuario.id,
      tokenHash: hashearToken(token),
      tokenVersion: usuario.tokenVersion,
      venceEn: new Date(Date.now() + DIAS_RENOVACION * DIA_MS),
      agenteUsuario: agenteUsuario.slice(0, 255) || null,
    },
  });
  return token;
}

export async function emitirSesion(usuario: UsuarioAutenticado, agenteUsuario = '') {
  return {
    tokenAcceso: firmarTokenAcceso(usuario),
    tokenRenovacion: await crearTokenRenovacion(usuario, agenteUsuario),
  };
}

// Sube tokenVersion (invalida los tokens de acceso) y revoca todos los de renovación.
export async function revocarTodasLasSesiones(usuarioId: string) {
  const prisma = obtenerPrisma();
  await prisma.$transaction([
    prisma.usuario.update({ where: { id: usuarioId }, data: { tokenVersion: { increment: 1 } } }),
    prisma.tokenRenovacion.updateMany({ where: { usuarioId, revocadoEn: null }, data: { revocadoEn: new Date() } }),
  ]);
}

export async function rotarTokenRenovacion(token: string, agenteUsuario = '') {
  const prisma = obtenerPrisma();
  const guardado = await prisma.tokenRenovacion.findUnique({ where: { tokenHash: hashearToken(token) } });
  if (!guardado) throw sesionInvalida();

  if (guardado.revocadoEn) {
    // Revocado por logout: ya no sirve
    if (!guardado.rotadoEn) throw sesionInvalida();
    if (Date.now() - guardado.rotadoEn.getTime() > VENTANA_REUSO_MS) {
      // Un token ya rotado que vuelve a aparecer: puede haber sido robado
      await revocarTodasLasSesiones(guardado.usuarioId);
      throw new ErrorHttp(401, 'La sesión ya no es válida. Ingresá de nuevo.', 'TOKEN_REUSADO');
    }
    // Renovación simultánea: se emite un par nuevo sin cerrar las demás
  }

  if (guardado.venceEn <= new Date()) {
    throw new ErrorHttp(401, 'La sesión venció. Ingresá de nuevo.', 'SESION_VENCIDA');
  }

  const usuario = await cargarUsuarioConAcceso(guardado.usuarioId);
  if (!usuario) throw sesionInvalida();
  if (guardado.tokenVersion !== usuario.tokenVersion) {
    throw new ErrorHttp(401, 'La sesión ya no es válida. Ingresá de nuevo.', 'SESION_REVOCADA');
  }
  if (!puedeEntrar(usuario)) {
    throw new ErrorHttp(401, 'No tenés ninguna empresa activa', 'SIN_EMPRESA_ACTIVA');
  }

  if (!guardado.revocadoEn) {
    // Con revocadoEn: null en el where, si otra request lo rotó recién no se pisa su fecha
    const ahora = new Date();
    await prisma.tokenRenovacion.updateMany({
      where: { id: guardado.id, revocadoEn: null },
      data: { revocadoEn: ahora, rotadoEn: ahora },
    });
  }

  return { usuario, ...(await emitirSesion(usuario, agenteUsuario)) };
}

export async function revocarTokenRenovacion(token: string) {
  await obtenerPrisma().tokenRenovacion.updateMany({
    where: { tokenHash: hashearToken(token), revocadoEn: null },
    data: { revocadoEn: new Date() },
  });
}
