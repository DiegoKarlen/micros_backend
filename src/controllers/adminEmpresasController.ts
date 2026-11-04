import type { Request, Response } from 'express';
import { z } from 'zod';
import type { EstadoEmpresa } from '../generated/prisma/enums';
import { crearYEnviarInvitacion, datosInvitacion } from '../services/invitacionService';
import { estadoActual } from '../services/suscripcionService';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaEmail, esquemaId, esquemaTelefono, esquemaTextoOpcional } from '../utils/esquemas';
import { esZonaHoraria } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';

/**
 * El sistema se usa en varios países: la identificación fiscal es la de cada país (RUT,
 * CUIT, RFC, NIT...), con su formato. Se guarda en mayúsculas y sin espacios repetidos; es
 * única dentro de cada país.
 */
const esquemaIdentificacionFiscal = z
  .string()
  .trim()
  .toUpperCase()
  .min(3, 'Ingresá la identificación fiscal')
  .max(30)
  .regex(/^[A-Z0-9][A-Z0-9 .\-/]*$/, 'Solo letras, números, puntos, guiones y barras')
  .transform((valor) => valor.replace(/\s+/g, ' '));

// País (ISO 3166-1 alfa-2: UY, AR, MX...) y zona horaria IANA (America/Montevideo)
const esquemaPais = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'País inválido (código de 2 letras)');
const esquemaZonaHoraria = z.string().trim().refine(esZonaHoraria, 'Zona horaria inválida');

const camposEmpresa = {
  razonSocial: z.string().trim().min(2, 'Ingresá la razón social').max(200),
  identificacionFiscal: esquemaIdentificacionFiscal,
  pais: esquemaPais,
  zonaHoraria: esquemaZonaHoraria,
  emailContacto: esquemaEmail.nullable().optional(),
  telefono: esquemaTextoOpcional(30),
};

export const esquemaCrearEmpresa = z.object({ ...camposEmpresa, emailResponsable: esquemaEmail });
export const esquemaActualizarEmpresa = z.object(camposEmpresa);
export const esquemaInvitarResponsable = z.object({ email: esquemaEmail, telefono: esquemaTelefono.optional() });
export const esquemaListarEmpresas = z.object({
  busqueda: z.string().trim().max(100).optional(),
  estado: z.enum(['activa', 'suspendida', 'baja']).optional(),
});

const incluirResumen = {
  membresias: {
    where: { rol: 'empresa' as const, activa: true },
    include: { usuario: { select: { id: true, nombre: true, apellido: true, email: true } } },
  },
  _count: { select: { pasajeros: { where: { activo: true } } } },
};

type EmpresaConResumen = Awaited<ReturnType<typeof buscarEmpresa>>;

function datosEmpresa(empresa: EmpresaConResumen) {
  return {
    id: empresa.id,
    razonSocial: empresa.razonSocial,
    identificacionFiscal: empresa.identificacionFiscal,
    pais: empresa.pais,
    zonaHoraria: empresa.zonaHoraria,
    emailContacto: empresa.emailContacto,
    telefono: empresa.telefono,
    estado: empresa.estado,
    creadaEn: empresa.creadaEn,
    pasajerosActivos: empresa._count.pasajeros,
    responsables: empresa.membresias.map((m) => m.usuario),
  };
}

async function buscarEmpresa(id: string) {
  const empresa = await obtenerPrisma().empresa.findUnique({ where: { id }, include: incluirResumen });
  if (!empresa) throw new ErrorHttp(404, 'Empresa no encontrada', 'NO_ENCONTRADO');
  return empresa;
}

export async function listarEmpresas(req: Request, res: Response) {
  const { busqueda, estado } = esquemaListarEmpresas.parse(req.query);
  const empresas = await obtenerPrisma().empresa.findMany({
    where: {
      ...(estado ? { estado } : {}),
      ...(busqueda ? { OR: [{ razonSocial: { contains: busqueda } }, { identificacionFiscal: { contains: busqueda } }] } : {}),
    },
    include: incluirResumen,
    orderBy: { razonSocial: 'asc' },
  });
  res.json(empresas.map(datosEmpresa));
}

export async function obtenerEmpresa(req: Request, res: Response) {
  const empresa = await buscarEmpresa(req.params.id as string);
  const invitaciones = await obtenerPrisma().invitacion.findMany({
    where: { empresaId: empresa.id, rol: 'empresa', aceptadaEn: null },
    orderBy: { creadaEn: 'desc' },
  });
  res.json({
    ...datosEmpresa(empresa),
    suscripcion: await estadoActual(empresa.id),
    invitacionesPendientes: invitaciones.map(datosInvitacion),
  });
}

// Alta: crea la empresa y le manda la invitación a su responsable (rol empresa).
export async function crearEmpresa(req: Request, res: Response) {
  if (!req.usuario) throw noAutenticado();
  const { emailResponsable, ...datos } = req.body as z.infer<typeof esquemaCrearEmpresa>;
  const empresa = await obtenerPrisma().empresa.create({ data: datos });
  await crearYEnviarInvitacion({ empresaId: empresa.id, email: emailResponsable, rol: 'empresa', invitadoPor: req.usuario });
  res.status(201).json(datosEmpresa(await buscarEmpresa(empresa.id)));
}

export async function actualizarEmpresa(req: Request, res: Response) {
  const id = req.params.id as string;
  await buscarEmpresa(id);
  await obtenerPrisma().empresa.update({ where: { id }, data: req.body as z.infer<typeof esquemaActualizarEmpresa> });
  res.json(datosEmpresa(await buscarEmpresa(id)));
}

// Suspender y dar de baja cortan el acceso de todos los usuarios a esta empresa en su próxima request.
export function cambiarEstadoEmpresa(estado: EstadoEmpresa) {
  return async (req: Request, res: Response) => {
    const id = req.params.id as string;
    await buscarEmpresa(id);
    await obtenerPrisma().empresa.update({ where: { id }, data: { estado } });
    res.json(datosEmpresa(await buscarEmpresa(id)));
  };
}

// Para reenviar la invitación al responsable (por ejemplo, si venció la primera).
export async function invitarResponsable(req: Request, res: Response) {
  if (!req.usuario) throw noAutenticado();
  const empresa = await buscarEmpresa(req.params.id as string);
  const { email, telefono } = req.body as z.infer<typeof esquemaInvitarResponsable>;
  const invitacion = await crearYEnviarInvitacion({
    empresaId: empresa.id,
    email,
    telefono,
    rol: 'empresa',
    invitadoPor: req.usuario,
  });
  res.status(201).json({ ...datosInvitacion(invitacion), link: invitacion.link });
}

export const esquemaParamsEmpresa = z.object({ id: esquemaId });
