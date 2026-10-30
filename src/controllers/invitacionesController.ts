import type { Request, Response } from 'express';
import { z } from 'zod';
import { RolMembresia } from '../generated/prisma/enums';
import { crearYEnviarInvitacion, datosInvitacion, DIAS_VIGENCIA_INVITACION, linkDeInvitacion } from '../services/invitacionService';
import { filtroPasajerosVisibles, gestionaEmpresa } from '../services/visibilidadService';
import { hashearContrasena, verificarContrasena } from '../utils/contrasenas';
import { ErrorHttp, noAutenticado, sinPermiso } from '../utils/errores';
import { esquemaEmail, esquemaId, esquemaTelefono, esquemaTextoOpcional } from '../utils/esquemas';
import { esquemaContrasena } from '../utils/politicaContrasena';
import { obtenerPrisma } from '../utils/prisma';
import { generarToken, hashearToken } from '../utils/tokens';

// Con email, celular o los dos: sin email se comparte el link (por ejemplo, por WhatsApp)
export const esquemaCrearInvitacion = z
  .object({
    nombre: esquemaTextoOpcional(150),
    email: esquemaEmail.optional(),
    telefono: esquemaTelefono.optional(),
    rol: z.enum(RolMembresia),
    // Solo para rol padre: al aceptar queda vinculado con este pasajero
    pasajeroId: esquemaId.optional(),
    parentesco: esquemaTextoOpcional(50),
  })
  .refine((d) => d.email || d.telefono, { message: 'Indicá el email o el celular', path: ['email'] });

export const esquemaListarInvitaciones = z.object({ rol: z.enum(RolMembresia).optional() });

export const esquemaTokenInvitacion = z.object({ token: z.string().min(1).max(200) });

export const esquemaAceptarInvitacion = z.object({
  token: z.string().min(1).max(200),
  // Solo si la invitación no tiene email (se compartió por link): con qué email entra
  email: esquemaEmail.optional(),
  // Obligatorios solo si el email todavía no tiene usuario
  nombre: z.string().trim().min(1).max(100).optional(),
  apellido: z.string().trim().min(1).max(100).optional(),
  telefono: z.string().trim().max(30).optional(),
  contrasena: esquemaContrasena.optional(),
});

/**
 * Crea una invitación en la empresa activa y la manda por email (si tiene); vuelve con el link.
 * - Admin del sistema y rol empresa: cualquier rol; para padres, pasajeroId opcional.
 * - Conductor: solo padres, y con pasajeroId de un pasajero de sus recorridos.
 * - Padre: solo otro familiar de uno de sus hijos ("Sumar a otro familiar" en la app).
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
  // El link solo se devuelve a quien invita, para que lo comparta
  res.status(201).json({ ...datosInvitacion(invitacion), link: invitacion.link });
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

/**
 * Un link nuevo para una invitación pendiente (el token en claro no se guarda, así que se
 * cambia: el link anterior deja de andar) y otros 7 días de vigencia. Mismos permisos que cancelar.
 */
export async function nuevoLinkDeInvitacion(req: Request, res: Response) {
  const usuario = req.usuario;
  const empresa = req.empresaActiva;
  if (!usuario || !empresa) throw noAutenticado();
  const token = generarToken();
  const actualizadas = await obtenerPrisma().invitacion.updateMany({
    where: {
      id: req.params.id as string,
      empresaId: empresa.id,
      aceptadaEn: null,
      ...(gestionaEmpresa(usuario, empresa) ? {} : { invitadoPorId: usuario.id }),
    },
    data: { token: hashearToken(token), venceEn: new Date(Date.now() + DIAS_VIGENCIA_INVITACION * 24 * 60 * 60 * 1000) },
  });
  if (actualizadas.count === 0) throw new ErrorHttp(404, 'Invitación no encontrada o ya aceptada', 'NO_ENCONTRADO');
  res.json({ link: linkDeInvitacion(token) });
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
    // Se compartió por link: la persona elige con qué email entra
    pideEmail: !invitacion.email,
  });
}

/**
 * Acepta una invitación. Si el email ya tiene usuario se le suma la membresía
 * (o se reactiva si la tenía); si no, se crea el usuario con nombre, apellido y contraseña.
 * Si la invitación no tenía email (se compartió el link), el email lo pone quien acepta y, si ya
 * tiene usuario, tiene que poner su contraseña (el link solo no alcanza para sumarse a esa cuenta).
 * Un padre se vincula además con los hijos de sus otras invitaciones pendientes en la empresa
 * (mismo celular o email), y un conductor invitado con su camioneta queda como su chofer habitual.
 */
export async function aceptarInvitacion(req: Request, res: Response) {
  const datos = req.body as z.infer<typeof esquemaAceptarInvitacion>;
  const invitacion = await buscarPorToken(datos.token);

  if (invitacion.aceptadaEn) throw new ErrorHttp(409, 'La invitación ya fue usada', 'INVITACION_USADA');
  if (invitacion.venceEn <= new Date()) throw new ErrorHttp(410, 'La invitación venció', 'INVITACION_VENCIDA');
  if (invitacion.empresa.estado !== 'activa') {
    throw new ErrorHttp(409, 'La empresa no está activa', 'EMPRESA_INACTIVA');
  }
  const email = invitacion.email ?? datos.email;
  if (!email) throw new ErrorHttp(400, 'Indicá tu email', 'EMAIL_REQUERIDO');

  const prisma = obtenerPrisma();
  const existente = await prisma.usuario.findUnique({ where: { email } });
  if (existente && !invitacion.email) {
    if (!datos.contrasena || !(await verificarContrasena(datos.contrasena, existente.passwordHash))) {
      throw new ErrorHttp(401, 'Ese email ya tiene cuenta: poné su contraseña para sumarte', 'CONTRASENA_INCORRECTA');
    }
  }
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

    // Invitación de padre con pasajero: queda vinculado (si el pasajero sigue en la empresa), y
    // también con los de sus otras invitaciones pendientes (hermanos: un solo link alcanza)
    if (invitacion.rol === 'padre') {
      // Mismo celular (solo los dígitos: "099 123 456" = "099123456") o mismo email
      const digitos = (telefono: string | null) => telefono?.replace(/\D/g, '') || null;
      const mismoContacto = (otra: { telefono: string | null; email: string | null }) =>
        (digitos(invitacion.telefono) !== null && digitos(otra.telefono) === digitos(invitacion.telefono)) ||
        (invitacion.email !== null && otra.email === invitacion.email);
      const pendientes = await tx.invitacion.findMany({
        where: { empresaId: invitacion.empresaId, rol: 'padre', aceptadaEn: null, venceEn: { gt: new Date() }, id: { not: invitacion.id } },
      });
      const otras = pendientes.filter(mismoContacto);
      if (otras.length) {
        await tx.invitacion.updateMany({ where: { id: { in: otras.map((o) => o.id) } }, data: { aceptadaEn: new Date() } });
      }
      for (const { pasajeroId, parentesco } of [invitacion, ...otras]) {
        if (!pasajeroId) continue;
        const pasajero = await tx.pasajero.findFirst({ where: { id: pasajeroId, empresaId: invitacion.empresaId }, select: { id: true } });
        if (pasajero) {
          await tx.padrePasajero.upsert({
            where: { padreId_pasajeroId: { padreId: usuario.id, pasajeroId: pasajero.id } },
            update: {},
            create: { padreId: usuario.id, pasajeroId: pasajero.id, parentesco },
          });
        }
      }
    }

    // Conductor invitado con su camioneta: chofer habitual y conductor de sus recorridos sin conductor
    if (invitacion.rol === 'conductor' && invitacion.camionetaId) {
      const camioneta = await tx.camioneta.findFirst({ where: { id: invitacion.camionetaId, empresaId: invitacion.empresaId } });
      if (camioneta) {
        if (!camioneta.conductorHabitualId) {
          await tx.camioneta.update({ where: { id: camioneta.id }, data: { conductorHabitualId: usuario.id } });
        }
        await tx.recorrido.updateMany({ where: { camionetaId: camioneta.id, conductorId: null }, data: { conductorId: usuario.id } });
      }
    }
  });

  res.status(201).json({ usuarioNuevo: !existente, empresa: invitacion.empresa.razonSocial, rol: invitacion.rol });
}
