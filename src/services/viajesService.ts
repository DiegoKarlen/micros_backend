import type { Prisma } from '../generated/prisma/client';
import { ultimaPosicion, type Posicion } from '../tiempoReal/emisor';
import type { UsuarioAutenticado } from '../tipos/express';
import { ErrorHttp } from '../utils/errores';
import { horaATexto } from '../utils/esquemas';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Quién puede ver un viaje y qué ve:
 * - admin del sistema y la empresa del viaje: todo.
 * - el conductor del viaje (o del recorrido): todo.
 * - un padre: solo si va un hijo suyo; ve las paradas sin dirección y solo a sus hijos.
 */
export type VistaViaje = 'completa' | 'padre';

export const incluirViaje = {
  recorrido: {
    include: {
      destino: { select: { nombre: true, lat: true, lng: true } },
      paradas: { orderBy: { orden: 'asc' as const } },
    },
  },
  conductor: { select: { id: true, nombre: true, apellido: true, telefono: true } },
  camioneta: { select: { patente: true, marcaModelo: true } },
  pasajeros: {
    include: {
      pasajero: {
        select: { id: true, nombre: true, apellido: true, observaciones: true, padres: { select: { padreId: true } } },
      },
    },
  },
} satisfies Prisma.ViajeInclude;

export type ViajeCompleto = Prisma.ViajeGetPayload<{ include: typeof incluirViaje }>;

export function vistaDelUsuario(usuario: UsuarioAutenticado, viaje: ViajeCompleto): VistaViaje | null {
  if (usuario.esAdminSistema) return 'completa';
  const membresia = usuario.membresias.find((m) => m.empresaId === viaje.recorrido.empresaId);
  if (!membresia) return null;
  if (membresia.roles.includes('empresa')) return 'completa';
  if (membresia.roles.includes('conductor') && (viaje.conductorId === usuario.id || viaje.recorrido.conductorId === usuario.id)) {
    return 'completa';
  }
  if (membresia.roles.includes('padre') && viaje.pasajeros.some((vp) => vp.pasajero.padres.some((p) => p.padreId === usuario.id))) {
    return 'padre';
  }
  return null;
}

export async function buscarViaje(id: string): Promise<ViajeCompleto | null> {
  return obtenerPrisma().viaje.findUnique({ where: { id }, include: incluirViaje });
}

// Última posición: la de memoria o, si el servidor se reinició, la última guardada
export async function posicionActual(viajeId: string): Promise<Posicion | null> {
  const enMemoria = ultimaPosicion(viajeId);
  if (enMemoria) return enMemoria;
  const guardada = await obtenerPrisma().ubicacion.findFirst({ where: { viajeId }, orderBy: { registradaEn: 'desc' } });
  if (!guardada) return null;
  return {
    lat: Number(guardada.lat),
    lng: Number(guardada.lng),
    velocidad: guardada.velocidad === null ? null : Number(guardada.velocidad),
    rumbo: guardada.rumbo,
    registradaEn: guardada.registradaEn.toISOString(),
  };
}

/**
 * Detalle del viaje según la vista. Para un padre: paradas sin dirección (solo orden,
 * coordenadas y si es la suya; la dirección, solo la de las suyas) y solo sus hijos. Las casas
 * traen si el micro ya las atendió (`atendida`, `atendidaEn`), sin decir quién sube ahí.
 */
export async function detalleViaje(viaje: ViajeCompleto, vista: VistaViaje, usuarioId: string) {
  const propios = viaje.pasajeros.filter((vp) => vp.pasajero.padres.some((p) => p.padreId === usuarioId));
  const paradasPropias = new Set(propios.map((vp) => vp.paradaId));
  const pasajeros = vista === 'padre' ? propios : viaje.pasajeros;
  const ida = viaje.recorrido.sentido === 'ida';

  // Si el micro ya atendió la parada: ningún chico de ahí sigue esperando que lo marquen (en la
  // ida, que suba; en la vuelta, que baje). Con todos, aunque al padre no se le manden los ajenos.
  const atencion = (paradaId: string) => {
    const deLaParada = viaje.pasajeros.filter((vp) => vp.paradaId === paradaId);
    const esperando = deLaParada.some((vp) => vp.estado === 'pendiente' || (!ida && vp.estado === 'subio'));
    const marcas = deLaParada.flatMap((vp) => (vp.marcadoEn ? [vp.marcadoEn.getTime()] : []));
    const atendida = deLaParada.length > 0 && !esperando;
    return { atendida, atendidaEn: atendida && marcas.length ? new Date(Math.max(...marcas)).toISOString() : null };
  };

  return {
    id: viaje.id,
    estado: viaje.estado,
    fecha: viaje.fecha.toISOString().slice(0, 10),
    iniciadoEn: viaje.iniciadoEn,
    llegadaDestinoEn: viaje.llegadaDestinoEn,
    finalizadoEn: viaje.finalizadoEn,
    recorrido: {
      id: viaje.recorrido.id,
      nombre: viaje.recorrido.nombre,
      sentido: viaje.recorrido.sentido,
      horaAproximada: horaATexto(viaje.recorrido.horaAproximada),
      destino: { nombre: viaje.recorrido.destino.nombre, lat: Number(viaje.recorrido.destino.lat), lng: Number(viaje.recorrido.destino.lng) },
    },
    conductor:
      vista === 'padre'
        ? { nombre: viaje.conductor.nombre, apellido: viaje.conductor.apellido, telefono: viaje.conductor.telefono }
        : viaje.conductor,
    camioneta: viaje.camioneta,
    paradas: viaje.recorrido.paradas.map((parada) => ({
      id: parada.id,
      orden: parada.orden,
      tipo: parada.tipo,
      lat: Number(parada.lat),
      lng: Number(parada.lng),
      horaEstimada: horaATexto(parada.horaEstimada),
      ...(parada.tipo === 'casa' ? atencion(parada.id) : {}),
      ...(vista === 'padre'
        ? paradasPropias.has(parada.id)
          ? { propia: true, direccion: parada.direccion }
          : { propia: false }
        : { direccion: parada.direccion }),
    })),
    pasajeros: pasajeros.map((vp) => ({
      id: vp.pasajero.id,
      nombre: vp.pasajero.nombre,
      apellido: vp.pasajero.apellido,
      ...(vista === 'completa' ? { observaciones: vp.pasajero.observaciones } : {}),
      paradaId: vp.paradaId,
      estado: vp.estado,
      marcadoEn: vp.marcadoEn,
    })),
    posicion: await posicionActual(viaje.id),
  };
}

// Para las acciones del conductor: el viaje tiene que ser suyo y estar en curso
export async function viajeDelConductor(usuario: UsuarioAutenticado, viajeId: string, { enCurso = true } = {}) {
  const viaje = await buscarViaje(viajeId);
  if (!viaje || !(usuario.esAdminSistema || viaje.conductorId === usuario.id)) {
    throw new ErrorHttp(404, 'Viaje no encontrado', 'NO_ENCONTRADO');
  }
  if (enCurso && viaje.estado !== 'en_curso') throw new ErrorHttp(409, 'El viaje ya no está en curso', 'VIAJE_TERMINADO');
  return viaje;
}
