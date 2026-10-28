import type { MembresiaVigente, UsuarioAutenticado } from '../tipos/express';
import { obtenerPrisma } from '../utils/prisma';

/**
 * Carga el usuario con sus membresías vigentes: membresía activa en una empresa activa.
 * Una empresa suspendida o dada de baja corta solo las membresías de esa empresa;
 * las de otras empresas siguen valiendo. Devuelve null si el usuario no existe o está inactivo.
 */
export async function cargarUsuarioConAcceso(usuarioId: string): Promise<UsuarioAutenticado | null> {
  const usuario = await obtenerPrisma().usuario.findUnique({
    where: { id: usuarioId },
    include: {
      membresias: {
        where: { activa: true, empresa: { estado: 'activa' } },
        include: { empresa: { select: { id: true, razonSocial: true, pais: true, zonaHoraria: true } } },
      },
    },
  });
  if (!usuario || !usuario.activo) return null;

  const porEmpresa = new Map<string, MembresiaVigente>();
  for (const membresia of usuario.membresias) {
    const actual = porEmpresa.get(membresia.empresaId) ?? {
      empresaId: membresia.empresaId,
      razonSocial: membresia.empresa.razonSocial,
      pais: membresia.empresa.pais,
      zonaHoraria: membresia.empresa.zonaHoraria,
      roles: [],
    };
    actual.roles.push(membresia.rol);
    porEmpresa.set(membresia.empresaId, actual);
  }

  return {
    id: usuario.id,
    nombre: usuario.nombre,
    apellido: usuario.apellido,
    email: usuario.email,
    telefono: usuario.telefono,
    esAdminSistema: usuario.esAdminSistema,
    tokenVersion: usuario.tokenVersion,
    membresias: [...porEmpresa.values()],
  };
}

// Puede entrar si es admin del sistema o si le queda al menos una membresía vigente.
export const puedeEntrar = (usuario: UsuarioAutenticado) => usuario.esAdminSistema || usuario.membresias.length > 0;
