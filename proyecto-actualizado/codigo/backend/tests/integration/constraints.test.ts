import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { freshMigratedDatabase, prismaErrorCode } from './helpers/database';

const UNIQUE = 'P2002';
const FOREIGN_KEY = 'P2003';
const MISSING_ID = 999_999_999n;

let client: PrismaClient;
let sequence = 0;
const next = () => ++sequence;

/** Una empresa mínima: administrador, destino, vehículo, familia, pasajero y recorrido. */
async function createCompany() {
  const n = next();
  const admin = await client.user.create({
    data: { email: `admin${n}@test.local`, firstName: 'Admin', lastName: String(n), phone: '099000000' },
  });
  const company = await client.company.create({
    data: {
      name: `Empresa ${n}`,
      country: 'UY',
      timeZone: 'America/Montevideo',
      taxId: `TAX${n}`,
      contactName: 'Contacto',
      contactPhone: '099000000',
      contactEmail: `empresa${n}@test.local`,
      billingDay: 22,
    },
  });
  const destination = await client.destination.create({
    data: { companyId: company.id, name: 'Colegio', addressLine: 'Calle 1', lat: '-34.9', lng: '-56.1' },
  });
  const vehicle = await client.vehicle.create({
    data: { companyId: company.id, licensePlate: `PLATE ${n}`, seats: 10 },
  });
  const family = await client.family.create({ data: { companyId: company.id, name: `Familia ${n}` } });
  const passenger = await client.passenger.create({
    data: {
      companyId: company.id,
      familyId: family.id,
      firstName: 'Pasajero',
      lastName: String(n),
      destinationId: destination.id,
      documentNumber: `DOC${n}`,
    },
  });
  const route = await client.route.create({
    data: {
      companyId: company.id,
      name: `Recorrido ${n}`,
      direction: 'OUTBOUND',
      weekdays: 31,
      departureTime: new Date('1970-01-01T07:00:00Z'),
    },
  });
  return { admin, company, destination, vehicle, family, passenger, route };
}

async function startTrip(fixture: Awaited<ReturnType<typeof createCompany>>) {
  return client.trip.create({
    data: {
      companyId: fixture.company.id,
      routeId: fixture.route.id,
      date: new Date('2026-12-15T00:00:00Z'),
      direction: 'OUTBOUND',
      inProgressRouteId: fixture.route.id,
      driverId: fixture.admin.id,
      vehicleId: fixture.vehicle.id,
      clientId: crypto.randomUUID(),
      startedAt: new Date(),
    },
  });
}

beforeAll(async () => {
  ({ client } = await freshMigratedDatabase());
});

afterAll(async () => {
  await client?.$disconnect();
});

describe('unique keys', () => {
  it('[RN-20] rejects a passenger document that another passenger of the same company has', async () => {
    const { company, family, destination, passenger } = await createCompany();
    const code = await prismaErrorCode(
      client.passenger.create({
        data: {
          companyId: company.id,
          familyId: family.id,
          firstName: 'Otro',
          lastName: 'Pasajero',
          destinationId: destination.id,
          documentNumber: passenger.documentNumber,
        },
      }),
    );
    expect(code).toBe(UNIQUE);
  });

  it('[RN-20] accepts the same document in another company, and passengers without a document yet', async () => {
    const first = await createCompany();
    const second = await createCompany();
    await expect(
      client.passenger.create({
        data: {
          companyId: second.company.id,
          familyId: second.family.id,
          firstName: 'Mismo',
          lastName: 'Documento',
          destinationId: second.destination.id,
          documentNumber: first.passenger.documentNumber,
        },
      }),
    ).resolves.toBeDefined();
    for (let i = 0; i < 2; i++) {
      await client.passenger.create({
        data: {
          companyId: second.company.id,
          familyId: second.family.id,
          firstName: 'Sin',
          lastName: 'Documento',
          destinationId: second.destination.id,
        },
      });
    }
  });

  it('[RN-74] allows one account per email', async () => {
    const { admin } = await createCompany();
    const code = await prismaErrorCode(
      client.user.create({ data: { email: admin.email, firstName: 'Otra', lastName: 'Cuenta', phone: '099000000' } }),
    );
    expect(code).toBe(UNIQUE);
  });

  it('[RN-07] a deleted account frees its email for a new account', async () => {
    const { admin } = await createCompany();
    await client.user.update({
      where: { id: admin.id },
      data: { status: 'DELETED', deletedAt: new Date(), deletedEmail: admin.email, email: null },
    });
    const other = await client.user.create({
      data: { email: `other${next()}@test.local`, firstName: 'B', lastName: 'B', phone: '099000000' },
    });
    await client.user.update({
      where: { id: other.id },
      data: { status: 'DELETED', deletedAt: new Date(), deletedEmail: other.email, email: null },
    });

    const again = await client.user.create({
      data: { email: admin.email, firstName: 'Nueva', lastName: 'Cuenta', phone: '099000000' },
    });
    expect(again.id).not.toBe(admin.id);
    expect(await client.user.count({ where: { email: null, status: 'DELETED' } })).toBeGreaterThanOrEqual(2);
  });

  it('[V-03] allows only one trip in progress per route', async () => {
    const fixture = await createCompany();
    await startTrip(fixture);
    expect(await prismaErrorCode(startTrip(fixture))).toBe(UNIQUE);
  });

  it('[V-13] stores a trip sent twice with the same client id only once', async () => {
    const fixture = await createCompany();
    const trip = await startTrip(fixture);
    await client.trip.update({ where: { id: trip.id }, data: { inProgressRouteId: null, status: 'FINISHED' } });
    const code = await prismaErrorCode(
      client.trip.create({
        data: {
          companyId: fixture.company.id,
          routeId: fixture.route.id,
          date: trip.date,
          direction: 'OUTBOUND',
          driverId: fixture.admin.id,
          vehicleId: fixture.vehicle.id,
          clientId: trip.clientId,
          startedAt: new Date(),
        },
      }),
    );
    expect(code).toBe(UNIQUE);
  });

  it('[E-03] rejects a repeated license plate within the same company', async () => {
    const { company, vehicle } = await createCompany();
    const code = await prismaErrorCode(
      client.vehicle.create({ data: { companyId: company.id, licensePlate: vehicle.licensePlate, seats: 8 } }),
    );
    expect(code).toBe(UNIQUE);
  });

  it('[D-42] accepts the ONLINE payment method, planned for online collection (X-05)', async () => {
    const { company } = await createCompany();
    const tier = await client.priceTier.create({
      data: { minPassengers: 1, priceUsd: '30.00', validFrom: new Date('2026-01-01T00:00:00Z') },
    });
    const period = await client.membershipPeriod.create({
      data: {
        companyId: company.id,
        startsOn: new Date('2026-11-22T00:00:00Z'),
        endsOn: new Date('2026-12-21T00:00:00Z'),
        dueOn: new Date('2026-11-22T00:00:00Z'),
        priceTierId: tier.id,
        peakPassengers: 3,
        amountUsd: '30.00',
      },
    });
    const admin = await client.user.findFirstOrThrow({ where: { isSystemAdmin: false } });
    const payment = await client.membershipPayment.create({
      data: { membershipPeriodId: period.id, method: 'ONLINE', paidOn: period.dueOn, recordedBy: admin.id },
    });
    expect(payment.method).toBe('ONLINE');
  });

  it('[D-42] keeps one membership period per company and start date', async () => {
    const { company } = await createCompany();
    const tier = await client.priceTier.create({
      data: { minPassengers: 1, priceUsd: '30.00', validFrom: new Date('2026-01-01T00:00:00Z') },
    });
    const period = {
      companyId: company.id,
      startsOn: new Date('2026-12-22T00:00:00Z'),
      endsOn: new Date('2027-01-21T00:00:00Z'),
      dueOn: new Date('2026-12-22T00:00:00Z'),
      priceTierId: tier.id,
      peakPassengers: 5,
      amountUsd: '30.00',
    };
    await client.membershipPeriod.create({ data: period });
    expect(await prismaErrorCode(client.membershipPeriod.create({ data: period }))).toBe(UNIQUE);
  });
});

describe('foreign keys', () => {
  it('[RN-08] rejects a passenger whose family does not exist', async () => {
    const { company, destination } = await createCompany();
    const code = await prismaErrorCode(
      client.passenger.create({
        data: {
          companyId: company.id,
          familyId: MISSING_ID,
          firstName: 'Huérfano',
          lastName: 'Sin familia',
          destinationId: destination.id,
        },
      }),
    );
    expect(code).toBe(FOREIGN_KEY);
  });

  it('[RN-08] rejects a stop of a route that does not exist', async () => {
    const code = await prismaErrorCode(
      client.stop.create({
        data: {
          routeId: MISSING_ID,
          sortOrder: 1,
          name: 'Parada',
          addressLine: 'Calle 1',
          lat: '-34.9',
          lng: '-56.1',
          minutesFromDeparture: 0,
        },
      }),
    );
    expect(code).toBe(FOREIGN_KEY);
  });

  it('[RN-71] does not let a family with passengers be deleted (deletions are logical)', async () => {
    const { family } = await createCompany();
    expect(await prismaErrorCode(client.family.delete({ where: { id: family.id } }))).toBe(FOREIGN_KEY);
  });

  it('[RN-33] does not let a vehicle used in a trip be deleted', async () => {
    const fixture = await createCompany();
    await startTrip(fixture);
    expect(await prismaErrorCode(client.vehicle.delete({ where: { id: fixture.vehicle.id } }))).toBe(FOREIGN_KEY);
  });

  it('[RN-70] deleting an old trip also deletes its stops, passengers, marks and locations', async () => {
    const fixture = await createCompany();
    const trip = await startTrip(fixture);
    const stop = await client.tripStop.create({
      data: { tripId: trip.id, sortOrder: 1, type: 'DESTINATION', name: 'Colegio', lat: '-34.9', lng: '-56.1' },
    });
    const tripPassenger = await client.tripPassenger.create({
      data: { tripId: trip.id, passengerId: fixture.passenger.id, homeStopId: stop.id, destinationStopId: stop.id },
    });
    await client.mark.create({
      data: {
        tripPassengerId: tripPassenger.id,
        status: 'BOARDED',
        clientId: crypto.randomUUID(),
        capturedAt: new Date(),
        receivedAt: new Date(),
        userId: fixture.admin.id,
      },
    });
    await client.location.create({
      data: { tripId: trip.id, lat: '-34.9', lng: '-56.1', capturedAt: new Date(), receivedAt: new Date() },
    });

    await client.trip.delete({ where: { id: trip.id } });

    expect(await client.tripStop.count({ where: { tripId: trip.id } })).toBe(0);
    expect(await client.tripPassenger.count({ where: { tripId: trip.id } })).toBe(0);
    expect(await client.mark.count({ where: { tripPassengerId: tripPassenger.id } })).toBe(0);
    expect(await client.location.count({ where: { tripId: trip.id } })).toBe(0);
    expect(await client.passenger.count({ where: { id: fixture.passenger.id } })).toBe(1);
  });
});
