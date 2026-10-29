import { hoyEnZona } from '../utils/fechas';
import { obtenerPrisma } from '../utils/prisma';
import { registro } from '../utils/registro';

/**
 * Limpieza (regla de negocio: solo `ubicacion`, `notificacion` y `viaje` se borran a los
 * 30 días; los mensajes nunca). Borrar un viaje borra en cascada sus ubicaciones y su lista
 * de pasajeros, y deja en null el viaje de sus avisos.
 * También cierra los viajes que quedaron en curso de hace 2 días o más (el conductor no tocó
 * "Terminar viaje"): si no, seguirían apareciendo en vivo.
 */
export const DIAS_A_CONSERVAR = 30;

export async function limpiar(ahora = new Date()) {
  const prisma = obtenerPrisma();
  const limite = new Date(ahora.getTime() - DIAS_A_CONSERVAR * 24 * 60 * 60 * 1000);
  const fechaLimite = new Date(`${hoyEnZona(limite)}T00:00:00Z`);
  // Cada empresa tiene su zona: se cierran los viajes de hace 2 días o más (en UTC), que ya
  // terminaron en cualquier zona horaria (de UTC-12 a UTC+14)
  const ayerUtc = new Date(`${ahora.toISOString().slice(0, 10)}T00:00:00Z`);
  ayerUtc.setUTCDate(ayerUtc.getUTCDate() - 1);

  const viajesOlvidados = await prisma.viaje.updateMany({
    where: { estado: 'en_curso', fecha: { lt: ayerUtc } },
    data: { estado: 'finalizado', finalizadoEn: ahora },
  });
  const ubicaciones = await prisma.ubicacion.deleteMany({ where: { registradaEn: { lt: limite } } });
  const avisos = await prisma.notificacion.deleteMany({ where: { enviadaEn: { lt: limite } } });
  const viajes = await prisma.viaje.deleteMany({ where: { fecha: { lt: fechaLimite }, estado: { not: 'en_curso' } } });

  const resultado = {
    viajesCerrados: viajesOlvidados.count,
    ubicaciones: ubicaciones.count,
    avisos: avisos.count,
    viajes: viajes.count,
  };
  registro.info('Limpieza', resultado);
  return resultado;
}

