import type { Request, Response } from 'express';
import { z } from 'zod';
import type { FranjaPrecio } from '../generated/prisma/client';
import { ErrorHttp } from '../utils/errores';
import { esquemaFecha, fechaATexto } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaFranja = z
  .object({
    desdePasajeros: z.number().int().min(0),
    // null = sin tope
    hastaPasajeros: z.number().int().min(0).nullable(),
    precioMensual: z.number().nonnegative().max(999_999_999),
    // Siempre dólares: el mismo precio en todos los países
    moneda: z.literal('USD').default('USD'),
    vigenteDesde: esquemaFecha,
    vigenteHasta: esquemaFecha.nullable().optional(),
  })
  .refine((f) => f.hastaPasajeros === null || f.hastaPasajeros >= f.desdePasajeros, {
    path: ['hastaPasajeros'],
    message: 'Tiene que ser mayor o igual que "desde"',
  })
  .refine((f) => !f.vigenteHasta || f.vigenteHasta >= f.vigenteDesde, {
    path: ['vigenteHasta'],
    message: 'Tiene que ser posterior a "vigente desde"',
  });

type DatosFranja = z.infer<typeof esquemaFranja>;

export const datosFranja = (franja: FranjaPrecio) => ({
  id: franja.id,
  desdePasajeros: franja.desdePasajeros,
  hastaPasajeros: franja.hastaPasajeros,
  precioMensual: franja.precioMensual.toString(),
  moneda: franja.moneda,
  vigenteDesde: fechaATexto(franja.vigenteDesde),
  vigenteHasta: fechaATexto(franja.vigenteHasta),
});

/**
 * Dos franjas con vigencias que se pisan no pueden cubrir la misma cantidad de pasajeros:
 * para cada cantidad y fecha tiene que haber una sola franja.
 */
async function verificarSuperposicion(datos: DatosFranja, excluirId?: string) {
  const SIN_TOPE = Number.MAX_SAFE_INTEGER;
  const FECHA_MAXIMA = new Date('9999-12-31');
  const candidatas = await obtenerPrisma().franjaPrecio.findMany({
    where: {
      ...(excluirId ? { id: { not: excluirId } } : {}),
      vigenteDesde: { lte: datos.vigenteHasta ?? FECHA_MAXIMA },
      OR: [{ vigenteHasta: null }, { vigenteHasta: { gte: datos.vigenteDesde } }],
    },
  });
  const hasta = datos.hastaPasajeros ?? SIN_TOPE;
  const choca = candidatas.find(
    (f) => f.desdePasajeros <= hasta && (f.hastaPasajeros ?? SIN_TOPE) >= datos.desdePasajeros,
  );
  if (choca) {
    throw new ErrorHttp(
      409,
      `Se superpone con la franja de ${choca.desdePasajeros} a ${choca.hastaPasajeros ?? 'más'} pasajeros vigente en esas fechas`,
      'FRANJA_SUPERPUESTA',
    );
  }
}

export async function listarFranjas(_req: Request, res: Response) {
  const franjas = await obtenerPrisma().franjaPrecio.findMany({
    orderBy: [{ vigenteDesde: 'desc' }, { desdePasajeros: 'asc' }],
  });
  res.json(franjas.map(datosFranja));
}

export async function crearFranja(req: Request, res: Response) {
  const datos = req.body as DatosFranja;
  await verificarSuperposicion(datos);
  const franja = await obtenerPrisma().franjaPrecio.create({ data: datos });
  res.status(201).json(datosFranja(franja));
}

async function buscarFranja(id: string) {
  const franja = await obtenerPrisma().franjaPrecio.findUnique({ where: { id } });
  if (!franja) throw new ErrorHttp(404, 'Franja no encontrada', 'NO_ENCONTRADO');
  return franja;
}

export async function actualizarFranja(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarFranja(id);
  const datos = req.body as DatosFranja;
  await verificarSuperposicion(datos, id);
  const franja = await obtenerPrisma().franjaPrecio.update({ where: { id }, data: datos });
  res.json(datosFranja(franja));
}

// Una franja ya usada en un periodo no se borra: se le pone fin de vigencia.
export async function eliminarFranja(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarFranja(id);
  const usos = await obtenerPrisma().periodoSuscripcion.count({ where: { franjaId: id } });
  if (usos > 0) {
    throw new ErrorHttp(409, 'La franja ya se usó en periodos cobrados; ponele fecha de fin de vigencia', 'EN_USO');
  }
  await obtenerPrisma().franjaPrecio.delete({ where: { id } });
  res.status(204).end();
}
