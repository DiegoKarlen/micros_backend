import { execSync } from 'node:child_process';
import 'dotenv/config';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { crearClientePrisma } from '../../src/utils/baseDeDatos';
import { EMAIL_ADMIN, MENSAJES_RAPIDOS_GENERALES } from '../../prisma/seed';

const urlTest = process.env.DATABASE_URL_TEST;

describe('base de datos desde cero + seed', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    if (!urlTest) throw new Error('Falta DATABASE_URL_TEST (la base se borra en cada corrida)');
    const entorno = { ...process.env, DATABASE_URL: urlTest };
    execSync('npx prisma migrate reset --force', { env: entorno, stdio: 'inherit' });
    execSync('npx prisma db seed', { env: entorno, stdio: 'inherit' });
    prisma = crearClientePrisma(urlTest);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('crea el admin del sistema', async () => {
    const admin = await prisma.usuario.findUniqueOrThrow({ where: { email: EMAIL_ADMIN } });
    expect(admin.esAdminSistema).toBe(true);
  });

  it('carga las tres franjas de precio, la última sin tope', async () => {
    const franjas = await prisma.franjaPrecio.findMany({ orderBy: { desdePasajeros: 'asc' } });
    expect(franjas.map((f) => [f.desdePasajeros, f.hastaPasajeros])).toEqual([
      [1, 10],
      [11, 50],
      [51, null],
    ]);
    expect(franjas.every((f) => f.moneda === 'ARS')).toBe(true);
  });

  it('carga una empresa con conductor, camioneta, escuela y recorridos de ida y vuelta con 3 paradas', async () => {
    const empresa = await prisma.empresa.findFirstOrThrow({
      include: {
        membresias: true,
        camionetas: true,
        destinos: true,
        recorridos: { include: { paradas: true } },
      },
    });

    expect(empresa.estado).toBe('activa');
    expect(empresa.membresias.filter((m) => m.rol === 'conductor')).toHaveLength(1);
    expect(empresa.membresias.filter((m) => m.rol === 'padre')).toHaveLength(2);
    expect(empresa.camionetas).toHaveLength(1);
    expect(empresa.destinos.map((d) => d.tipo)).toEqual(['escuela']);
    expect(empresa.recorridos.map((r) => r.sentido).sort()).toEqual(['ida', 'vuelta']);
    for (const recorrido of empresa.recorridos) {
      expect(recorrido.paradas).toHaveLength(3);
    }
  });

  it('carga dos padres con un hijo cada uno, anotados en ida y vuelta', async () => {
    const pasajeros = await prisma.pasajero.findMany({ include: { padres: true, recorridos: true } });

    expect(pasajeros).toHaveLength(2);
    const padres = new Set(pasajeros.flatMap((p) => p.padres.map((pp) => pp.padreId)));
    expect(padres.size).toBe(2);
    for (const pasajero of pasajeros) {
      expect(pasajero.padres).toHaveLength(1);
      expect(pasajero.recorridos).toHaveLength(2);
    }
  });

  it('carga los mensajes rápidos generales', async () => {
    const mensajes = await prisma.mensajeRapido.findMany({ where: { empresaId: null }, orderBy: { orden: 'asc' } });
    expect(mensajes.map((m) => m.texto)).toEqual(MENSAJES_RAPIDOS_GENERALES);
  });

  it('tiene las 23 tablas del esquema', async () => {
    const tablas = await prisma.$queryRawUnsafe<{ total: bigint }[]>(
      "SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'",
    );
    expect(Number(tablas[0].total)).toBe(23);
  });
});
