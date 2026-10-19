import type { TipoAviso } from '../generated/prisma/enums';
import { emitirAviso } from '../tiempoReal/emisor';
import type { Posicion } from '../tiempoReal/emisor';
import { obtenerPrisma } from '../utils/prisma';
import { registro } from '../utils/registro';
import { enviarPush } from './pushService';
import type { ViajeCompleto } from './viajesService';

/**
 * Avisos a los usuarios. Cada aviso queda en `notificacion` (el historial de la app), sale por
 * Socket.IO a la sala del usuario y como push a sus celulares. Respeta las preferencias:
 * un tipo desactivado en `preferencia_aviso` no se manda (sin fila = activo).
 */

export type NuevoAviso = {
  usuarioId: string;
  tipo: TipoAviso;
  texto: string;
  viajeId?: string | null;
  pasajeroId?: string | null;
  mensajeId?: string | null;
};

export const TITULOS: Record<TipoAviso, string> = {
  viaje_iniciado: 'Salió el micro',
  llegando: 'El micro está llegando',
  subio: 'Subió al micro',
  bajo: 'Bajó del micro',
  no_estaba: 'No estaba en la parada',
  llego_destino: 'El micro llegó',
  mensaje: 'Mensaje nuevo',
  ausencia: 'No viaja',
};

// Minutos de anticipación del aviso "llegando" si el padre no eligió otros
export const MINUTOS_LLEGANDO = 5;

export async function avisar(avisos: NuevoAviso[]): Promise<void> {
  if (!avisos.length) return;
  const prisma = obtenerPrisma();
  const usuarioIds = [...new Set(avisos.map((a) => a.usuarioId))];
  const apagados = await prisma.preferenciaAviso.findMany({
    where: { usuarioId: { in: usuarioIds }, activo: false },
    select: { usuarioId: true, tipoAviso: true },
  });
  const estaApagado = new Set(apagados.map((p) => `${p.usuarioId}:${p.tipoAviso}`));
  const aMandar = avisos.filter((a) => !estaApagado.has(`${a.usuarioId}:${a.tipo}`));
  if (!aMandar.length) return;

  const creados = await prisma.$transaction(
    aMandar.map((aviso) =>
      prisma.notificacion.create({
        data: {
          usuarioId: aviso.usuarioId,
          tipoAviso: aviso.tipo,
          texto: aviso.texto.slice(0, 500),
          viajeId: aviso.viajeId ?? null,
          pasajeroId: aviso.pasajeroId ?? null,
          mensajeId: aviso.mensajeId ?? null,
        },
      }),
    ),
  );
  for (const creado of creados) emitirAviso(creado.usuarioId, formatearAviso(creado));

  const dispositivos = await prisma.dispositivo.findMany({
    where: { usuarioId: { in: [...new Set(creados.map((c) => c.usuarioId))] } },
    select: { usuarioId: true, tokenPush: true },
  });
  const push = creados.flatMap((aviso) =>
    dispositivos
      .filter((d) => d.usuarioId === aviso.usuarioId)
      .map((d) => ({
        para: d.tokenPush,
        titulo: TITULOS[aviso.tipoAviso],
        texto: aviso.texto,
        datos: { avisoId: aviso.id, tipo: aviso.tipoAviso, viajeId: aviso.viajeId, pasajeroId: aviso.pasajeroId, mensajeId: aviso.mensajeId },
      })),
  );
  // El push no frena la respuesta: si Expo tarda o falla, el aviso igual quedó en la app
  void enviarPush(push).catch((error: Error) => registro.advertencia('Push fallido', { error: error.message }));
}

export const formatearAviso = (aviso: {
  id: string;
  tipoAviso: TipoAviso;
  texto: string;
  viajeId: string | null;
  pasajeroId: string | null;
  mensajeId: string | null;
  enviadaEn: Date;
  leidaEn: Date | null;
}) => ({
  id: aviso.id,
  tipo: aviso.tipoAviso,
  titulo: TITULOS[aviso.tipoAviso],
  texto: aviso.texto,
  viajeId: aviso.viajeId,
  pasajeroId: aviso.pasajeroId,
  mensajeId: aviso.mensajeId,
  enviadaEn: aviso.enviadaEn,
  leidaEn: aviso.leidaEn,
});

// "Tomás", "Tomás y Lola", "Tomás, Lola y Juan"
export function nombres(lista: string[]) {
  if (lista.length <= 1) return lista[0] ?? '';
  return `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
}

type PasajeroViaje = ViajeCompleto['pasajeros'][number];

// Agrupa por padre: un aviso por padre con todos sus hijos del grupo
function porPadre(pasajeros: PasajeroViaje[]) {
  const grupos = new Map<string, PasajeroViaje[]>();
  for (const vp of pasajeros) {
    for (const { padreId } of vp.pasajero.padres) grupos.set(padreId, [...(grupos.get(padreId) ?? []), vp]);
  }
  return grupos;
}

/**
 * Avisos de un viaje a los padres:
 * - `viaje_iniciado`: a los padres de los chicos que viajan (no a los que avisaron que no).
 * - `llego_destino`: a los padres de los que siguen arriba (ida) o de todos los que viajan (vuelta).
 */
export async function avisarViaje(viaje: ViajeCompleto, tipo: 'viaje_iniciado' | 'llego_destino') {
  const viajan = viaje.pasajeros.filter((vp) => !['no_viaja', 'no_estaba'].includes(vp.estado));
  const destinatarios = tipo === 'llego_destino' && viaje.recorrido.sentido === 'ida' ? viajan.filter((vp) => vp.estado === 'subio') : viajan;
  const avisos: NuevoAviso[] = [];
  for (const [padreId, hijos] of porPadre(destinatarios)) {
    const quienes = nombres(hijos.map((vp) => vp.pasajero.nombre));
    const texto =
      tipo === 'viaje_iniciado'
        ? `Salió el micro de ${viaje.recorrido.nombre} (${quienes}).`
        : `El micro llegó a ${viaje.recorrido.destino.nombre} con ${quienes}.`;
    avisos.push({ usuarioId: padreId, tipo, texto, viajeId: viaje.id, pasajeroId: hijos[0].pasajeroId });
  }
  await avisar(avisos);
}

// Aviso a los padres de un chico cuando el conductor lo marca
export async function avisarMarca(viaje: ViajeCompleto, pasajeroId: string, estado: 'subio' | 'no_estaba' | 'bajo') {
  const vp = viaje.pasajeros.find((p) => p.pasajeroId === pasajeroId);
  if (!vp) return;
  const nombre = vp.pasajero.nombre;
  const texto = {
    subio: `${nombre} subió al micro (${viaje.recorrido.nombre}).`,
    bajo: viaje.recorrido.sentido === 'ida' ? `${nombre} bajó en ${viaje.recorrido.destino.nombre}.` : `${nombre} bajó del micro.`,
    no_estaba: `${nombre} no estaba en la parada y el micro siguió (${viaje.recorrido.nombre}).`,
  }[estado];
  await avisar(vp.pasajero.padres.map(({ padreId }) => ({ usuarioId: padreId, tipo: estado, texto, viajeId: viaje.id, pasajeroId })));
}

// Distancia en metros entre dos puntos (haversine)
export function distanciaMetros(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (grados: number) => (grados * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// A esta distancia avisa siempre, aunque la velocidad diga que falta más
const METROS_SIEMPRE = 200;
// Velocidad que se supone si el GPS no la da o el micro está parado (km/h)
const VELOCIDAD_SUPUESTA = 20;

/**
 * "Llegando a tu parada": con cada posición, para cada chico que todavía espera el micro
 * (ida: pendiente; vuelta: arriba) estima los minutos hasta su parada con la distancia en
 * línea recta y la velocidad. Avisa a cada padre una sola vez por viaje, cuando faltan sus
 * minutos de anticipación (5 por defecto) o el micro está a menos de 200 m.
 */
export async function revisarLlegando(viaje: ViajeCompleto, posicion: Posicion) {
  const esperando = viaje.recorrido.sentido === 'ida' ? 'pendiente' : 'subio';
  const candidatos = viaje.pasajeros.filter((vp) => vp.estado === esperando && vp.paradaId);
  if (!candidatos.length) return;

  const prisma = obtenerPrisma();
  const kmh = posicion.velocidad && posicion.velocidad >= 10 ? posicion.velocidad : VELOCIDAD_SUPUESTA;
  const metrosPorMinuto = (kmh * 1000) / 60;
  const padreIds = [...new Set(candidatos.flatMap((vp) => vp.pasajero.padres.map((p) => p.padreId)))];
  const [preferencias, yaAvisados] = await Promise.all([
    prisma.preferenciaAviso.findMany({ where: { usuarioId: { in: padreIds }, tipoAviso: 'llegando' } }),
    prisma.notificacion.findMany({ where: { viajeId: viaje.id, tipoAviso: 'llegando' }, select: { usuarioId: true, pasajeroId: true } }),
  ]);
  const minutosDe = (padreId: string) => preferencias.find((p) => p.usuarioId === padreId)?.minutosAnticipacion ?? MINUTOS_LLEGANDO;
  const avisado = new Set(yaAvisados.map((n) => `${n.usuarioId}:${n.pasajeroId}`));

  const avisos: NuevoAviso[] = [];
  const marcados: string[] = [];
  for (const vp of candidatos) {
    const parada = viaje.recorrido.paradas.find((p) => p.id === vp.paradaId);
    if (!parada) continue;
    const metros = distanciaMetros(posicion, { lat: Number(parada.lat), lng: Number(parada.lng) });
    const minutos = metros / metrosPorMinuto;
    for (const { padreId } of vp.pasajero.padres) {
      if (avisado.has(`${padreId}:${vp.pasajeroId}`)) continue;
      if (metros > METROS_SIEMPRE && minutos > minutosDe(padreId)) continue;
      const enCuanto = metros <= METROS_SIEMPRE ? 'ya está cerca' : `faltan unos ${Math.max(1, Math.round(minutos))} minutos`;
      avisos.push({
        usuarioId: padreId,
        tipo: 'llegando',
        texto: `El micro está llegando a la parada de ${vp.pasajero.nombre}: ${enCuanto}.`,
        viajeId: viaje.id,
        pasajeroId: vp.pasajeroId,
      });
      if (!vp.avisoLlegandoEn) marcados.push(vp.id);
    }
  }
  if (marcados.length) {
    await prisma.viajePasajero.updateMany({ where: { id: { in: [...new Set(marcados)] } }, data: { avisoLlegandoEn: new Date() } });
  }
  await avisar(avisos);
}
