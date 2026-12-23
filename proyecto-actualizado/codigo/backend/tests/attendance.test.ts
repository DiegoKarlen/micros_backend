import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { liveTrip } from './helpers/live-trip';

/**
 * El viaje de hoy (16/12): Ana subió y Leo no estaba. Además, dos viajes viejos de la misma ida: el 10,
 * con Ana «No viaja» por una ausencia, y el 12, cancelado con Ana sin marcar.
 */
async function attendanceWorld() {
  const world = await liveTrip('OUTBOUND');
  await world.action('arrive', 'Casa A');
  expect((await world.mark([['Ana', 'BOARDED', 1]])).status).toBe(200);
  await world.action('arrive', 'Casa B');
  expect((await world.mark([['Leo', 'NO_SHOW', 2]])).status).toBe(200);
  const passengerOf = (name: string) =>
    world.trip().passengers.find((one) => one.passenger.firstName === name)!.passenger.id;
  const ana = BigInt(passengerOf('Ana'));
  const today = world.memory.fullTrips.find((trip) => trip.id === BigInt(world.trip().id))!;
  const past = (id: bigint, date: string, status: 'FINISHED' | 'CANCELED', ana: 'NOT_RIDING' | 'PENDING') => {
    world.memory.fullTrips.push({
      ...today,
      id,
      date,
      status,
      startedAt: new Date(`${date}T10:30:00.000Z`),
      passengers: today.passengers.map((one) => ({
        ...one,
        status: one.passenger.firstName === 'Ana' ? ana : 'PENDING',
      })),
    });
  };
  past(7012n, '2026-12-12', 'CANCELED', 'PENDING');
  past(7010n, '2026-12-10', 'FINISHED', 'NOT_RIDING');
  world.memory.absences.push(
    { id: 801n, passengerId: ana, direction: 'BOTH', from: '2026-12-09', to: '2026-12-10', source: 'FAMILY' },
    { id: 802n, passengerId: ana, direction: 'RETURN', from: '2026-12-20', to: '2026-12-21' },
    { id: 803n, passengerId: ana, direction: 'BOTH', from: '2026-12-12', to: '2026-12-12', canceledAt: new Date() },
  );
  const attendance = (query: string, as = world.client, passengerId: bigint | string = ana) =>
    as.get(`/passengers/${passengerId}/attendance?${query}`);
  return { ...world, ana, today, attendance };
}

const line = (trip: { date: string; tripStatus: string; status: string; route: { name: string } }) =>
  `${trip.date} ${trip.route.name} ${trip.tripStatus} ${trip.status}`;

describe('asistencia por pasajero (H-03)', () => {
  it('[H-03] for a period: in which trips she boarded, was not there or did not ride, and her absences', async () => {
    const world = await attendanceWorld();
    const response = await world.attendance('from=2026-12-01&to=2026-12-31');
    expect(response.status).toBe(200);
    const { trips, absences, totals } = response.body;
    expect(trips.map(line)).toEqual([
      '2026-12-10 Escuela (ida) FINISHED NOT_RIDING',
      '2026-12-12 Escuela (ida) CANCELED PENDING',
      '2026-12-16 Escuela (ida) IN_PROGRESS BOARDED',
    ]);
    expect(trips[2]).toEqual({
      id: world.trip().id,
      route: { id: world.today.route.id.toString(), name: 'Escuela (ida)' },
      date: '2026-12-16',
      direction: 'OUTBOUND',
      tripStatus: 'IN_PROGRESS',
      status: 'BOARDED',
    });
    expect(absences).toEqual([
      {
        id: '801',
        passengerId: world.ana.toString(),
        startDate: '2026-12-09',
        endDate: '2026-12-10',
        direction: 'BOTH',
        source: 'FAMILY',
        createdAt: new Date(0).toISOString(),
      },
      expect.objectContaining({ id: '802', startDate: '2026-12-20', direction: 'RETURN', source: 'COMPANY' }),
    ]);
    expect(totals).toEqual({ boarded: 1, noShow: 0, notRiding: 1, unmarked: 1 });

    // Leo, en el mismo viaje, no estaba; «Bajó» también cuenta como que subió.
    const leo = world.today.passengers.find((one) => one.passenger.firstName === 'Leo')!.passenger.id;
    expect((await world.attendance('from=2026-12-16&to=2026-12-16', world.client, leo)).body.totals).toEqual({
      boarded: 0,
      noShow: 1,
      notRiding: 0,
      unmarked: 0,
    });
    world.today.passengers.find((one) => one.passenger.firstName === 'Ana')!.status = 'DROPPED_OFF';
    expect((await world.attendance('from=2026-12-16&to=2026-12-16')).body.totals.boarded).toBe(1);
  });

  it('[H-03] both days of the period count, and nothing outside it', async () => {
    const world = await attendanceWorld();
    const only12 = (await world.attendance('from=2026-12-12&to=2026-12-12')).body;
    expect(only12.trips.map(line)).toEqual(['2026-12-12 Escuela (ida) CANCELED PENDING']);
    expect(only12.absences).toEqual([]);
    const edges = (await world.attendance('from=2026-12-10&to=2026-12-12')).body;
    expect(edges.trips.map(line)).toEqual([
      '2026-12-10 Escuela (ida) FINISHED NOT_RIDING',
      '2026-12-12 Escuela (ida) CANCELED PENDING',
    ]);
    expect(edges.absences.map((one: { id: string }) => one.id)).toEqual(['801']);
    // Una ausencia que termina el día anterior o empieza el siguiente no entra.
    expect((await world.attendance('from=2026-12-11&to=2026-12-19')).body.absences).toEqual([]);
    expect(
      (await world.attendance('from=2026-12-21&to=2026-12-25')).body.absences.map((one: { id: string }) => one.id),
    ).toEqual(['802']);
    const empty = (await world.attendance('from=2026-11-01&to=2026-11-30')).body;
    expect(empty).toEqual({ trips: [], absences: [], totals: { boarded: 0, noShow: 0, notRiding: 0, unmarked: 0 } });
  });

  it('[H-03] the period needs both days, the day until not before the day from', async () => {
    const world = await attendanceWorld();
    const missing = await world.attendance('from=2026-12-01');
    expect(missing.status).toBe(400);
    expect(missing.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { to: 'Revisá la fecha hasta: tiene que ser AAAA-MM-DD.' },
    });
    const reversed = await world.attendance('from=2026-12-02&to=2026-12-01');
    expect(reversed.status).toBe(400);
    expect(reversed.body.error.fields).toEqual({
      to: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    });
  });

  it('[H-03] [RN-08] only the company sees it; another company does not reach her: 404', async () => {
    const world = await attendanceWorld();
    const query = 'from=2026-12-01&to=2026-12-31';
    expect((await world.attendance(query, world.driverClient)).status).toBe(403);
    const mother = await world.userWith(['GUARDIAN']);
    world.memory.addFamily(mother.userId, world.ana, 'GUARDIAN');
    expect((await world.attendance(query, world.as(mother))).status).toBe(403);
    const stranger = world.as(await world.userWith(['ADMIN'], world.other.id));
    const response = await world.attendance(query, stranger);
    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    expect((await world.attendance(query, world.client, '987654')).status).toBe(404);
  });
});
