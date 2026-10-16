import type { Request, Response } from 'express';
import { z } from 'zod';
import type { RolMembresia } from '../generated/prisma/enums';
import { filtroPasajerosVisibles, gestionaEmpresa } from '../services/visibilidadService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Conductores y padres de la empresa: son usuarios con membresía de ese rol.
 * El alta es por invitación (POST /api/invitaciones); acá se listan y se activan o desactivan.
 */

export const esquemaParamsUsuario = z.object({ usuarioId: z.string().uuid('Id inválido') });
export const esquemaCambiarActiva = z.object({ activa: z.boolean() });

const contexto = (req: Request) => {
  if (!req.usuario || !req.empresaActiva) throw noAutenticado();
  return { usuario: req.usuario, empresa: req.empresaActiva };
};

const datosUsuario = { select: { id: true, nombre: true, apellido: true, email: true, telefono: true } };

export async function listarConductores(req: Request, res: Response) {
  const { empresa } = contexto(req);
  const membresias = await obtenerPrisma().membresia.findMany({
    where: { empresaId: empresa.id, rol: 'conductor' },
    include: {
      usuario: {
        select: {
          ...datosUsuario.select,
          recorridosComoConductor: { where: { empresaId: empresa.id }, select: { id: true, nombre: true, activo: true } },
        },
      },
    },
    orderBy: [{ usuario: { apellido: 'asc' } }, { usuario: { nombre: 'asc' } }],
  });
  res.json(
    membresias.map(({ usuario: { recorridosComoConductor, ...usuario }, activa }) => ({
      ...usuario,
      activa,
      recorridos: recorridosComoConductor,
    })),
  );
}

/**
 * Padres: la empresa ve todos; el conductor, los padres de los pasajeros de sus recorridos.
 * Cada uno con sus hijos dentro de la empresa.
 */
export async function listarPadres(req: Request, res: Response) {
  const { usuario, empresa } = contexto(req);
  const filtroHijos = filtroPasajerosVisibles(usuario, empresa);
  const membresias = await obtenerPrisma().membresia.findMany({
    where: {
      empresaId: empresa.id,
      rol: 'padre',
      ...(gestionaEmpresa(usuario, empresa) ? {} : { usuario: { hijos: { some: { pasajero: filtroHijos } } } }),
    },
    include: {
      usuario: {
        select: {
          ...datosUsuario.select,
          hijos: {
            where: { pasajero: filtroHijos },
            select: { parentesco: true, pasajero: { select: { id: true, nombre: true, apellido: true, activo: true } } },
          },
        },
      },
    },
    orderBy: [{ usuario: { apellido: 'asc' } }, { usuario: { nombre: 'asc' } }],
  });
  res.json(
    membresias.map(({ usuario: { hijos, ...datos }, activa }) => ({
      ...datos,
      activa,
      hijos: hijos.map((h) => ({ ...h.pasajero, parentesco: h.parentesco })),
    })),
  );
}

// Activar o desactivar la membresía (no borra al usuario: puede estar en otras empresas).
export function cambiarMembresia(rol: RolMembresia) {
  return async (req: Request, res: Response) => {
    const { empresa } = contexto(req);
    const { usuarioId } = req.params as z.infer<typeof esquemaParamsUsuario>;
    const { activa } = req.body as z.infer<typeof esquemaCambiarActiva>;
    const resultado = await obtenerPrisma().membresia.updateMany({
      where: { usuarioId, empresaId: empresa.id, rol },
      data: { activa },
    });
    if (resultado.count === 0) throw new ErrorHttp(404, 'No está en esta empresa con ese rol', 'NO_ENCONTRADO');
    res.json({ usuarioId, rol, activa });
  };
}
