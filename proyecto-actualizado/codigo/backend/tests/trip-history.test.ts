import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { EXPORT_PAGE_SIZE } from '../src/services/export.service';
import { tripWorld } from './helpers/trips';

/**
 * Un viaje de verdad de hoy (Ana subió, Leo no estaba, Sol no viaja) y, copiados de él, otros días:
 * así hay historial sin esperar días. Cada copia cambia solo lo que dice.
 */
async function history() {
  const world = await tripWorld();
  const route = await world.activeRoute([
    ['Ana', 'A'],
    ['Leo', 'B'],
    ['Sol', 'C'],
  ]);
  world.absent(route.children[2]!.id);
  const started = await world.start(route.id);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  const [ana, leo] = started.body.passengers.map((one: { id: string }) => one.id);
  let uuid = 0;
  const mark = (tripPassengerId: string, status: string) => ({
    tripPassengerId,
    status,
    clientId: `c0ffee00-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
    capturedAt: '2026-12-16T12:01:00.000Z',
  });
  await world.driverClient.post(`/trips/${started.body.id}/marks`, {
    marks: [mark(ana, 'BOARDED'), mark(leo, 'NO_SHOW')],
  });
  const original = world.memory.fullTrips.at(-1)!;
  const otherDriver = await world.userWith(['DRIVER']);
  const otherRoute = { id: 999_001n, name: 'Vuelta club' };
  let next = 990_000n;
  function copy(change: Partial<typeof original>) {
    const trip = { ...original, id: next++, clientId: `copy-${next}`, status: 'FINISHED' as const, ...change };
    world.memory.fullTrips.push(trip);
    return trip.id.toString();
  }
  const trips = {
    today: started.body.id as string,
    yesterday: copy({
      date: '2026-12-15',
      startedAt: new Date('2026-12-15T12:00:00Z'),
      // Ana ya bajó, Leo quedó sin marcar y Sol no viajaba.
      passengers: original.passengers.map((one, index) => ({
        ...one,
        status: (['DROPPED_OFF', 'PENDING', 'NOT_RIDING'] as const)[index]!,
      })),
    }),
    yesterdayLater: copy({ date: '2026-12-15', startedAt: new Date('2026-12-15T19:00:00Z') }),
    byOther: copy({
      date: '2026-12-10',
      startedAt: new Date('2026-12-10T12:00:00Z'),
      routeId: otherRoute.id,
      route: otherRoute,
      driver: { id: otherDriver.userId, firstName: 'Otro', lastName: 'Chofer' },
      stops: original.stops.map((stop) =>
        stop.type === 'DESTINATION' ? { ...stop, destinationId: world.club.id } : stop,
      ),
    }),
  };
  const list = async (query = '', as = world.client) => {
    const response = await as.get(`/trips${query}`);
    return { ...response.body, ids: response.body.data?.map((one: { id: string }) => one.id) };
  };
  /** Baja el Excel y lo lee: el nombre del archivo y cada fila como texto. */
  const exported = async (query = '', user: { token: string } = world.admin) => {
    const response = await world
      .api()
      .get(`/api/v1/trips/export${query}`)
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
      frozen: { state: sheet.views[0]?.state, ySplit: (sheet.views[0] as { ySplit?: number }).ySplit },
      bold: sheet.getRow(1).font?.bold,
      rows,
    };
  };
  return { ...world, route, trips, otherDriver, otherRoute, list, exported };
}

describe('historial de viajes (V-16, H-07)', () => {
  it('[H-07] [V-16] the company sees the trips newest first, with how many boarded, were not there, did not ride or were left unmarked', async () => {
    const world = await history();
    const all = await world.list();
    expect(all.total).toBe(4);
    expect(all.ids).toEqual([
      world.trips.today,
      world.trips.yesterdayLater,
      world.trips.yesterday,
      world.trips.byOther,
    ]);
    expect(all.data[0]).toEqual({
      id: world.trips.today,
      route: { id: world.route.id, name: 'Ida escuela' },
      direction: 'OUTBOUND',
      date: '2026-12-16',
      status: 'IN_PROGRESS',
      startedAt: '2026-12-16T12:00:00.000Z',
      finishedAt: null,
      driver: { id: world.driver.userId.toString(), firstName: expect.any(String), lastName: expect.any(String) },
      vehicle: { id: world.vehicle.id.toString(), licensePlate: world.vehicle.licensePlate },
      passengers: { boarded: 1, noShow: 1, notRiding: 1, unmarked: 0 },
    });
    expect(all.data[2].passengers).toEqual({ boarded: 1, noShow: 0, notRiding: 1, unmarked: 1 });
  });

  it('[H-07] filters by dates (both included), route, destination and driver', async () => {
    const world = await history();
    const { trips } = world;
    expect((await world.list('?from=2026-12-15&to=2026-12-15')).ids).toEqual([trips.yesterdayLater, trips.yesterday]);
    expect((await world.list('?from=2026-12-15')).ids).toEqual([trips.today, trips.yesterdayLater, trips.yesterday]);
    expect((await world.list('?to=2026-12-14')).ids).toEqual([trips.byOther]);
    expect((await world.list(`?routeId=${world.otherRoute.id}`)).ids).toEqual([trips.byOther]);
    expect((await world.list(`?destinationId=${world.club.id}`)).ids).toEqual([trips.byOther]);
    expect((await world.list(`?destinationId=${world.school.id}`)).total).toBe(3);
    expect((await world.list(`?driverId=${world.otherDriver.userId}`)).ids).toEqual([trips.byOther]);
    expect((await world.list(`?driverId=${world.driver.userId}&from=2026-12-16`)).ids).toEqual([trips.today]);
  });

  it('[H-07] pages of 50 by default; the total counts every page', async () => {
    const world = await history();
    const first = await world.list('?pageSize=3');
    expect(first.ids).toHaveLength(3);
    expect(first.total).toBe(4);
    expect((await world.list('?pageSize=3&page=2')).ids).toEqual([world.trips.byOther]);
    expect((await world.list('?pageSize=3&page=3')).ids).toEqual([]);
  });

  it('[V-16] the driver sees only the trips he made, whatever driver he asks for', async () => {
    const world = await history();
    const mine = await world.list('', world.driverClient);
    expect(mine.ids).toEqual([world.trips.today, world.trips.yesterdayLater, world.trips.yesterday]);
    expect((await world.list(`?driverId=${world.otherDriver.userId}`, world.driverClient)).ids).toEqual(mine.ids);
    expect((await world.list('', world.as(world.otherDriver))).ids).toEqual([world.trips.byOther]);
  });

  it('[RN-08] another company never sees these trips', async () => {
    const world = await history();
    const foreign = world.as(await world.userWith(['ADMIN'], world.other.id));
    expect(await world.list('', foreign)).toMatchObject({ data: [], total: 0 });
  });

  it('[H-07] [UX-09] says what is wrong with the filters', async () => {
    const world = await history();
    const error = async (query: string) => (await world.client.get(`/trips${query}`)).body.error;
    expect(await error('?from=2026-12-16&to=2026-12-15')).toMatchObject({
      code: 'VALIDATION_ERROR',
      fields: { to: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.' },
    });
    expect((await error('?from=2026-02-30')).fields).toEqual({
      from: 'Revisá la fecha desde: tiene que ser AAAA-MM-DD.',
    });
    expect((await error('?routeId=abc')).fields).toEqual({ routeId: 'El id no es válido.' });
    expect((await world.list('?from=2026-12-16&to=2026-12-16')).ids).toEqual([world.trips.today]);
  });

  describe('Excel (H-07)', () => {
    const header = [
      'Fecha',
      'Recorrido',
      'Sentido',
      'Estado',
      'Salió',
      'Terminó',
      'Conductor',
      'Vehículo',
      'Subieron',
      'No estaban',
      'No viajaban',
      'Sin marcar',
    ];

    it('[H-07] downloads what the filters leave, every page, one row per trip, times in the company zone', async () => {
      const world = await history();
      const plate = world.memory.fullTrips[0]!.vehicle.licensePlate;
      const driver = `${world.memory.fullTrips[0]!.driver.firstName} ${world.memory.fullTrips[0]!.driver.lastName}`;
      const file = await world.exported('?from=2026-12-15&to=2026-12-16');
      expect(file).toEqual({
        status: 200,
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        disposition: 'attachment; filename=viajes-2026-12-15-a-2026-12-16.xlsx',
        sheet: 'Viajes',
        frozen: { state: 'frozen', ySplit: 1 },
        bold: true,
        rows: [
          header,
          // 12:00 UTC es 9:00 en Montevideo.
          ['2026-12-16', 'Ida escuela', 'Ida', 'En curso', '09:00', '', driver, plate, 1, 1, 1, 0],
          ['2026-12-15', 'Ida escuela', 'Ida', 'Terminado', '16:00', '', driver, plate, 1, 1, 1, 0],
          ['2026-12-15', 'Ida escuela', 'Ida', 'Terminado', '09:00', '', driver, plate, 1, 0, 1, 1],
        ],
      });
    });

    it('[H-07] the other filters, the file name without dates, and the status and direction words', async () => {
      const world = await history();
      world.memory.fullTrips.find((one) => one.id === BigInt(world.trips.byOther))!.direction = 'RETURN';
      const byOther = world.memory.fullTrips.find((one) => one.id === BigInt(world.trips.byOther))!;
      byOther.status = 'CANCELED';
      byOther.finishedAt = new Date('2026-12-10T12:45:00Z');
      const file = await world.exported(`?routeId=${world.otherRoute.id}`);
      expect(file.disposition).toBe('attachment; filename=viajes-2026-12-16.xlsx');
      expect(file.rows!.slice(1)).toEqual([
        [
          '2026-12-10',
          'Vuelta club',
          'Vuelta',
          'Cancelado',
          '09:00',
          '09:45',
          'Otro Chofer',
          byOther.vehicle.licensePlate,
          1,
          1,
          1,
          0,
        ],
      ]);
      byOther.status = 'AUTO_CLOSED';
      expect((await world.exported(`?destinationId=${world.club.id}`)).rows![1]![3]).toBe('Cerrado solo');
      expect((await world.exported(`?driverId=${world.otherDriver.userId}`)).rows).toHaveLength(2);
      expect((await world.exported('?from=2026-12-15')).disposition).toBe(
        'attachment; filename=viajes-2026-12-15.xlsx',
      );
      expect((await world.exported('?to=2026-12-01')).rows).toEqual([header]);
    });

    it('[H-07] more trips than one page still come all, in history order', async () => {
      const world = await history();
      const original = world.memory.fullTrips.at(-1)!;
      for (let index = 0; index < EXPORT_PAGE_SIZE; index++) {
        world.memory.fullTrips.push({
          ...original,
          id: 800_000n + BigInt(index),
          clientId: `bulk-${index}`,
          date: '2026-12-01',
          startedAt: new Date('2026-12-01T12:00:00Z'),
        });
      }
      const rows = (await world.exported()).rows!;
      expect(rows).toHaveLength(1 + 4 + EXPORT_PAGE_SIZE);
      expect(rows.slice(1, 5).map((row) => row[0])).toEqual(['2026-12-16', '2026-12-15', '2026-12-15', '2026-12-10']);
      expect(rows.at(-1)![0]).toBe('2026-12-01');
    });

    it('[H-07] [UX-09] only the company downloads it, and says what is wrong with the filters', async () => {
      const world = await history();
      expect((await world.exported('', world.driver)).status).toBe(403);
      const bad = await world.exported('?from=2026-12-16&to=2026-12-15');
      expect(bad).toEqual({
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_ERROR',
            message: expect.any(String),
            fields: { to: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.' },
          },
        },
      });
    });
  });
});
