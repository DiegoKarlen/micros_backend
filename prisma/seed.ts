// Datos de ejemplo para desarrollo. Se corre con `npm run bd:sembrar` (o `npm run bd:resetear`).
import 'dotenv/config';
import type { PrismaClient } from '../src/generated/prisma/client';
import { crearClientePrisma } from '../src/utils/baseDeDatos';
import { hashearContrasena } from '../src/utils/contrasenas';

export const EMAIL_ADMIN = 'admin@micros.local';
// Solo para desarrollo: todos los usuarios de ejemplo usan esta contraseña.
export const CONTRASENA_SEMILLA = process.env.CONTRASENA_SEMILLA ?? 'Micros2026!';

export const MENSAJES_RAPIDOS_GENERALES = [
  'Vamos con 10 minutos de demora',
  'Hoy no hay recorrido',
  'Ya salimos',
];

const hora = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

export async function sembrar(prisma: PrismaClient): Promise<void> {
  const yaSembrada = await prisma.usuario.findUnique({ where: { email: EMAIL_ADMIN } });
  if (yaSembrada) {
    console.log('La base ya tiene los datos de ejemplo; no se hace nada.');
    return;
  }

  const passwordHash = await hashearContrasena(CONTRASENA_SEMILLA);
  const nuevoUsuario = (nombre: string, apellido: string, email: string, telefono?: string) =>
    prisma.usuario.create({ data: { nombre, apellido, email, telefono, passwordHash } });

  await prisma.usuario.create({
    data: { nombre: 'Admin', apellido: 'Sistema', email: EMAIL_ADMIN, passwordHash, esAdminSistema: true },
  });

  await prisma.franjaPrecio.createMany({
    data: [
      { desdePasajeros: 1, hastaPasajeros: 10, precioMensual: '30.00', vigenteDesde: new Date('2026-01-01') },
      { desdePasajeros: 11, hastaPasajeros: 50, precioMensual: '80.00', vigenteDesde: new Date('2026-01-01') },
      { desdePasajeros: 51, hastaPasajeros: null, precioMensual: '150.00', vigenteDesde: new Date('2026-01-01') },
    ],
  });

  await prisma.mensajeRapido.createMany({
    data: MENSAJES_RAPIDOS_GENERALES.map((texto, indice) => ({ texto, orden: indice + 1 })),
  });

  const empresa = await prisma.empresa.create({
    data: {
      razonSocial: 'Transportes Escolares Ejemplo SRL',
      identificacionFiscal: '217654320018',
      pais: 'UY',
      zonaHoraria: 'America/Montevideo',
      emailContacto: 'contacto@ejemplo.local',
      telefono: '099 400 000',
    },
  });

  const encargada = await nuevoUsuario('Laura', 'Gómez', 'empresa@ejemplo.local', '099 400 001');
  const conductor = await nuevoUsuario('Carlos', 'Pérez', 'conductor@ejemplo.local', '099 400 002');
  const padreUno = await nuevoUsuario('Martín', 'López', 'padre1@ejemplo.local', '099 400 003');
  const padreDos = await nuevoUsuario('Sofía', 'Fernández', 'padre2@ejemplo.local', '099 400 004');

  await prisma.membresia.createMany({
    data: [
      { usuarioId: encargada.id, empresaId: empresa.id, rol: 'empresa' },
      { usuarioId: conductor.id, empresaId: empresa.id, rol: 'conductor', creadaPorId: encargada.id },
      { usuarioId: padreUno.id, empresaId: empresa.id, rol: 'padre', creadaPorId: encargada.id },
      { usuarioId: padreDos.id, empresaId: empresa.id, rol: 'padre', creadaPorId: encargada.id },
    ],
  });

  const camioneta = await prisma.camioneta.create({
    data: { empresaId: empresa.id, patente: 'SBA 1234', marcaModelo: 'Mercedes-Benz Sprinter', capacidad: 19 },
  });

  const escuela = await prisma.destino.create({
    data: {
      empresaId: empresa.id,
      nombre: 'Escuela N° 1',
      tipo: 'escuela',
      direccion: 'Av. 18 de Julio 1360, Montevideo',
      lat: '-34.9055000',
      lng: '-56.1860000',
    },
  });

  const casaUno = { direccion: 'Av. Brasil 3000, Montevideo', lat: '-34.9083000', lng: '-56.1490000' };
  const casaDos = { direccion: 'Bulevar Artigas 1250, Montevideo', lat: '-34.9010000', lng: '-56.1640000' };
  const puntoEscuela = { direccion: escuela.direccion, lat: '-34.9055000', lng: '-56.1860000' };

  const datosRecorrido = {
    empresaId: empresa.id,
    destinoId: escuela.id,
    conductorId: conductor.id,
    camionetaId: camioneta.id,
    diasSemana: '1,2,3,4,5',
  };

  const ida = await prisma.recorrido.create({
    data: {
      ...datosRecorrido,
      nombre: 'Escuela N° 1 - Ida',
      sentido: 'ida',
      horaAproximada: hora('07:00'),
      paradas: {
        create: [
          { orden: 1, tipo: 'casa', ...casaUno, horaEstimada: hora('07:00') },
          { orden: 2, tipo: 'casa', ...casaDos, horaEstimada: hora('07:15') },
          { orden: 3, tipo: 'destino', ...puntoEscuela, horaEstimada: hora('07:40') },
        ],
      },
    },
    include: { paradas: { orderBy: { orden: 'asc' } } },
  });

  const vuelta = await prisma.recorrido.create({
    data: {
      ...datosRecorrido,
      nombre: 'Escuela N° 1 - Vuelta',
      sentido: 'vuelta',
      horaAproximada: hora('17:00'),
      paradas: {
        create: [
          { orden: 1, tipo: 'destino', ...puntoEscuela, horaEstimada: hora('17:00') },
          { orden: 2, tipo: 'casa', ...casaDos, horaEstimada: hora('17:25') },
          { orden: 3, tipo: 'casa', ...casaUno, horaEstimada: hora('17:40') },
        ],
      },
    },
    include: { paradas: { orderBy: { orden: 'asc' } } },
  });

  const hijos = [
    { padre: padreUno, nombre: 'Tomás', casa: casaUno, paradaIda: ida.paradas[0], paradaVuelta: vuelta.paradas[2] },
    { padre: padreDos, nombre: 'Valentina', casa: casaDos, paradaIda: ida.paradas[1], paradaVuelta: vuelta.paradas[1] },
  ];

  for (const hijo of hijos) {
    await prisma.pasajero.create({
      data: {
        empresaId: empresa.id,
        nombre: hijo.nombre,
        apellido: hijo.padre.apellido,
        fechaNacimiento: new Date('2017-03-15'),
        // Su casa: de acá salen sus paradas
        ...hijo.casa,
        padres: { create: { padreId: hijo.padre.id, parentesco: hijo.padre.nombre === 'Sofía' ? 'madre' : 'padre' } },
        recorridos: {
          create: [
            { recorridoId: ida.id, paradaId: hijo.paradaIda.id },
            { recorridoId: vuelta.id, paradaId: hijo.paradaVuelta.id },
          ],
        },
      },
    });
  }

  console.log('Datos de ejemplo cargados.');
}

async function principal() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL');
  const prisma = crearClientePrisma(url);
  try {
    await sembrar(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
