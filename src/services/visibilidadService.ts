import type { Prisma } from '../generated/prisma/client';
import type { EmpresaActiva, UsuarioAutenticado } from '../tipos/express';

/**
 * Qué ve cada uno dentro de la empresa activa.
 * - Admin del sistema y rol empresa: toda la empresa.
 * - Conductor: sus recorridos, los pasajeros asignados a ellos y sus viajes.
 * - Padre: sus pasajeros (padre_pasajero) y los viajes en los que van.
 * Si alguien es conductor y padre en la misma empresa, ve la suma de las dos cosas.
 */
export const gestionaEmpresa = (usuario: UsuarioAutenticado, empresa: EmpresaActiva) =>
  usuario.esAdminSistema || empresa.roles.includes('empresa');

const esConductor = (empresa: EmpresaActiva) => empresa.roles.includes('conductor');
const esPadre = (empresa: EmpresaActiva) => empresa.roles.includes('padre');

export const esSoloPadre = (usuario: UsuarioAutenticado, empresa: EmpresaActiva) =>
  !gestionaEmpresa(usuario, empresa) && !esConductor(empresa) && esPadre(empresa);

// Filtro que no deja pasar nada (id imposible)
const NINGUNO = { id: '' };

export function filtroRecorridosVisibles(usuario: UsuarioAutenticado, empresa: EmpresaActiva): Prisma.RecorridoWhereInput {
  if (gestionaEmpresa(usuario, empresa)) return { empresaId: empresa.id };
  if (esConductor(empresa)) return { empresaId: empresa.id, conductorId: usuario.id };
  return { empresaId: empresa.id, ...NINGUNO };
}

export function filtroPasajerosVisibles(usuario: UsuarioAutenticado, empresa: EmpresaActiva): Prisma.PasajeroWhereInput {
  if (gestionaEmpresa(usuario, empresa)) return { empresaId: empresa.id };
  const alcance: Prisma.PasajeroWhereInput[] = [];
  if (esConductor(empresa)) {
    alcance.push({ recorridos: { some: { activo: true, recorrido: { conductorId: usuario.id } } } });
  }
  if (esPadre(empresa)) alcance.push({ padres: { some: { padreId: usuario.id } } });
  return { empresaId: empresa.id, OR: alcance.length ? alcance : [NINGUNO] };
}

export function filtroViajesVisibles(usuario: UsuarioAutenticado, empresa: EmpresaActiva): Prisma.ViajeWhereInput {
  if (gestionaEmpresa(usuario, empresa)) return { recorrido: { empresaId: empresa.id } };
  const alcance: Prisma.ViajeWhereInput[] = [];
  if (esConductor(empresa)) alcance.push({ conductorId: usuario.id }, { recorrido: { conductorId: usuario.id } });
  if (esPadre(empresa)) {
    alcance.push({ pasajeros: { some: { pasajero: { padres: { some: { padreId: usuario.id } } } } } });
  }
  return { recorrido: { empresaId: empresa.id }, OR: alcance.length ? alcance : [NINGUNO] };
}
