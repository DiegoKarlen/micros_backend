import { randomBytes } from 'node:crypto';
import type { EstadoEmpresa, RolMembresia } from '../../src/generated/prisma/enums';
import { firmarTokenAcceso } from '../../src/services/sesionService';
import { hashearContrasena } from '../../src/utils/contrasenas';
import { obtenerPrisma } from '../../src/utils/prisma';

export const CONTRASENA = 'clave-de-prueba-123';

// Sufijo para que cada suite cree datos propios sin chocar con otras corridas
export const sufijo = () => randomBytes(4).toString('hex');

let hashCompartido: Promise<string> | undefined;
const hashDePrueba = () => (hashCompartido ??= hashearContrasena(CONTRASENA));

let contadorCuit = 0;

export async function crearEmpresa(nombre: string, estado: EstadoEmpresa = 'activa') {
  contadorCuit += 1;
  return obtenerPrisma().empresa.create({
    data: {
      razonSocial: `${nombre} ${sufijo()}`,
      identificacionFiscal: `T-${sufijo()}-${contadorCuit}`,
      estado,
    },
  });
}

export async function crearUsuario(
  etiqueta: string,
  membresias: { empresaId: string; rol: RolMembresia }[] = [],
  opciones: { esAdminSistema?: boolean } = {},
) {
  const prisma = obtenerPrisma();
  const usuario = await prisma.usuario.create({
    data: {
      nombre: etiqueta,
      apellido: 'Prueba',
      email: `${etiqueta}-${sufijo()}@test.local`.toLowerCase(),
      passwordHash: await hashDePrueba(),
      esAdminSistema: opciones.esAdminSistema ?? false,
    },
  });
  if (membresias.length) {
    await prisma.membresia.createMany({ data: membresias.map((m) => ({ ...m, usuarioId: usuario.id })) });
  }
  return usuario;
}

export const tokenDe = (usuario: { id: string; tokenVersion: number }) => `Bearer ${firmarTokenAcceso(usuario)}`;

/**
 * Empresa con conductor, recorrido, viaje y pasajeros: cada padre tiene un hijo en el viaje.
 */
export async function crearEmpresaConDatos(nombre: string) {
  const prisma = obtenerPrisma();
  const empresa = await crearEmpresa(nombre);
  const responsable = await crearUsuario(`${nombre}-empresa`, [{ empresaId: empresa.id, rol: 'empresa' }]);
  const conductor = await crearUsuario(`${nombre}-conductor`, [{ empresaId: empresa.id, rol: 'conductor' }]);
  const padreUno = await crearUsuario(`${nombre}-padre1`, [{ empresaId: empresa.id, rol: 'padre' }]);
  const padreDos = await crearUsuario(`${nombre}-padre2`, [{ empresaId: empresa.id, rol: 'padre' }]);

  const destino = await prisma.destino.create({
    data: { empresaId: empresa.id, nombre: 'Escuela', tipo: 'escuela', direccion: 'Calle 1', lat: '-34.6', lng: '-58.4' },
  });
  const recorrido = await prisma.recorrido.create({
    data: {
      empresaId: empresa.id,
      nombre: 'Ida',
      sentido: 'ida',
      destinoId: destino.id,
      conductorId: conductor.id,
      horaAproximada: new Date('1970-01-01T07:00:00Z'),
      diasSemana: '1,2,3,4,5',
    },
  });
  const parada = await prisma.parada.create({
    data: { recorridoId: recorrido.id, orden: 1, tipo: 'casa', direccion: 'Casa 1', lat: '-34.61', lng: '-58.41' },
  });
  // Cada hijo está asignado al recorrido del conductor
  const crearHijo = (padreId: string, nombreHijo: string) =>
    prisma.pasajero.create({
      data: {
        empresaId: empresa.id,
        nombre: nombreHijo,
        apellido: nombre,
        padres: { create: { padreId } },
        recorridos: { create: { recorridoId: recorrido.id, paradaId: parada.id } },
      },
    });
  const hijoUno = await crearHijo(padreUno.id, `Hijo1-${nombre}`);
  const hijoDos = await crearHijo(padreDos.id, `Hijo2-${nombre}`);

  const crearViaje = (pasajeroId: string) =>
    prisma.viaje.create({
      data: {
        recorridoId: recorrido.id,
        conductorId: conductor.id,
        fecha: new Date('2026-10-16'),
        pasajeros: { create: { pasajeroId } },
      },
    });
  const viajeUno = await crearViaje(hijoUno.id);
  const viajeDos = await crearViaje(hijoDos.id);

  return { empresa, responsable, conductor, padreUno, padreDos, hijoUno, hijoDos, viajeUno, viajeDos, destino, recorrido, parada };
}
