import type { Prisma } from '../generated/prisma/client';
import type { EmpresaActiva, UsuarioAutenticado } from '../tipos/express';

/**
 * Filtros de datos según quién pregunta, siempre dentro de la empresa activa.
 * Un usuario que en esa empresa es solo padre ve únicamente sus pasajeros (padre_pasajero)
 * y los viajes en los que van. Empresa, conductor y admin del sistema ven toda la empresa.
 */
export const esSoloPadre = (usuario: UsuarioAutenticado, empresa: EmpresaActiva) =>
  !usuario.esAdminSistema && empresa.roles.length > 0 && empresa.roles.every((rol) => rol === 'padre');

export function filtroPasajerosVisibles(usuario: UsuarioAutenticado, empresa: EmpresaActiva): Prisma.PasajeroWhereInput {
  return {
    empresaId: empresa.id,
    ...(esSoloPadre(usuario, empresa) ? { padres: { some: { padreId: usuario.id } } } : {}),
  };
}

export function filtroViajesVisibles(usuario: UsuarioAutenticado, empresa: EmpresaActiva): Prisma.ViajeWhereInput {
  return {
    recorrido: { empresaId: empresa.id },
    ...(esSoloPadre(usuario, empresa)
      ? { pasajeros: { some: { pasajero: { padres: { some: { padreId: usuario.id } } } } } }
      : {}),
  };
}
