import type { Request, Response } from 'express';
import { z } from 'zod';
import { RolMembresia } from '../generated/prisma/enums';
import { enviarCorreo } from '../services/correoService';
import { configuracion } from '../utils/configuracion';
import { hashearContrasena } from '../utils/contrasenas';
import { ErrorHttp, noAutenticado, sinPermiso } from '../utils/errores';
import { esquemaContrasena } from '../utils/politicaContrasena';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken, hashearToken } from '../utils/tokens';

export const DIAS_VIGENCIA_INVITACION = 7;
const DIA_MS = 24 * 60 * 60 * 1000;

const NOMBRES_ROL: Record<RolMembresia, string> = {
  empresa: 'administrador de la empresa',
  conductor: 'conductor',
  padre: 'padre, madre o tutor',
};

export const esquemaCrearInvitacion = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido').max(200),
  telefono: z.string().trim().max(30).optional(),
  rol: z.enum(RolMembresia),
});

export const esquemaTokenInvitacion = z.object({ token: z.string().min(1).max(200) });

export const esquemaAceptarInvitacion = z.object({
  token: z.string().min(1).max(200),
  // Obligatorios solo si el email todavía no tiene usuario
  nombre: z.string().trim().min(1).max(100).optional(),
  apellido: z.string().trim().min(1).max(100).optional(),
  telefono: z.string().trim().max(30).optional(),
  contrasena: esquemaContrasena.optional(),
});

/**
 * Crea una invitación en la empresa activa y la manda por email.
 * - Admin del sistema y rol empresa: cualquier rol.
 * - Conductor: solo puede invitar padres.
 */
export async function crearInvitacion(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresa = req.empresaActiva;
  if (!usuario || !empresa) throw noAutenticado();
  const datos = req.body as z.infer<typeof esquemaCrearInvitacion>;

  const puedeCualquierRol = usuario.esAdminSistema || empresa.roles.includes('empresa');
  if (!puedeCualquierRol && datos.rol !== 'padre') {
    throw sinPermiso('Un conductor solo puede invitar padres', 'ROL_NO_PERMITIDO');
  }

  const prisma = obtenerPrisma();
  const datosEmpresa = await prisma.empresa.findUniqueOrThrow({ where: { id: empresa.id } });
  if (datosEmpresa.estado !== 'activa') {
    throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');
  }

  const token = generarToken();
  const invitacion = await prisma.invitacion.create({
    data: {
      empresaId: empresa.id,
      email: datos.email,
      telefono: datos.telefono,
      rol: datos.rol,
      token: hashearToken(token),
      invitadoPorId: usuario.id,
      venceEn: new Date(Date.now() + DIAS_VIGENCIA_INVITACION * DIA_MS),
    },
  });

  const link = `${configuracion.FRONTEND_URL}/invitacion?token=${encodeURIComponent(token)}`;
  await enviarCorreo({
    para: datos.email,
    asunto: `Te invitaron a ${datosEmpresa.razonSocial}`,
    texto:
      `${usuario.nombre} ${usuario.apellido} te invitó a sumarte a ${datosEmpresa.razonSocial} ` +
      `como ${NOMBRES_ROL[datos.rol]}.\n\nPara aceptar entrá a este link (vence en ${DIAS_VIGENCIA_INVITACION} días):\n${link}`,
  });

  res.status(201).json({
    id: invitacion.id,
    email: invitacion.email,
    rol: invitacion.rol,
    venceEn: invitacion.venceEn,
  });
}

async function buscarPorToken(token: string) {
  const invitacion = await obtenerPrisma().invitacion.findUnique({
    where: { token: hashearToken(token) },
    include: { empresa: { select: { razonSocial: true, estado: true } } },
  });
  if (!invitacion) throw new ErrorHttp(404, 'La invitación no existe', 'INVITACION_INEXISTENTE');
  return invitacion;
}

// Pública: la usa la pantalla de aceptar para saber qué mostrar.
export async function consultarInvitacion(req: Request, res: Response) {
  const { token } = req.params as z.infer<typeof esquemaTokenInvitacion>;
  const invitacion = await buscarPorToken(token);
  const usuarioExistente = invitacion.email
    ? Boolean(await obtenerPrisma().usuario.findUnique({ where: { email: invitacion.email }, select: { id: true } }))
    : false;

  res.json({
    empresa: invitacion.empresa.razonSocial,
    rol: invitacion.rol,
    email: invitacion.email,
    vencida: invitacion.venceEn <= new Date(),
    aceptada: Boolean(invitacion.aceptadaEn),
    usuarioExistente,
  });
}

/**
 * Acepta una invitación. Si el email ya tiene usuario se le suma la membresía
 * (o se reactiva si la tenía); si no, se crea el usuario con nombre, apellido y contraseña.
 */
export async function aceptarInvitacion(req: Request, res: Response) {
  const datos = req.body as z.infer<typeof esquemaAceptarInvitacion>;
  const invitacion = await buscarPorToken(datos.token);

  if (invitacion.aceptadaEn) throw new ErrorHttp(409, 'La invitación ya fue usada', 'INVITACION_USADA');
  if (invitacion.venceEn <= new Date()) throw new ErrorHttp(410, 'La invitación venció', 'INVITACION_VENCIDA');
  if (invitacion.empresa.estado !== 'activa') {
    throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');
  }
  if (!invitacion.email) throw new ErrorHttp(400, 'La invitación no tiene email', 'INVITACION_SIN_EMAIL');
  const email = invitacion.email;

  const prisma = obtenerPrisma();
  const existente = await prisma.usuario.findUnique({ where: { email } });
  if (!existente && (!datos.nombre || !datos.apellido || !datos.contrasena)) {
    throw new ErrorHttp(400, 'Completá nombre, apellido y contraseña', 'DATOS_INCOMPLETOS');
  }
  const passwordHash = existente ? null : await hashearContrasena(datos.contrasena as string);

  await prisma.$transaction(async (tx) => {
    // Un solo uso: si otra request la aceptó recién, se corta acá
    const marcada = await tx.invitacion.updateMany({
      where: { id: invitacion.id, aceptadaEn: null },
      data: { aceptadaEn: new Date() },
    });
    if (marcada.count !== 1) throw new ErrorHttp(409, 'La invitación ya fue usada', 'INVITACION_USADA');

    const usuario =
      existente ??
      (await tx.usuario.create({
        data: {
          nombre: datos.nombre as string,
          apellido: datos.apellido as string,
          email,
          telefono: datos.telefono ?? invitacion.telefono,
          passwordHash: passwordHash as string,
        },
      }));

    await tx.membresia.upsert({
      where: { usuarioId_empresaId_rol: { usuarioId: usuario.id, empresaId: invitacion.empresaId, rol: invitacion.rol } },
      update: { activa: true },
      create: {
        usuarioId: usuario.id,
        empresaId: invitacion.empresaId,
        rol: invitacion.rol,
        creadaPorId: invitacion.invitadoPorId,
      },
    });
  });

  res.status(201).json({ usuarioNuevo: !existente, empresa: invitacion.empresa.razonSocial, rol: invitacion.rol });
}
