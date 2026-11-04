import type { Request, Response } from 'express';
import { z } from 'zod';
import { avisar } from '../services/avisosService';
import { gestionaEmpresa } from '../services/visibilidadService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaId } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Mensajes de la empresa y del conductor a los padres (de un recorrido o, la empresa, a todos),
 * y respuestas de un padre a quien le escribió. Los mensajes no se borran nunca.
 * Mensajes rápidos: los generales (empresa_id null) más los propios de cada empresa.
 */

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

const noEncontrado = (que = 'Mensaje') => new ErrorHttp(404, `${que} no encontrado`, 'NO_ENCONTRADO');

// ---- Mensajes rápidos ----

export async function listarMensajesRapidos(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const rapidos = await obtenerPrisma().mensajeRapido.findMany({
    where: { OR: [{ empresaId: null }, { empresaId: empresa.id }] },
    orderBy: [{ orden: 'asc' }, { texto: 'asc' }],
  });
  res.json(rapidos.map((r) => ({ id: r.id, texto: r.texto, orden: r.orden, general: r.empresaId === null })));
}

export const esquemaMensajeRapido = z.object({
  texto: z.string().trim().min(2).max(255),
  orden: z.number().int().min(0).max(999).default(0),
});

export async function crearMensajeRapido(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const { texto, orden } = req.body as z.infer<typeof esquemaMensajeRapido>;
  const creado = await obtenerPrisma().mensajeRapido.create({ data: { empresaId: empresa.id, texto, orden } });
  res.status(201).json({ id: creado.id, texto: creado.texto, orden: creado.orden, general: false });
}

// Solo los de la empresa: los generales no se tocan desde una empresa
async function rapidoPropio(id: string, empresaId: string) {
  const rapido = await obtenerPrisma().mensajeRapido.findFirst({ where: { id, empresaId } });
  if (!rapido) throw noEncontrado('Mensaje rápido');
  return rapido;
}

export async function actualizarMensajeRapido(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const rapido = await rapidoPropio(String(req.params.id), empresa.id);
  const { texto, orden } = req.body as z.infer<typeof esquemaMensajeRapido>;
  const actualizado = await obtenerPrisma().mensajeRapido.update({ where: { id: rapido.id }, data: { texto, orden } });
  res.json({ id: actualizado.id, texto: actualizado.texto, orden: actualizado.orden, general: false });
}

// Los mensajes ya mandados con él quedan, sin la referencia
export async function eliminarMensajeRapido(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const rapido = await rapidoPropio(String(req.params.id), empresa.id);
  const prisma = obtenerPrisma();
  await prisma.$transaction([
    prisma.mensaje.updateMany({ where: { mensajeRapidoId: rapido.id }, data: { mensajeRapidoId: null } }),
    prisma.mensajeRapido.delete({ where: { id: rapido.id } }),
  ]);
  res.status(204).end();
}

// ---- Mensajes ----

export const esquemaEnviarMensaje = z
  .object({
    recorridoId: esquemaId.nullish(),
    mensajeRapidoId: esquemaId.optional(),
    texto: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((datos) => datos.texto || datos.mensajeRapidoId, { message: 'Escribí el mensaje o elegí uno rápido', path: ['texto'] });

/**
 * Manda un mensaje a los padres de los chicos activos de un recorrido. El conductor, solo a
 * sus recorridos; la empresa, a uno o (sin recorridoId) a todos los padres de la empresa.
 */
export async function enviarMensaje(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const datos = req.body as z.infer<typeof esquemaEnviarMensaje>;
  const recorridoId = datos.recorridoId ?? null;
  const gestiona = gestionaEmpresa(usuario, empresa);
  const prisma = obtenerPrisma();

  if (!gestiona && !recorridoId) throw new ErrorHttp(400, 'Elegí el recorrido', 'RECORRIDO_REQUERIDO');
  let nombreRecorrido: string | null = null;
  if (recorridoId) {
    const recorrido = await prisma.recorrido.findFirst({
      where: { id: recorridoId, empresaId: empresa.id, ...(gestiona ? {} : { conductorId: usuario.id }) },
      select: { nombre: true },
    });
    if (!recorrido) throw noEncontrado('Recorrido');
    nombreRecorrido = recorrido.nombre;
  }

  let texto = datos.texto ?? '';
  if (datos.mensajeRapidoId) {
    const rapido = await prisma.mensajeRapido.findFirst({
      where: { id: datos.mensajeRapidoId, OR: [{ empresaId: null }, { empresaId: empresa.id }] },
    });
    if (!rapido) throw noEncontrado('Mensaje rápido');
    texto = texto || rapido.texto;
  }

  // Padres con membresía activa de padre en la empresa y algún hijo activo (en ese recorrido)
  const padres = await prisma.padrePasajero.findMany({
    where: {
      pasajero: {
        empresaId: empresa.id,
        activo: true,
        ...(recorridoId ? { recorridos: { some: { recorridoId, activo: true } } } : {}),
      },
      padre: { membresias: { some: { empresaId: empresa.id, rol: 'padre', activa: true } } },
    },
    select: { padreId: true },
    distinct: ['padreId'],
  });
  const destinatarios = padres.map((p) => p.padreId).filter((id) => id !== usuario.id);
  if (!destinatarios.length) throw new ErrorHttp(400, 'No hay padres a quienes mandarle el mensaje', 'SIN_DESTINATARIOS');

  const mensaje = await prisma.mensaje.create({
    data: {
      empresaId: empresa.id,
      autorId: usuario.id,
      recorridoId,
      mensajeRapidoId: datos.mensajeRapidoId ?? null,
      texto,
      destinatarios: { createMany: { data: destinatarios.map((usuarioId) => ({ usuarioId })) } },
    },
  });
  const desde = nombreRecorrido ? `${usuario.nombre} (${nombreRecorrido})` : usuario.nombre;
  await avisar(destinatarios.map((usuarioId) => ({ usuarioId, tipo: 'mensaje', texto: `${desde}: ${texto}`, mensajeId: mensaje.id })));
  res.status(201).json({ id: mensaje.id, texto, recorridoId, destinatarios: destinatarios.length, enviadoEn: mensaje.enviadoEn });
}

export const esquemaAvisarEmpresa = z.object({
  texto: z.string().trim().min(1).max(1000),
  // De qué chico se trata (uno de sus hijos), para que la empresa sepa
  pasajeroId: esquemaId.optional(),
});

/**
 * "Avisar a la empresa" desde la app: un padre les escribe a los responsables de la empresa (por
 * ejemplo, que la dirección de su hijo está mal). Le contestan con las respuestas de siempre.
 */
export async function avisarALaEmpresa(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { texto, pasajeroId } = req.body as z.infer<typeof esquemaAvisarEmpresa>;
  const prisma = obtenerPrisma();
  let sobre = '';
  if (pasajeroId) {
    const hijo = await prisma.pasajero.findFirst({ where: { id: pasajeroId, empresaId: empresa.id, padres: { some: { padreId: usuario.id } } } });
    if (!hijo) throw noEncontrado('Pasajero');
    sobre = ` (${hijo.nombre} ${hijo.apellido})`.replace(' )', ')');
  }
  const responsables = await prisma.membresia.findMany({
    where: { empresaId: empresa.id, rol: 'empresa', activa: true, usuarioId: { not: usuario.id } },
    select: { usuarioId: true },
  });
  if (!responsables.length) throw new ErrorHttp(400, 'La empresa no tiene responsables a quienes avisar', 'SIN_DESTINATARIOS');
  const textoFinal = `${texto}${sobre}`;
  const mensaje = await prisma.mensaje.create({
    data: {
      empresaId: empresa.id,
      autorId: usuario.id,
      texto: textoFinal,
      destinatarios: { createMany: { data: responsables.map((r) => ({ usuarioId: r.usuarioId })) } },
    },
  });
  await avisar(
    responsables.map((r) => ({ usuarioId: r.usuarioId, tipo: 'mensaje' as const, texto: `${usuario.nombre} ${usuario.apellido}: ${textoFinal}`, mensajeId: mensaje.id })),
  );
  res.status(201).json({ id: mensaje.id, texto: textoFinal, destinatarios: responsables.length, enviadoEn: mensaje.enviadoEn });
}

export const esquemaResponder = z.object({ texto: z.string().trim().min(1).max(1000) });

// Un destinatario le contesta a quien le escribió (solo a esa persona)
export async function responderMensaje(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { texto } = req.body as z.infer<typeof esquemaResponder>;
  const prisma = obtenerPrisma();
  const original = await prisma.mensaje.findFirst({
    where: { id: String(req.params.id), empresaId: empresa.id, destinatarios: { some: { usuarioId: usuario.id } } },
  });
  if (!original) throw noEncontrado();

  const respuesta = await prisma.mensaje.create({
    data: {
      empresaId: empresa.id,
      autorId: usuario.id,
      recorridoId: original.recorridoId,
      respuestaAId: original.id,
      texto,
      destinatarios: { create: { usuarioId: original.autorId } },
    },
  });
  await prisma.mensajeDestinatario.updateMany({
    where: { mensajeId: original.id, usuarioId: usuario.id, leidoEn: null },
    data: { leidoEn: new Date() },
  });
  await avisar([
    { usuarioId: original.autorId, tipo: 'mensaje', texto: `${usuario.nombre} ${usuario.apellido} respondió: ${texto}`, mensajeId: respuesta.id },
  ]);
  res.status(201).json({ id: respuesta.id, texto, respuestaAId: original.id, enviadoEn: respuesta.enviadoEn });
}

export const esquemaListarMensajes = z.object({ antes: z.coerce.date().optional() });

/**
 * Los mensajes de la empresa activa que mandó o recibió el usuario, los más nuevos primero.
 * De los que mandó, cuántos destinatarios tuvo y cuántos lo leyeron.
 */
export async function listarMensajes(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const { antes } = esquemaListarMensajes.parse(req.query);
  const mensajes = await obtenerPrisma().mensaje.findMany({
    where: {
      empresaId: empresa.id,
      OR: [{ autorId: usuario.id }, { destinatarios: { some: { usuarioId: usuario.id } } }],
      ...(antes ? { enviadoEn: { lt: antes } } : {}),
    },
    include: {
      autor: { select: { id: true, nombre: true, apellido: true } },
      recorrido: { select: { id: true, nombre: true } },
      respuestaA: { select: { id: true, texto: true } },
      destinatarios: { select: { usuarioId: true, leidoEn: true, usuario: { select: { nombre: true, apellido: true } } } },
    },
    orderBy: { enviadoEn: 'desc' },
    take: 50,
  });

  res.json(
    mensajes.map((m) => {
      const enviado = m.autorId === usuario.id;
      const mio = m.destinatarios.find((d) => d.usuarioId === usuario.id);
      return {
        id: m.id,
        texto: m.texto,
        enviadoEn: m.enviadoEn,
        enviado,
        autor: m.autor,
        recorrido: m.recorrido,
        respuestaA: m.respuestaA,
        ...(enviado
          ? {
              destinatarios: m.destinatarios.length,
              leidos: m.destinatarios.filter((d) => d.leidoEn).length,
              // Una respuesta va a una sola persona: se muestra a quién
              para: m.respuestaAId ? m.destinatarios.map((d) => d.usuario) : undefined,
            }
          : { leidoEn: mio?.leidoEn ?? null }),
      };
    }),
  );
}

// El destinatario lo marca como leído (y el aviso del mensaje también)
export async function marcarMensajeLeido(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const prisma = obtenerPrisma();
  const mensajeId = String(req.params.id);
  const destinatario = await prisma.mensajeDestinatario.findFirst({
    where: { mensajeId, usuarioId: usuario.id, mensaje: { empresaId: empresa.id } },
  });
  if (!destinatario) throw noEncontrado();
  const ahora = new Date();
  await prisma.$transaction([
    prisma.mensajeDestinatario.updateMany({ where: { mensajeId, usuarioId: usuario.id, leidoEn: null }, data: { leidoEn: ahora } }),
    prisma.notificacion.updateMany({ where: { mensajeId, usuarioId: usuario.id, leidaEn: null }, data: { leidaEn: ahora } }),
  ]);
  res.status(204).end();
}
