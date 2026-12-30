import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { DEFAULT_FEE_SETTINGS } from '../src/services/fee.service';
import { permissionMessages } from '../src/services/permission.service';
import { companyWorld } from './helpers/companies';

type Permission = 'NONE' | 'VIEW' | 'VIEW_AND_RECORD';

/**
 * Hoy es el 16/12; el módulo está prendido desde octubre, vence el 10 y avisa 3 días antes.
 * - López: Ana, activa desde noviembre, en el recorrido del conductor: debe noviembre (vencida).
 * - Pérez: Sofía, pagó noviembre y diciembre: al día.
 * - Gómez: Juan, activo en diciembre, con su propio día 18: por vencer. Va en otro recorrido.
 * - Ruiz (sin activar), Díaz (dado de baja) y una familia de otra empresa no aparecen.
 */
async function listWorld(driverPermission: Permission = 'VIEW') {
  const world = companyWorld();
  const { memory } = world;
  const scope = { companyId: world.company.id };
  const [admin, driver, guardian] = [
    await world.userWith(['ADMIN']),
    await world.userWith(['DRIVER']),
    await world.userWith(['GUARDIAN']),
  ];
  const enable = (permission: Permission, enabled = true) =>
    memory.repositories.fees.saveSettings(scope, {
      enabled,
      enabledOn: '2026-10-01',
      settings: { ...DEFAULT_FEE_SETTINGS, driverPermission: permission },
    });
  await enable(driverPermission);
  const child = (family: string, firstName: string, data: { activatedAt?: Date | null; deactivatedAt?: Date } = {}) =>
    memory.addPassenger(world.company.id, {
      firstName,
      lastName: family,
      status: 'READY',
      familyId: memory.addFamilyGroup(world.company.id, family).id,
      activatedAt: new Date('2026-11-20T15:00:00Z'),
      ...data,
    });
  const ana = child('López', 'Ana');
  const sofia = child('Pérez', 'Sofía', { activatedAt: new Date('2026-11-01T15:00:00Z') });
  const juan = child('Gómez', 'Juan', { activatedAt: new Date('2026-12-01T15:00:00Z') });
  child('Ruiz', 'Eva', { activatedAt: null });
  child('Díaz', 'Raúl', { deactivatedAt: new Date('2026-12-01T15:00:00Z') });
  const outsider = memory.addPassenger(world.other.id, {
    familyId: memory.addFamilyGroup(world.other.id, 'Ajena').id,
    activatedAt: new Date('2026-11-01T15:00:00Z'),
  });
  await memory.repositories.fees.saveSettings(
    { companyId: world.other.id },
    { enabled: true, enabledOn: '2026-10-01', settings: DEFAULT_FEE_SETTINGS },
  );
  for (const month of ['2026-11', '2026-12']) {
    await memory.repositories.fees.createPayment(scope, {
      familyId: sofia.familyId,
      month,
      paidOn: '2026-12-01',
      note: null,
      recordedBy: admin.userId,
      createdAt: new Date('2026-12-01T12:00:00Z'),
    });
  }
  await memory.repositories.fees.setDueDay(scope, juan.familyId, 18);
  const ida = memory.addRoute(world.company.id, driver.userId, 'Ida');
  memory.assign(ana.id, null, ida.id);
  const otherDriver = await world.userWith(['DRIVER']);
  const club = memory.addRoute(world.company.id, otherDriver.userId, 'Club');
  memory.assign(juan.id, null, club.id);

  const list = (query = '', user = admin) =>
    world.api().get(`/api/v1/fees/families${query}`).set(world.bearer(user.token));
  /** Baja el Excel y lo lee: el nombre del archivo y cada fila como texto. */
  const exported = async (query = '', user: { token: string } = admin) => {
    const response = await world
      .api()
      .get(`/api/v1/fees/families/export${query}`)
      .set(world.bearer(user.token))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
    if (response.status !== 200) return { status: response.status, body: JSON.parse(response.body.toString()) };
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(response.body);
    const sheet = workbook.worksheets[0]!;
    const rows: (string | number)[][] = [];
    sheet.eachRow((row) => rows.push((row.values as (string | number)[]).slice(1)));
    return {
      status: response.status,
      type: response.headers['content-type'],
      disposition: response.headers['content-disposition'],
      sheet: sheet.name,
      rows,
    };
  };
  return {
    ...world,
    scope,
    admin,
    driver,
    guardian,
    otherDriver,
    ana,
    sofia,
    juan,
    outsider,
    ida,
    club,
    enable,
    list,
    exported,
  };
}

const names = (body: { families: { family: { name: string } }[] }) => body.families.map((one) => one.family.name);

describe('listado de cuotas (C-05, C-11)', () => {
  it('[C-05] [C-11] the families with an active child, by name, with their status and the summary of the month', async () => {
    const world = await listWorld();
    const response = await world.list();
    expect(response.status).toBe(200);
    expect(response.body.month).toBe('2026-12');
    expect(response.body.summary).toEqual({ upToDate: 1, dueSoon: 1, overdue: 1 });
    expect(names(response.body)).toEqual(['Gómez', 'López', 'Pérez']);
    expect(response.body.families).toEqual([
      {
        family: { id: world.juan.familyId.toString(), name: 'Gómez' },
        passengers: [{ id: world.juan.id.toString(), firstName: 'Juan', lastName: 'Gómez' }],
        dueDay: 18,
        customDueDay: 18,
        status: 'DUE_SOON',
        owedSince: null,
        next: { month: '2026-12', dueDate: '2026-12-18' },
      },
      {
        family: { id: world.ana.familyId.toString(), name: 'López' },
        passengers: [{ id: world.ana.id.toString(), firstName: 'Ana', lastName: 'López' }],
        dueDay: 10,
        customDueDay: null,
        status: 'OVERDUE',
        owedSince: '2026-11',
        next: { month: '2026-11', dueDate: '2026-11-10' },
      },
      {
        family: { id: world.sofia.familyId.toString(), name: 'Pérez' },
        passengers: [{ id: world.sofia.id.toString(), firstName: 'Sofía', lastName: 'Pérez' }],
        dueDay: 10,
        customDueDay: null,
        status: 'UP_TO_DATE',
        owedSince: null,
        next: { month: '2027-01', dueDate: '2027-01-10' },
      },
    ]);
  });

  it('[C-05] [C-11] filters by status keeping the summary, and by route counting only that route', async () => {
    const world = await listWorld();
    for (const [status, family] of [
      ['OVERDUE', 'López'],
      ['DUE_SOON', 'Gómez'],
      ['UP_TO_DATE', 'Pérez'],
    ]) {
      const response = await world.list(`?status=${status}`);
      expect(names(response.body)).toEqual([family]);
      expect(response.body.summary).toEqual({ upToDate: 1, dueSoon: 1, overdue: 1 });
    }
    const byRoute = await world.list(`?routeId=${world.club.id}`);
    expect(names(byRoute.body)).toEqual(['Gómez']);
    expect(byRoute.body.summary).toEqual({ upToDate: 0, dueSoon: 1, overdue: 0 });
    expect(names((await world.list(`?routeId=${world.club.id}&status=OVERDUE`)).body)).toEqual([]);
    // Un recorrido de otra empresa no tiene a nadie de esta (RN-08).
    const foreign = world.memory.addRoute(world.other.id, null, 'Ajena');
    world.memory.assign(world.outsider.id, null, foreign.id);
    expect((await world.list(`?routeId=${foreign.id}`)).body.families).toEqual([]);
  });

  it('[C-05] says what is wrong in each filter', async () => {
    const world = await listWorld();
    const wrong = await world.list('?status=LATE&routeId=x');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { status: 'Elegí un estado.', routeId: 'El id no es válido.' },
    });
  });

  it('[C-04] [C-05] [C-11] an undone payment is owed again in the list and the summary', async () => {
    const world = await listWorld();
    // Se deshace el pago de diciembre de los Pérez, el más nuevo.
    const { fees } = world.memory.repositories;
    const [december] = (await fees.familyFee(world.scope, world.sofia.familyId))!.payments;
    await fees.undoPayment(world.scope, december!.id, new Date());
    // Hoy es 16: diciembre ya venció.
    const response = await world.list('?status=OVERDUE');
    expect(names(response.body)).toEqual(['López', 'Pérez']);
    expect(response.body.summary).toEqual({ upToDate: 0, dueSoon: 1, overdue: 2 });
    expect(response.body.families[1]).toMatchObject({
      owedSince: '2026-12',
      next: { month: '2026-12', dueDate: '2026-12-10' },
    });
  });
});

describe('quién ve el listado (C-01, C-12)', () => {
  it('[C-12] the driver sees only the families of his routes, if the company allows it', async () => {
    const world = await listWorld('VIEW');
    const mine = await world.list('', world.driver);
    expect(mine.status).toBe(200);
    expect(names(mine.body)).toEqual(['López']);
    expect(mine.body.summary).toEqual({ upToDate: 0, dueSoon: 0, overdue: 1 });
    expect(names((await world.list(`?routeId=${world.club.id}`, world.driver)).body)).toEqual([]);
    expect(names((await world.list('', world.otherDriver)).body)).toEqual(['Gómez']);
    await world.enable('VIEW_AND_RECORD');
    expect(names((await world.list('', world.driver)).body)).toEqual(['López']);

    await world.enable('NONE');
    const refused = await world.list('', world.driver);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({ code: 'FORBIDDEN', message: permissionMessages.forbidden });
    // El administrador que además maneja ve todas.
    const both = await world.userWith(['ADMIN', 'DRIVER']);
    expect(names((await world.list('', both)).body)).toEqual(['Gómez', 'López', 'Pérez']);
  });

  it('[C-09] [RN-63] the families do not see the list', async () => {
    const world = await listWorld();
    const response = await world.list('', world.guardian);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('[C-01] [RN-60] turned off, the list does not exist', async () => {
    const world = await listWorld();
    await world.enable('VIEW', false);
    for (const response of [await world.list(), await world.list('', world.driver), await world.exported()]) {
      expect(response.status).toBe(404);
      expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
  });
});

describe('Excel de cuotas (C-05)', () => {
  it('[C-05] downloads the list with the filters applied', async () => {
    const world = await listWorld();
    const file = await world.exported();
    expect(file).toMatchObject({
      status: 200,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename=cuotas-2026-12-16.xlsx',
      sheet: 'Cuotas',
    });
    expect(file.rows).toEqual([
      ['Familia', 'Chicos', 'Estado', 'Debe desde', 'Próximo vencimiento', 'Día de vencimiento'],
      ['Gómez', 'Juan Gómez', 'Por vencer', '', '2026-12-18', 18],
      ['López', 'Ana López', 'Vencida', '2026-11', '2026-11-10', 10],
      ['Pérez', 'Sofía Pérez', 'Al día', '', '2027-01-10', 10],
    ]);
    world.memory.addPassenger(world.company.id, {
      firstName: 'Leo',
      lastName: 'López',
      familyId: world.ana.familyId,
      activatedAt: new Date('2026-12-01T15:00:00Z'),
    });
    const filtered = await world.exported('?status=OVERDUE');
    expect(filtered.rows!.slice(1)).toEqual([
      ['López', 'Ana López, Leo López', 'Vencida', '2026-11', '2026-11-10', 10],
    ]);
    expect((await world.exported(`?routeId=${world.club.id}`)).rows!.slice(1).map((row) => row[0])).toEqual(['Gómez']);
  });

  it('[C-05] only the company downloads it', async () => {
    const world = await listWorld('VIEW_AND_RECORD');
    const refused = await world.exported('', world.driver);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({ code: 'FORBIDDEN', message: permissionMessages.forbidden });
    const wrong = await world.exported('?status=LATE');
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields).toEqual({ status: 'Elegí un estado.' });
  });
});
