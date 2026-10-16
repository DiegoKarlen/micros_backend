import type { Request, Response } from 'express';
import { z } from 'zod';
import { RolMembresia } from '../generated/prisma/enums';
import { crearYEnviarInvitacion, datosInvitacion } from '../services/invitacionService';
import { filtroPasajerosVisibles, gestionaEmpresa } from '../services/visibilidadService';
import { hashearContrasena } from '../utils/contrasenas';
import { ErrorHttp, noAutenticado, sinPermiso } from '../utils/errores';
import { esquemaEmail, esquemaId, esquemaTelefono, esquemaTextoOpcional } from '../utils/esquemas';
import { esquemaContrasena } from '../utils/politicaContrasena';
import { obtenerPrisma } from '../utils/prisma';
import { hashearToken } from '../utils/tokens';

export const esquemaCrearInvitacion = z.object({
  email: esquemaEmail,
  telefono: esquemaTelefono.optional(),
  rol: z.enum(RolMembresia),
  // Solo para rol padre: al aceptar queda vinculado con este pasajero
  pasajeroId: esquemaId.optional(),
  parentesco: esquemaTextoOpcional(50),
});

export const esquemaListarInvitaciones = z.object({ rol: z.enum(RolMembresia).optional() });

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
 * - Admin del sistema y rol empresa: cualquier rol; para padres, pasajeroId opcional.
 * - Conductor: solo padres, y con pasajeroId de un pasajero de sus recorridos.
 */
export async function crearInvitacion(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresa = req.empresaActiva;
  if (!usuario || !empresa) throw noAutenticado();
  const datos = req.body as z.infer<typeof esquemaCrearInvitacion>;
  const gestiona = gestionaEmpresa(usuario, empresa);

  if (!gestiona && datos.rol !== 'padre') {
    throw sinPermiso('Un conductor solo puede invitar padres', 'ROL_NO_PERMITIDO');
  }
  if (datos.rol !== 'padre' && datos.pasajeroId) {
    throw new ErrorHttp(400, 'Solo se vincula un pasajero al invitar un padre', 'DATOS_INVALIDOS');
  }
  if (!gestiona && !datos.pasajeroId) {
    throw new ErrorHttp(400, 'Indicá el pasajero del padre que invitás', 'PASAJERO_REQUERIDO');
  }
  if (datos.pasajeroId) {
    const visible = await obtenerPrisma().pasajero.findFirst({
      where: { AND: [{ id: datos.pasajeroId }, filtroPasajerosVisibles(usuario, empresa)] },
      select: { id: true },
    });
    if (!visible) throw new ErrorHttp(404, 'Pasajero no encontrado', 'NO_ENCONTRADO');
  }

  const invitacion = await crearYEnviarInvitacion({ ...datos, empresaId: empresa.id, invitadoPor: usuario });
  res.status(201).json(datosInvitacion(invitacion));
}

// Invitaciones pendientes (sin aceptar): la empresa ve todas; el conductor, las que mandó él.
export async function listarInvitaciones(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresa = req.empresaActiva;
  if (!usuario || !empresa) throw noAutenticado();
  const { rol } = esquemaListarInvitaciones.parse(req.query);
  const invitaciones = await obtenerPrisma().invitacion.findMany({
    where: {
      empresaId: empresa.id,
      aceptadaEn: null,
      ...(rol ? { rol } : {}),
      ...(gestionaEmpresa(usuario, empresa) ? {} : { invitadoPorId: usuario.id }),
    },
    orderBy: { creadaEn: 'desc' },
  });
  res.json(invitaciones.map(datosInvitacion));
}

export async function cancelarInvitacion(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresa = req.empresaActiva;
  if (!usuario || !empresa) throw noAutenticado();
  const borradas = await obtenerPrisma().invitacion.deleteMany({
    where: {
      id: req.params.id as string,
      empresaId: empresa.id,
      aceptadaEn: null,
      ...(gestionaEmpresa(usuario, empresa) ? {} : { invitadoPorId: usuario.id }),
    },
  });
  if (borradas.count === 0) throw new ErrorHttp(404, 'Invitación no encontrada o ya aceptada', 'NO_ENCONTRADO');
  res.status(204).end();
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

    // Invitación de padre con pasajero: queda vinculado (si el pasajero sigue en la empresa)
    if (invitacion.rol === 'padre' && invitacion.pasajeroId) {
      const pasajero = await tx.pasajero.findFirst({
        where: { id: invitacion.pasajeroId, empresaId: invitacion.empresaId },
        select: { id: true },
      });
      if (pasajero) {
        await tx.padrePasajero.upsert({
          where: { padreId_pasajeroId: { padreId: usuario.id, pasajeroId: pasajero.id } },
          update: {},
          create: { padreId: usuario.id, pasajeroId: pasajero.id, parentesco: invitacion.parentesco },
        });
      }
    }
  });

  res.status(201).json({ usuarioNuevo: !existente, empresa: invitacion.empresa.razonSocial, rol: invitacion.rol });
}
