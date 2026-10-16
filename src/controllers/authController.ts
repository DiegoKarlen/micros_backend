import type { Request, Response } from 'express';
import { z } from 'zod';
import { cargarUsuarioConAcceso, puedeEntrar } from '../services/accesoService';
import { enviarCorreo } from '../services/correoService';
import {
  emitirSesion,
  revocarTodasLasSesiones,
  revocarTokenRenovacion,
  rotarTokenRenovacion,
} from '../services/sesionService';
import { datosDelUsuario } from './perfilController';
import { configuracion } from '../utils/configuracion';
import { hashearContrasena, verificarContrasena } from '../utils/contrasenas';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import {
  limpiarFallosLogin,
  permitirRecuperacion,
  registrarFalloLogin,
  registrarRecuperacion,
  verificarLogin,
} from '../utils/intentosAcceso';
import { esquemaContrasena } from '../utils/politicaContrasena';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken, hashearToken } from '../utils/tokens';

const HORA_MS = 60 * 60 * 1000;
const MENSAJE_RECUPERACION =
  'Si el email está registrado, te enviamos un link para elegir una contraseña nueva. Vence en 1 hora.';

const esquemaEmail = z.string().trim().toLowerCase().email('Email inválido').max(200);

export const esquemaLogin = z.object({ email: esquemaEmail, contrasena: z.string().min(1).max(200) });
export const esquemaTokenRenovacion = z.object({ tokenRenovacion: z.string().min(1).max(200) });
export const esquemaRecuperar = z.object({ email: esquemaEmail });
export const esquemaRestablecer = z.object({ token: z.string().min(1).max(200), contrasenaNueva: esquemaContrasena });

const ipDe = (req: Request) => String(req.ip ?? req.socket.remoteAddress ?? 'desconocida').replace(/^::ffff:/, '');
const agenteDe = (req: Request) => req.get('user-agent') ?? '';

export async function login(req: Request, res: Response) {
  const { email, contrasena } = req.body as z.infer<typeof esquemaLogin>;
  const ip = ipDe(req);

  const bloqueo = verificarLogin(email, ip);
  if (bloqueo.bloqueado) {
    const minutos = Math.max(1, Math.ceil(bloqueo.segundosRestantes / 60));
    res.status(429).json({
      error: `Demasiados intentos. Probá de nuevo en ${minutos} minutos.`,
      codigo: 'LOGIN_BLOQUEADO',
      segundosRestantes: bloqueo.segundosRestantes,
    });
    return;
  }

  const prisma = obtenerPrisma();
  const encontrado = await prisma.usuario.findUnique({ where: { email } });
  if (!encontrado || !(await verificarContrasena(contrasena, encontrado.passwordHash))) {
    registrarFalloLogin(email, ip);
    throw new ErrorHttp(401, 'Email o contraseña incorrectos', 'CREDENCIALES_INVALIDAS');
  }
  if (!encontrado.activo) throw new ErrorHttp(403, 'El usuario está desactivado', 'USUARIO_INACTIVO');

  const usuario = await cargarUsuarioConAcceso(encontrado.id);
  if (!usuario || !puedeEntrar(usuario)) {
    throw new ErrorHttp(403, 'No tenés ninguna empresa activa', 'SIN_EMPRESA_ACTIVA');
  }

  limpiarFallosLogin(email);
  await prisma.usuario.update({ where: { id: usuario.id }, data: { ultimoAcceso: new Date() } });

  res.json({ usuario: datosDelUsuario(usuario), ...(await emitirSesion(usuario, agenteDe(req))) });
}

export async function renovar(req: Request, res: Response) {
  const { tokenRenovacion } = req.body as z.infer<typeof esquemaTokenRenovacion>;
  const sesion = await rotarTokenRenovacion(tokenRenovacion, agenteDe(req));
  res.json({
    usuario: datosDelUsuario(sesion.usuario),
    tokenAcceso: sesion.tokenAcceso,
    tokenRenovacion: sesion.tokenRenovacion,
  });
}

export async function logout(req: Request, res: Response) {
  const { tokenRenovacion } = req.body as z.infer<typeof esquemaTokenRenovacion>;
  await revocarTokenRenovacion(tokenRenovacion);
  res.status(204).end();
}

export async function logoutTodas(req: Request, res: Response) {
  if (!req.usuario) throw noAutenticado();
  await revocarTodasLasSesiones(req.usuario.id);
  res.status(204).end();
}

// Siempre responde lo mismo, exista o no el email, para no revelar quién está registrado.
export async function recuperarContrasena(req: Request, res: Response) {
  const { email } = req.body as z.infer<typeof esquemaRecuperar>;
  const ip = ipDe(req);

  if (permitirRecuperacion(email, ip)) {
    registrarRecuperacion(email, ip);
    const prisma = obtenerPrisma();
    const usuario = await prisma.usuario.findUnique({ where: { email } });
    if (usuario?.activo) {
      const token = generarToken();
      // Un pedido nuevo anula los anteriores sin usar
      await prisma.$transaction([
        prisma.recuperacionContrasena.updateMany({
          where: { usuarioId: usuario.id, usadoEn: null },
          data: { usadoEn: new Date() },
        }),
        prisma.recuperacionContrasena.create({
          data: { usuarioId: usuario.id, tokenHash: hashearToken(token), venceEn: new Date(Date.now() + HORA_MS) },
        }),
      ]);
      const link = `${configuracion.FRONTEND_URL}/restablecer-contrasena?token=${encodeURIComponent(token)}`;
      await enviarCorreo({
        para: usuario.email,
        asunto: 'Recuperación de contraseña',
        texto: `Hola ${usuario.nombre}:\n\nPara elegir una contraseña nueva entrá a este link (vence en 1 hora):\n${link}\n\nSi no lo pediste, ignorá este correo.`,
      });
    }
  }

  res.json({ mensaje: MENSAJE_RECUPERACION });
}

export async function restablecerContrasena(req: Request, res: Response) {
  const { token, contrasenaNueva } = req.body as z.infer<typeof esquemaRestablecer>;
  const prisma = obtenerPrisma();

  const pedido = await prisma.recuperacionContrasena.findUnique({
    where: { tokenHash: hashearToken(token) },
    include: { usuario: true },
  });
  if (!pedido || pedido.usadoEn || pedido.venceEn <= new Date() || !pedido.usuario.activo) {
    throw new ErrorHttp(400, 'El link no es válido o ya venció', 'TOKEN_INVALIDO');
  }

  const passwordHash = await hashearContrasena(contrasenaNueva);
  const ahora = new Date();
  await prisma.$transaction(async (tx) => {
    // Un solo uso: si otra request lo usó recién, no se cambia dos veces
    const marcado = await tx.recuperacionContrasena.updateMany({
      where: { id: pedido.id, usadoEn: null },
      data: { usadoEn: ahora },
    });
    if (marcado.count !== 1) throw new ErrorHttp(400, 'El link no es válido o ya venció', 'TOKEN_INVALIDO');
    // Cambia la contraseña y cierra todas las sesiones abiertas
    await tx.usuario.update({
      where: { id: pedido.usuarioId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await tx.tokenRenovacion.updateMany({
      where: { usuarioId: pedido.usuarioId, revocadoEn: null },
      data: { revocadoEn: ahora },
    });
  });
  limpiarFallosLogin(pedido.usuario.email);

  res.json({ mensaje: 'Contraseña actualizada. Ya podés ingresar.' });
}
