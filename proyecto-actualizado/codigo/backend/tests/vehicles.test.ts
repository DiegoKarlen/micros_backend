import { describe, expect, it } from 'vitest';
import { vehicleListSchema, vehicleSchema } from '@micros/shared';
import { messages } from '../src/lib/errors';
import { vehicleMessages } from '../src/services/vehicle.service';
import { companyWorld } from './helpers/companies';

async function vehicleWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const driver = await world.userWith(['DRIVER']);
  const as = world.bearer(admin.token);
  const api = {
    list: (query = '') => world.api().get(`/api/v1/vehicles${query}`).set(as),
    get: (id: string | bigint) => world.api().get(`/api/v1/vehicles/${id}`).set(as),
    create: (body: object) => world.api().post('/api/v1/vehicles').set(as).send(body),
    update: (id: string | bigint, body: object) => world.api().patch(`/api/v1/vehicles/${id}`).set(as).send(body),
    deactivate: (id: string | bigint) => world.api().post(`/api/v1/vehicles/${id}/deactivate`).set(as),
    activate: (id: string | bigint) => world.api().post(`/api/v1/vehicles/${id}/activate`).set(as),
  };
  const driverOf = (userId: bigint) => {
    const user = world.memory.users.find((u) => u.id === userId)!;
    return { id: userId.toString(), firstName: user.firstName, lastName: user.lastName };
  };
  return { ...world, admin, driver, vehicles: api, driverOf };
}

describe('vehículos (E-03)', () => {
  it('[E-03] creates a vehicle with plate, seats and regular driver, and logs it', async () => {
    const world = await vehicleWorld();
    const response = await world.vehicles.create({
      licensePlate: ' saa   1234 ',
      seats: 15,
      regularDriverId: world.driver.userId.toString(),
    });

    expect(response.status).toBe(201);
    const vehicle = vehicleSchema.parse(response.body);
    expect(vehicle).toEqual({
      id: vehicle.id,
      licensePlate: 'SAA 1234',
      seats: 15,
      regularDriver: world.driverOf(world.driver.userId),
      active: true,
      createdAt: '2026-12-16T12:00:00.000Z',
    });
    expect(world.memory.vehicles.find((v) => v.id === BigInt(vehicle.id))).toMatchObject({
      companyId: world.company.id,
      licensePlate: 'SAA 1234',
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.admin.userId,
      entity: 'vehicle',
      entityId: BigInt(vehicle.id),
      action: 'CREATE',
      after: { licensePlate: 'SAA 1234', seats: 15, regularDriverId: world.driver.userId.toString(), active: true },
    });
    expect(world.memory.changeLog.at(-1)!.before).toBeUndefined();
  });

  it('[E-03] a vehicle can be created without a regular driver', async () => {
    const world = await vehicleWorld();
    const response = await world.vehicles.create({ licensePlate: 'AB-123', seats: 1 });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ licensePlate: 'AB-123', seats: 1, regularDriver: null });
    const nullDriver = await world.vehicles.create({ licensePlate: 'AB-124', seats: 99, regularDriverId: null });
    expect(nullDriver.status).toBe(201);
    expect(nullDriver.body).toMatchObject({ seats: 99, regularDriver: null });
    expect(world.memory.changeLog.at(-1)!.after).toMatchObject({ regularDriverId: null });
  });

  it('[E-03] [UX-09] rejects a plate already used in the company, with a message that says what to do', async () => {
    const world = await vehicleWorld();
    await world.vehicles.create({ licensePlate: 'SAA 1234', seats: 15 });
    const logged = world.memory.changeLog.length;

    const response = await world.vehicles.create({ licensePlate: 'saa 1234', seats: 10 });

    expect(response.status).toBe(409);
    expect(response.body.error).toEqual({
      code: 'LICENSE_PLATE_TAKEN',
      message: vehicleMessages.plateTaken,
      fields: { licensePlate: vehicleMessages.plateTaken },
    });
    expect(world.memory.vehicles).toHaveLength(1);
    expect(world.memory.changeLog).toHaveLength(logged);
  });

  it('[RN-08] the same plate can exist in another company', async () => {
    const world = await vehicleWorld();
    world.memory.addVehicle(world.other.id, null, { licensePlate: 'SAA 1234' });
    expect((await world.vehicles.create({ licensePlate: 'SAA 1234', seats: 15 })).status).toBe(201);
  });

  it('[E-03] the regular driver has to be an active driver of the company', async () => {
    const world = await vehicleWorld();
    const otherDriver = await world.userWith(['DRIVER'], world.other.id);
    const inactive = await world.userWith(['DRIVER']);
    world.memory.members.find((m) => m.userId === inactive.userId)!.status = 'INACTIVE';
    const deleted = await world.userWith(['DRIVER']);
    world.memory.users.find((u) => u.id === deleted.userId)!.status = 'DELETED';

    for (const user of [world.admin, otherDriver, inactive, deleted]) {
      const response = await world.vehicles.create({
        licensePlate: 'SAA 1234',
        seats: 15,
        regularDriverId: user.userId.toString(),
      });
      expect(response.status, user.email).toBe(400);
      expect(response.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: messages.validation,
        fields: { regularDriverId: vehicleMessages.notADriver },
      });
    }
    expect(world.memory.vehicles).toEqual([]);
    expect(world.memory.changeLog.filter((row) => row.entity === 'vehicle')).toEqual([]);
  });

  it('[E-03] validates plate and seats at their limits', async () => {
    const world = await vehicleWorld();
    const status = async (body: object) => (await world.vehicles.create(body)).status;
    expect(await status({ licensePlate: 'AB', seats: 15 })).toBe(400);
    expect(await status({ licensePlate: 'ABC', seats: 15 })).toBe(201);
    expect(await status({ licensePlate: 'A'.repeat(20), seats: 15 })).toBe(201);
    expect(await status({ licensePlate: 'B'.repeat(21), seats: 15 })).toBe(400);
    expect(await status({ licensePlate: '-AB1', seats: 15 })).toBe(400);
    expect(await status({ licensePlate: 'AB1-', seats: 15 })).toBe(400);
    expect(await status({ licensePlate: 'AB.12', seats: 15 })).toBe(400);
    expect(await status({ licensePlate: 'CDE', seats: 0 })).toBe(400);
    expect(await status({ licensePlate: 'CDE', seats: 100 })).toBe(400);
    expect(await status({ licensePlate: 'CDE', seats: 1.5 })).toBe(400);
    expect(await status({ licensePlate: 'CDE', seats: '15' })).toBe(400);
    expect(await status({ seats: 15 })).toBe(400);
    expect(await status({ licensePlate: 'CDE', seats: 15, regularDriverId: 'x' })).toBe(400);

    const response = await world.vehicles.create({ licensePlate: 'CDE', seats: 0 });
    expect(response.body.error.fields).toEqual({ seats: 'Revisá la cantidad de lugares: de 1 a 99.' });
  });

  it('[E-03] lists the vehicles of the company by plate, filtered by active, paginated', async () => {
    const world = await vehicleWorld();
    world.memory.addVehicle(world.company.id, null, { licensePlate: 'BBB 2' });
    world.memory.addVehicle(world.company.id, world.driver.userId, { licensePlate: 'AAA 1' });
    world.memory.addVehicle(world.company.id, null, { licensePlate: 'CCC 3', active: false });
    world.memory.addVehicle(world.other.id, null, { licensePlate: 'AAA 0' });

    const all = vehicleListSchema.parse((await world.vehicles.list()).body);
    expect(all.total).toBe(3);
    expect(all.data.map((v) => v.licensePlate)).toEqual(['AAA 1', 'BBB 2', 'CCC 3']);
    expect(all.data[0]!.regularDriver).toEqual(world.driverOf(world.driver.userId));
    expect(
      (await world.vehicles.list('?active=true')).body.data.map((v: { licensePlate: string }) => v.licensePlate),
    ).toEqual(['AAA 1', 'BBB 2']);
    expect((await world.vehicles.list('?active=false')).body).toMatchObject({
      total: 1,
      data: [{ licensePlate: 'CCC 3' }],
    });
    const page2 = (await world.vehicles.list('?pageSize=2&page=2')).body;
    expect(page2.total).toBe(3);
    expect(page2.data.map((v: { licensePlate: string }) => v.licensePlate)).toEqual(['CCC 3']);
    expect((await world.vehicles.list('?active=si')).status).toBe(400);
  });

  it('[E-03] shows one vehicle', async () => {
    const world = await vehicleWorld();
    const stored = world.memory.addVehicle(world.company.id, null, { licensePlate: 'AAA 1', seats: 20 });
    const response = await world.vehicles.get(stored.id);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: stored.id.toString(),
      licensePlate: 'AAA 1',
      seats: 20,
      regularDriver: null,
      active: true,
      createdAt: '2026-12-01T12:00:00.000Z',
    });
    expect((await world.vehicles.get('abc')).status).toBe(400);
  });

  it('[E-03] changes plate, seats and regular driver, and logs before and after', async () => {
    const world = await vehicleWorld();
    const stored = world.memory.addVehicle(world.company.id, null, { licensePlate: 'AAA 1', seats: 20 });

    const response = await world.vehicles.update(stored.id, {
      licensePlate: 'aaa 2',
      seats: 12,
      regularDriverId: world.driver.userId.toString(),
    });

    expect(response.status).toBe(200);
    expect(vehicleSchema.parse(response.body)).toMatchObject({
      licensePlate: 'AAA 2',
      seats: 12,
      regularDriver: world.driverOf(world.driver.userId),
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      userId: world.admin.userId,
      entity: 'vehicle',
      entityId: stored.id,
      action: 'UPDATE',
      before: { licensePlate: 'AAA 1', seats: 20, regularDriverId: null, active: true },
      after: { licensePlate: 'AAA 2', seats: 12, regularDriverId: world.driver.userId.toString(), active: true },
    });

    // Sin conductor en el cambio, el habitual sigue.
    const keeps = await world.vehicles.update(stored.id, { seats: 14 });
    expect(keeps.body).toMatchObject({ seats: 14, regularDriver: world.driverOf(world.driver.userId) });
    // null saca al conductor habitual; lo demás queda como estaba.
    const removed = await world.vehicles.update(stored.id, { regularDriverId: null });
    expect(removed.body).toMatchObject({ licensePlate: 'AAA 2', seats: 14, regularDriver: null });
    const seatsOnly = await world.vehicles.update(stored.id, { seats: 30 });
    expect(world.memory.changeLog.at(-1)!.after).toMatchObject({ seats: 30, regularDriverId: null });
    expect(seatsOnly.body).toMatchObject({ licensePlate: 'AAA 2', seats: 30, regularDriver: null });
  });

  it('[E-03] a change has to bring something, valid', async () => {
    const world = await vehicleWorld();
    const stored = world.memory.addVehicle(world.company.id, null);
    const empty = await world.vehicles.update(stored.id, {});
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({
      _: 'Mandá la matrícula, los lugares o el conductor habitual para cambiar.',
    });
    expect((await world.vehicles.update(stored.id, { seats: 0 })).status).toBe(400);
    const notADriver = await world.vehicles.update(stored.id, { regularDriverId: world.admin.userId.toString() });
    expect(notADriver.status).toBe(400);
    expect(notADriver.body.error.fields).toEqual({ regularDriverId: vehicleMessages.notADriver });
    expect(world.memory.changeLog.filter((row) => row.entity === 'vehicle')).toEqual([]);
  });

  it('[E-03] changing to a plate of another vehicle of the company is rejected and nothing changes', async () => {
    const world = await vehicleWorld();
    world.memory.addVehicle(world.company.id, null, { licensePlate: 'AAA 1' });
    const second = world.memory.addVehicle(world.company.id, null, { licensePlate: 'BBB 2', seats: 10 });

    const response = await world.vehicles.update(second.id, { licensePlate: 'AAA 1', seats: 30 });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('LICENSE_PLATE_TAKEN');
    expect(second).toMatchObject({ licensePlate: 'BBB 2', seats: 10 });
    expect(world.memory.changeLog).toEqual([]);
    // Su propia matrícula no choca consigo misma.
    expect((await world.vehicles.update(second.id, { licensePlate: 'BBB 2' })).status).toBe(200);
  });

  it('[RN-33] deactivates a vehicle instead of deleting it, and activates it again', async () => {
    const world = await vehicleWorld();
    const stored = world.memory.addVehicle(world.company.id, world.driver.userId, { licensePlate: 'AAA 1' });

    const off = await world.vehicles.deactivate(stored.id);
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ id: stored.id.toString(), active: false });
    expect(world.memory.vehicles).toHaveLength(1);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'vehicle',
      entityId: stored.id,
      action: 'DEACTIVATE',
      before: { active: true },
      after: { active: false, licensePlate: 'AAA 1' },
    });

    // Desactivar de nuevo no cambia nada ni deja otra fila.
    const logged = world.memory.changeLog.length;
    expect((await world.vehicles.deactivate(stored.id)).body).toMatchObject({ active: false });
    expect(world.memory.changeLog).toHaveLength(logged);

    const on = await world.vehicles.activate(stored.id);
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ active: true });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      action: 'UPDATE',
      before: { active: false },
      after: { active: true },
    });
    expect((await world.vehicles.activate(stored.id)).body).toMatchObject({ active: true });
    expect(world.memory.changeLog).toHaveLength(logged + 1);
  });

  it('[RN-08] a vehicle of another company does not exist for this one', async () => {
    const world = await vehicleWorld();
    const foreign = world.memory.addVehicle(world.other.id, null, { licensePlate: 'OTR 1', seats: 10 });

    for (const response of [
      await world.vehicles.get(foreign.id),
      await world.vehicles.update(foreign.id, { seats: 12 }),
      await world.vehicles.deactivate(foreign.id),
      await world.vehicles.activate(foreign.id),
      await world.vehicles.get(999_999n),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    expect(foreign).toMatchObject({ seats: 10, active: true });
    expect(world.memory.changeLog).toEqual([]);
  });
});
