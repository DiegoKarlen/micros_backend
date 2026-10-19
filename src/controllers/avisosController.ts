import type { Request, Response } from 'express';
import { z } from 'zod';
import { TipoAviso } from '../generated/prisma/enums';
import { formatearAviso, MINUTOS_LLEGANDO, TITULOS } from '../services/avisosService';
import { noAutenticado } from '../utils/errores';
import { esquemaId } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Historial de avisos del usuario (lo que le llegó como push) y sus preferencias.
 * Son del usuario, no de una empresa: no usan x-empresa-id.
 */

const usuarioDe = (req: Request) => {
  if (!req.usuario) throw noAutenticado();
  return req.usuario;
};

export const esquemaListarAvisos = z.object({
  antes: z.coerce.date().optional(),
  limite: z.coerce.number().int().min(1).max(100).default(50),
});

// Los más nuevos primero; `antes` pagina hacia atrás
export async function listarAvisos(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const { antes, limite } = esquemaListarAvisos.parse(req.query);
  const prisma = obtenerPrisma();
  const [avisos, noLeidos] = await Promise.all([
    prisma.notificacion.findMany({
      where: { usuarioId: usuario.id, ...(antes ? { enviadaEn: { lt: antes } } : {}) },
      orderBy: { enviadaEn: 'desc' },
      take: limite,
    }),
    prisma.notificacion.count({ where: { usuarioId: usuario.id, leidaEn: null } }),
  ]);
  res.json({ avisos: avisos.map(formatearAviso), noLeidos });
}

export const esquemaMarcarLeidos = z.object({ ids: z.array(esquemaId).max(200).optional() });

// Marca como leídos los avisos indicados, o todos si no vienen ids
export async function marcarLeidos(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const { ids } = req.body as z.infer<typeof esquemaMarcarLeidos>;
  const { count } = await obtenerPrisma().notificacion.updateMany({
    where: { usuarioId: usuario.id, leidaEn: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { leidaEn: new Date() },
  });
  res.json({ marcados: count });
}

const TIPOS = Object.values(TipoAviso);

// Todos los tipos, con lo que eligió el usuario (sin fila = activo y 5 minutos para "llegando")
export async function listarPreferencias(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const guardadas = await obtenerPrisma().preferenciaAviso.findMany({ where: { usuarioId: usuario.id } });
  res.json(
    TIPOS.map((tipo) => {
      const guardada = guardadas.find((p) => p.tipoAviso === tipo);
      return {
        tipo,
        titulo: TITULOS[tipo],
        activo: guardada?.activo ?? true,
        ...(tipo === 'llegando' ? { minutosAnticipacion: guardada?.minutosAnticipacion ?? MINUTOS_LLEGANDO } : {}),
      };
    }),
  );
}

export const esquemaPreferencias = z.object({
  preferencias: z
    .array(
      z.object({
        tipo: z.enum(TipoAviso),
        activo: z.boolean(),
        minutosAnticipacion: z.number().int().min(1).max(30).optional(),
      }),
    )
    .min(1)
    .max(TIPOS.length),
});

export async function guardarPreferencias(req: Request, res: Response) {
  const usuario = usuarioDe(req);
  const { preferencias } = req.body as z.infer<typeof esquemaPreferencias>;
  const prisma = obtenerPrisma();
  await prisma.$transaction(
    preferencias.map(({ tipo, activo, minutosAnticipacion }) =>
      prisma.preferenciaAviso.upsert({
        where: { usuarioId_tipoAviso: { usuarioId: usuario.id, tipoAviso: tipo } },
        update: { activo, ...(minutosAnticipacion ? { minutosAnticipacion } : {}) },
        create: { usuarioId: usuario.id, tipoAviso: tipo, activo, minutosAnticipacion: minutosAnticipacion ?? MINUTOS_LLEGANDO },
      }),
    ),
  );
  await listarPreferencias(req, res);
}
