import type { Request, Response } from 'express';
import { z } from 'zod';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaId, esquemaTextoOpcional } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaCamioneta = z.object({
  // Se guarda en mayúsculas y sin espacios: "ab 123 cd" → "AB123CD"
  patente: z
    .string()
    .trim()
    .transform((patente) => patente.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().min(5, 'Patente inválida').max(10, 'Patente inválida')),
  marcaModelo: esquemaTextoOpcional(100),
  capacidad: z.number().int().min(1, 'Tiene que tener al menos un lugar').max(100),
  // El chofer de siempre (un conductor activo de la empresa); null: sin chofer habitual
  conductorHabitualId: esquemaId.nullable().optional(),
  activa: z.boolean().default(true),
});

// Con el chofer habitual (id, nombre y apellido) para mostrarlo y proponerlo en el asistente
const incluirChofer = { conductorHabitual: { select: { id: true, nombre: true, apellido: true } } } as const;

export async function verificarConductor(empresaId: string, conductorId: string | null | undefined) {
  if (!conductorId) return;
  const membresia = await obtenerPrisma().membresia.findFirst({
    where: { usuarioId: conductorId, empresaId, rol: 'conductor', activa: true },
  });
  if (!membresia) throw new ErrorHttp(400, 'El conductor no es de esta empresa', 'REFERENCIA_INVALIDA');
}

const empresaDe = (req: Request) => {
  if (!req.empresaActiva) throw noAutenticado();
  return req.empresaActiva.id;
};

async function buscarCamioneta(id: string, empresaId: string) {
  const camioneta = await obtenerPrisma().camioneta.findFirst({ where: { id, empresaId } });
  if (!camioneta) throw new ErrorHttp(404, 'Camioneta no encontrada', 'NO_ENCONTRADO');
  return camioneta;
}

async function verificarPatenteLibre(empresaId: string, patente: string, excluirId?: string) {
  const repetida = await obtenerPrisma().camioneta.findFirst({
    where: { empresaId, patente, ...(excluirId ? { id: { not: excluirId } } : {}) },
  });
  if (repetida) throw new ErrorHttp(409, 'Ya hay una camioneta con esa patente', 'PATENTE_REPETIDA');
}

export async function listarCamionetas(req: Request, res: Response) {
  const busqueda = typeof req.query.busqueda === 'string' ? req.query.busqueda.trim() : '';
  const camionetas = await obtenerPrisma().camioneta.findMany({
    where: {
      empresaId: empresaDe(req),
      ...(busqueda ? { OR: [{ patente: { contains: busqueda } }, { marcaModelo: { contains: busqueda } }] } : {}),
    },
    orderBy: { patente: 'asc' },
    include: incluirChofer,
  });
  res.json(camionetas);
}

export async function obtenerCamioneta(req: Request, res: Response) {
  const camioneta = await buscarCamioneta(req.params.id as string, empresaDe(req));
  res.json(await obtenerPrisma().camioneta.findUniqueOrThrow({ where: { id: camioneta.id }, include: incluirChofer }));
}

export async function crearCamioneta(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const datos = req.body as z.infer<typeof esquemaCamioneta>;
  await verificarPatenteLibre(empresaId, datos.patente);
  await verificarConductor(empresaId, datos.conductorHabitualId);
  res.status(201).json(await obtenerPrisma().camioneta.create({ data: { ...datos, empresaId }, include: incluirChofer }));
}

export async function actualizarCamioneta(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const id = req.params.id as string;
  await buscarCamioneta(id, empresaId);
  const datos = req.body as z.infer<typeof esquemaCamioneta>;
  await verificarPatenteLibre(empresaId, datos.patente, id);
  await verificarConductor(empresaId, datos.conductorHabitualId);
  res.json(await obtenerPrisma().camioneta.update({ where: { id }, data: datos, include: incluirChofer }));
}

// Si ya se usó en recorridos o viajes no se borra: se desactiva.
export async function eliminarCamioneta(req: Request, res: Response) {
  const empresaId = empresaDe(req);
  const id = req.params.id as string;
  await buscarCamioneta(id, empresaId);
  const prisma = obtenerPrisma();
  const usos = (await prisma.recorrido.count({ where: { camionetaId: id } })) + (await prisma.viaje.count({ where: { camionetaId: id } }));
  if (usos > 0) throw new ErrorHttp(409, 'La camioneta está en uso; desactivala en lugar de borrarla', 'EN_USO');
  await prisma.camioneta.delete({ where: { id } });
  res.status(204).end();
}
