// Datos de ejemplo para desarrollo (pnpm db:seed). Nunca contra producción.
// Es idempotente: si se corre dos veces no duplica nada.
import { pathToFileURL } from 'node:url';
import { createPrismaClient } from '../src/db/client';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { hashPassword } from '../src/utils/password';

/** Parámetros configurables con su valor por defecto (doc 5, sección 3; P-09). */
export const DEFAULT_PARAMETERS: ReadonlyArray<{ key: string; value: string; description: string }> = [
  { key: 'gps_interval_seconds', value: '5', description: 'Intervalo del GPS (V-12)' },
  { key: 'arriving_minutes_default', value: '5', description: 'Minutos de "llegando" por defecto (RN-51)' },
  {
    key: 'arriving_fallback_meters',
    value: '200',
    description: 'Distancia de "llegando" si no hay estimación (RN-51)',
  },
  { key: 'delayed_trip_minutes', value: '15', description: 'Minutos para "viaje demorado" (RN-52)' },
  {
    key: 'arrival_suggestion_radius_meters',
    value: '50',
    description: 'Radio para sugerir "Llegué a [destino]" (V-08)',
  },
  { key: 'data_retention_days', value: '90', description: 'Retención del histórico (RN-70, D-19)' },
  { key: 'trial_days', value: '30', description: 'Días de prueba de una empresa nueva (RN-01)' },
  { key: 'membership_grace_days', value: '5', description: 'Días de membresía vencida hasta suspender (RN-13)' },
  { key: 'invitation_valid_days', value: '7', description: 'Vigencia de una invitación (RN-02)' },
  { key: 'mark_confirm_seconds', value: '8', description: 'Espera antes de ejecutar una marca (RN-42, UX-07)' },
];

/** Franjas de membresía de ejemplo (los precios reales los carga el administrador del sistema, P-05). */
const PRICE_TIERS = [
  { minPassengers: 1, maxPassengers: 10, priceUsd: '30.00' },
  { minPassengers: 11, maxPassengers: 50, priceUsd: '80.00' },
  { minPassengers: 51, maxPassengers: null, priceUsd: '150.00' },
];

export const SEED_COMPANY_TAX_ID = '219999990011';
const VALID_FROM = new Date('2026-01-01T00:00:00Z');
const MONDAY_TO_FRIDAY = 0b0011111; // lunes = 1 (bit 0) ... viernes (bit 4)

const time = (hhmm: string): Date => new Date(`1970-01-01T${hhmm}:00Z`);

type Tx = Prisma.TransactionClient;

async function upsertUser(
  prisma: PrismaClient,
  passwordHash: string,
  data: { email: string; firstName: string; lastName: string; phone: string; isSystemAdmin?: boolean },
) {
  return prisma.user.upsert({
    where: { email: data.email },
    update: {},
    create: { ...data, passwordHash },
  });
}

/** Carga los datos de ejemplo. Devuelve true si creó la empresa de ejemplo y false si ya estaba. */
export async function seed(prisma: PrismaClient, password: string): Promise<boolean> {
  const passwordHash = await hashPassword(password);

  // Datos del sistema: administrador, parámetros y franjas
  const systemAdmin = await upsertUser(prisma, passwordHash, {
    email: 'admin@micros.local',
    firstName: 'Admin',
    lastName: 'Sistema',
    phone: '+598 99 000 001',
    isSystemAdmin: true,
  });
  for (const parameter of DEFAULT_PARAMETERS) {
    await prisma.parameter.upsert({
      where: { key: parameter.key },
      update: {},
      create: { ...parameter, defaultValue: parameter.value, updatedBy: systemAdmin.id },
    });
  }
  for (const tier of PRICE_TIERS) {
    const existing = await prisma.priceTier.findFirst({
      where: { minPassengers: tier.minPassengers, validFrom: VALID_FROM },
    });
    if (!existing) await prisma.priceTier.create({ data: { ...tier, validFrom: VALID_FROM } });
  }

  // Usuarios de la empresa de ejemplo
  const admin = await upsertUser(prisma, passwordHash, {
    email: 'empresa@ejemplo.local',
    firstName: 'Laura',
    lastName: 'Gómez',
    phone: '+598 99 000 002',
  });
  const drivers = [
    await upsertUser(prisma, passwordHash, {
      email: 'conductor1@ejemplo.local',
      firstName: 'Carlos',
      lastName: 'Pérez',
      phone: '+598 99 000 003',
    }),
    await upsertUser(prisma, passwordHash, {
      email: 'conductor2@ejemplo.local',
      firstName: 'Marta',
      lastName: 'Silva',
      phone: '+598 99 000 004',
    }),
  ];
  const guardians: Awaited<ReturnType<typeof upsertUser>>[] = [];
  for (const [index, lastName] of ['Rodríguez', 'Fernández', 'López', 'Martínez'].entries()) {
    guardians.push(
      await upsertUser(prisma, passwordHash, {
        email: `familia${index + 1}@ejemplo.local`,
        firstName: 'Responsable',
        lastName,
        phone: `+598 99 100 ${String(index + 1).padStart(3, '0')}`,
      }),
    );
  }

  // La empresa y todo lo suyo, en una transacción: o se crea entera o no se crea
  const existing = await prisma.company.findUnique({
    where: { country_taxId: { country: 'UY', taxId: SEED_COMPANY_TAX_ID } },
  });
  if (existing) return false;

  await prisma.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: {
        name: 'Transporte Ejemplo',
        country: 'UY',
        timeZone: 'America/Montevideo',
        taxId: SEED_COMPANY_TAX_ID,
        contactName: 'Laura Gómez',
        contactPhone: '+598 2 000 0000',
        contactEmail: 'empresa@ejemplo.local',
        status: 'ACTIVE',
        trialEndsOn: new Date('2026-12-31T00:00:00Z'),
        // La membresía vence todos los meses el día del alta (D-42)
        billingDay: new Date().getUTCDate(),
      },
    });
    await tx.companyMember.create({ data: { userId: admin.id, companyId: company.id, role: 'ADMIN' } });
    for (const driver of drivers) {
      await tx.companyMember.create({ data: { userId: driver.id, companyId: company.id, role: 'DRIVER' } });
    }
    await tx.user.updateMany({
      where: { id: { in: [admin.id, ...drivers.map((d) => d.id), ...guardians.map((g) => g.id)] } },
      data: { activeCompanyId: company.id },
    });

    const school = await tx.destination.create({
      data: {
        companyId: company.id,
        name: 'Colegio Ejemplo',
        addressLine: 'Av. Italia 3000, Montevideo',
        lat: '-34.886000',
        lng: '-56.150000',
      },
    });
    // Segundo destino, todavía sin recorrido
    await tx.destination.create({
      data: {
        companyId: company.id,
        name: 'Club Ejemplo',
        addressLine: 'Av. Rivera 2500, Montevideo',
        lat: '-34.897000',
        lng: '-56.160000',
      },
    });
    const [van1, van2] = [
      await tx.vehicle.create({
        data: { companyId: company.id, licensePlate: 'SBA 1234', seats: 15, regularDriverId: drivers[0]!.id },
      }),
      await tx.vehicle.create({
        data: { companyId: company.id, licensePlate: 'SBB 5678', seats: 12, regularDriverId: drivers[1]!.id },
      }),
    ];

    // 4 familias con 6 pasajeros; la última tiene dos domicilios
    const familyData = [
      {
        name: 'Familia Rodríguez',
        children: ['Tomás', 'Sofía'],
        addresses: [['Casa', 'Rivera 2100', -34.9001, -56.1605]],
      },
      { name: 'Familia Fernández', children: ['Lucía'], addresses: [['Casa', 'Comercio 1200', -34.8923, -56.1402]] },
      {
        name: 'Familia López',
        children: ['Mateo', 'Valentina'],
        addresses: [['Casa', 'Larrañaga 3300', -34.8801, -56.1552]],
      },
      {
        name: 'Familia Martínez',
        children: ['Joaquín'],
        addresses: [
          ['Casa de mamá', 'Propios 2000', -34.8752, -56.1653],
          ['Casa de papá', 'Garibaldi 2400', -34.8851, -56.1702],
        ],
      },
    ] as const;

    type Rider = {
      passengerId: bigint;
      addressId: bigint;
      addressLine: string;
      lat: number;
      lng: number;
      label: string;
    };
    const riders: Rider[] = [];
    let document = 50000001;
    for (const [index, item] of familyData.entries()) {
      const guardian = guardians[index]!;
      const family = await tx.family.create({ data: { companyId: company.id, name: item.name } });
      const addresses = [];
      for (const [shortName, line, lat, lng] of item.addresses) {
        addresses.push(
          await tx.address.create({
            data: {
              familyId: family.id,
              shortName,
              addressLine: `${line}, Montevideo`,
              lat: lat.toFixed(6),
              lng: lng.toFixed(6),
              createdBy: guardian.id,
            },
          }),
        );
      }
      for (const firstName of item.children) {
        const passenger = await tx.passenger.create({
          data: {
            companyId: company.id,
            familyId: family.id,
            firstName,
            lastName: guardian.lastName,
            documentNumber: String(document++),
            status: 'READY',
            destinationId: school.id,
            activatedAt: VALID_FROM,
          },
        });
        await tx.familyMember.create({
          data: { userId: guardian.id, passengerId: passenger.id, type: 'GUARDIAN', invitedBy: admin.id },
        });
        const home = addresses[0]!;
        riders.push({
          passengerId: passenger.id,
          addressId: home.id,
          addressLine: home.addressLine,
          lat: Number(home.lat),
          lng: Number(home.lng),
          label: `${home.shortName} ${guardian.lastName}`,
        });
        // Plan semanal: lunes a viernes, ida y vuelta. Los viernes, la familia Martínez vuelve a la casa de papá.
        for (let weekday = 1; weekday <= 5; weekday++) {
          for (const direction of ['OUTBOUND', 'RETURN'] as const) {
            const address = direction === 'RETURN' && weekday === 5 && addresses[1] ? addresses[1] : home;
            await tx.weeklyPlan.create({
              data: { passengerId: passenger.id, weekday, direction, addressId: address.id, destinationId: school.id },
            });
          }
        }
      }
    }

    // Recorrido de ida y su vuelta, enlazados (R-05)
    const outbound = await tx.route.create({
      data: {
        companyId: company.id,
        name: 'Colegio Ejemplo · Ida',
        direction: 'OUTBOUND',
        weekdays: MONDAY_TO_FRIDAY,
        departureTime: time('07:00'),
        vehicleId: van1.id,
        driverId: drivers[0]!.id,
        status: 'ACTIVE',
      },
    });
    const inbound = await tx.route.create({
      data: {
        companyId: company.id,
        name: 'Colegio Ejemplo · Vuelta',
        direction: 'RETURN',
        weekdays: MONDAY_TO_FRIDAY,
        departureTime: time('17:00'),
        vehicleId: van2.id,
        driverId: drivers[1]!.id,
        pairedRouteId: outbound.id,
        status: 'ACTIVE',
      },
    });
    await tx.route.update({ where: { id: outbound.id }, data: { pairedRouteId: inbound.id } });
    await tx.routeDestination.create({
      data: { routeId: outbound.id, destinationId: school.id, sortOrder: 1, entryTime: time('07:45') },
    });
    await tx.routeDestination.create({
      data: { routeId: inbound.id, destinationId: school.id, sortOrder: 1, departureTime: time('17:00') },
    });

    // Paradas en orden: la ida pasa por las casas y termina en el colegio; la vuelta, al revés
    const createStops = async (tx2: Tx, routeId: bigint, ordered: Rider[]) => {
      const byAddress = new Map<bigint, Rider[]>();
      for (const rider of ordered) byAddress.set(rider.addressId, [...(byAddress.get(rider.addressId) ?? []), rider]);
      let sortOrder = 1;
      for (const group of byAddress.values()) {
        const first = group[0]!;
        const stop = await tx2.stop.create({
          data: {
            routeId,
            sortOrder,
            name: first.label,
            addressLine: first.addressLine,
            lat: first.lat.toFixed(6),
            lng: first.lng.toFixed(6),
            minutesFromDeparture: (sortOrder - 1) * 8,
          },
        });
        for (const rider of group) {
          await tx2.stopPassenger.create({
            data: { stopId: stop.id, passengerId: rider.passengerId, addressId: rider.addressId },
          });
          await tx2.routeAssignment.create({
            data: { routeId, passengerId: rider.passengerId, createdBy: admin.id },
          });
        }
        sortOrder++;
      }
    };
    await createStops(tx, outbound.id, riders);
    await createStops(tx, inbound.id, [...riders].reverse());
  });
  return true;
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const password = process.env.SEED_PASSWORD;
  if (!databaseUrl) throw new Error('Missing DATABASE_URL: copy .env.example to .env');
  if (!password) throw new Error('Missing SEED_PASSWORD: copy .env.example to .env');
  const prisma = createPrismaClient(databaseUrl);
  try {
    const created = await seed(prisma, password);
    process.stdout.write(created ? 'Seed loaded.\n' : 'Seed already loaded: nothing to do.\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
