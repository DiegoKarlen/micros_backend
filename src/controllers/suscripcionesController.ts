import type { Request, Response } from 'express';
import { z } from 'zod';
import type { PeriodoSuscripcion } from '../generated/prisma/client';
import { cerrarPeriodo, contarPasajerosActivos, estadoActual, franjaVigente, periodoActual } from '../services/suscripcionService';
import { hoyEnZona } from '../utils/fechas';
import { ErrorHttp, noAutenticado } from '../utils/errores';
import { esquemaId, esquemaPeriodo, fechaATexto } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

export const esquemaListarSuscripciones = z.object({ periodo: esquemaPeriodo.optional() });
export const esquemaParamsPeriodo = z.object({ empresaId: esquemaId, periodo: esquemaPeriodo });
export const esquemaParamsCierre = z.object({ periodo: esquemaPeriodo });
export const esquemaPagar = z.object({ nota: z.string().trim().max(1000).optional() });

const datosPeriodo = (periodo: PeriodoSuscripcion) => ({
  id: periodo.id,
  periodo: periodo.periodo,
  pasajerosActivos: periodo.pasajerosActivos,
  franjaId: periodo.franjaId,
  monto: periodo.monto.toString(),
  estadoPago: periodo.estadoPago,
  pagadoEn: fechaATexto(periodo.pagadoEn),
  nota: periodo.nota,
});

/**
 * Admin del sistema: por empresa, los pasajeros activos al momento, la franja vigente,
 * el monto y, si existe, el registro del periodo pedido (por defecto el mes actual).
 */
export async function listarSuscripciones(req: Request, res: Response) {
  const { periodo = periodoActual() } = esquemaListarSuscripciones.parse(req.query);
  const prisma = obtenerPrisma();
  const empresas = await prisma.empresa.findMany({
    where: { estado: { not: 'baja' } },
    orderBy: { razonSocial: 'asc' },
    include: { periodosSuscripcion: { where: { periodo } } },
  });
  const filas = await Promise.all(
    empresas.map(async (empresa) => ({
      empresa: { id: empresa.id, razonSocial: empresa.razonSocial, estado: empresa.estado },
      alMomento: await estadoActual(empresa.id),
      periodo: empresa.periodosSuscripcion[0] ? datosPeriodo(empresa.periodosSuscripcion[0]) : null,
    })),
  );
  res.json({ periodo, empresas: filas });
}

/**
 * Marca un periodo como pagado. Si el periodo todavía no estaba registrado, se registra
 * con los pasajeros activos y la franja vigente de este momento.
 */
export async function marcarPagado(req: Request, res: Response) {
  const { empresaId, periodo } = esquemaParamsPeriodo.parse(req.params);
  const { nota } = req.body as z.infer<typeof esquemaPagar>;
  const prisma = obtenerPrisma();

  const empresa = await prisma.empresa.findUnique({ where: { id: empresaId } });
  if (!empresa) throw new ErrorHttp(404, 'Empresa no encontrada', 'NO_ENCONTRADO');

  const hoy = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const existente = await prisma.periodoSuscripcion.findUnique({
    where: { empresaId_periodo: { empresaId, periodo } },
  });

  let registro: PeriodoSuscripcion;
  if (existente) {
    registro = await prisma.periodoSuscripcion.update({
      where: { id: existente.id },
      data: { estadoPago: 'pagado', pagadoEn: hoy, ...(nota !== undefined ? { nota } : {}) },
    });
  } else {
    const pasajerosActivos = await contarPasajerosActivos(empresaId);
    const franja = await franjaVigente(pasajerosActivos);
    if (!franja) {
      throw new ErrorHttp(409, `No hay una franja vigente para ${pasajerosActivos} pasajeros`, 'SIN_FRANJA');
    }
    registro = await prisma.periodoSuscripcion.create({
      data: {
        empresaId,
        periodo,
        pasajerosActivos,
        franjaId: franja.id,
        monto: franja.precioMensual,
        estadoPago: 'pagado',
        pagadoEn: hoy,
        nota,
      },
    });
  }
  res.json(datosPeriodo(registro));
}

// Empresa: su suscripción al momento y el historial de periodos.
export async function verMiSuscripcion(req: Request, res: Response) {
  if (!req.empresaActiva) throw noAutenticado();
  const periodos = await obtenerPrisma().periodoSuscripcion.findMany({
    where: { empresaId: req.empresaActiva.id },
    orderBy: { periodo: 'desc' },
  });
  res.json({
    periodo: periodoActual(),
    alMomento: await estadoActual(req.empresaActiva.id),
    historial: periodos.map(datosPeriodo),
  });
}

/**
 * Cierra a mano un mes ya terminado (normalmente lo hace solo el servidor apenas termina el
 * mes). Registra las empresas que no lo tenían; las que ya lo tenían no cambian.
 */
export async function cerrarPeriodoManual(req: Request, res: Response) {
  const { periodo } = esquemaParamsCierre.parse(req.params);
  if (periodo >= hoyEnZona().slice(0, 7)) throw new ErrorHttp(400, 'El mes todavía no terminó', 'PERIODO_ABIERTO');
  res.json(await cerrarPeriodo(periodo));
}
