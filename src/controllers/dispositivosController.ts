import type { Request, Response } from 'express';
import { z } from 'zod';
import { Plataforma } from '../generated/prisma/enums';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaRegistrarDispositivo = z.object({
  plataforma: z.enum(Plataforma),
  tokenPush: z.string().trim().min(10).max(255),
});

export const esquemaBorrarDispositivo = z.object({ tokenPush: z.string().trim().min(10).max(255) });

/**
 * Registra el token de push del celular del usuario. El token es único: si el mismo
 * celular lo tenía registrado otro usuario (cerró sesión y entró otro), pasa a este.
 */
export async function registrarDispositivo(req: Request, res: Response) {
  if (!req.usuario) throw noAutenticado();
  const { plataforma, tokenPush } = req.body as z.infer<typeof esquemaRegistrarDispositivo>;
  const dispositivo = await obtenerPrisma().dispositivo.upsert({
    where: { tokenPush },
    update: { usuarioId: req.usuario.id, plataforma, ultimoUso: new Date() },
    create: { usuarioId: req.usuario.id, plataforma, tokenPush },
  });
  res.status(201).json({ id: dispositivo.id, plataforma: dispositivo.plataforma, ultimoUso: dispositivo.ultimoUso });
}

// Al cerrar sesión: ese celular deja de recibir avisos de este usuario.
export async function borrarDispositivo(req: Request, res: Response) {
  if (!req.usuario) throw noAutenticado();
  const { tokenPush } = req.body as z.infer<typeof esquemaBorrarDispositivo>;
  const borrados = await obtenerPrisma().dispositivo.deleteMany({ where: { tokenPush, usuarioId: req.usuario.id } });
  if (borrados.count === 0) throw new ErrorHttp(404, 'Dispositivo no encontrado', 'NO_ENCONTRADO');
  res.status(204).end();
}
