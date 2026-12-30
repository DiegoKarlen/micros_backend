import type { Trip, TripPassengerStatus, TripPath } from '@micros/shared';
import { screen, within } from '@testing-library/react';
import { apiError, company, fakeApi, list, me, openApp, tokensFor } from '../../test/app';

const home = (id: string, name: string): Trip['stops'][number] => ({
  id,
  type: 'ADDRESS',
  name,
  addressLine: `${name} 1234`,
  lat: -34.9 + Number(id) / 1000,
  lng: -56.15,
  estimatedTime: '07:15',
  arrivedAt: null,
  departedAt: null,
});
const school = (id: string, name: string, extra: Partial<Trip['stops'][number]> = {}): Trip['stops'][number] => ({
  ...home(id, name),
  type: 'DESTINATION',
  ...extra,
});
const rider = (
  id: string,
  firstName: string,
  homeStopId: string,
  destinationStopId: string,
  status: TripPassengerStatus,
): Trip['passengers'][number] => ({
  id,
  passenger: { id: `1${id}`, firstName, lastName: 'López' },
  homeStopId,
  destinationStopId,
  status,
});
/** La ida del 22/12/2026, de 7:00 a 7:46 en Montevideo: Tomás y Mateo fueron, Lucía no estaba y Sofía no viajaba. */
const outbound: Trip = {
  id: '1',
  route: { id: '4', name: 'Ida al colegio' },
  direction: 'OUTBOUND',
  date: '2026-12-22',
  status: 'FINISHED',
  startedAt: '2026-12-22T10:00:00.000Z',
  finishedAt: '2026-12-22T10:46:00.000Z',
  cancellationReason: null,
  vehicle: { id: '3', licensePlate: 'SBA 1234', seats: 12 },
  driver: { id: '9', firstName: 'Juan', lastName: 'Pérez' },
  stops: [
    home('1', 'Casa de mamá'),
    home('2', 'Rivera y Soca'),
    home('3', 'Casa'),
    school('4', 'Escuela A', { arrivedAt: '2026-12-22T10:35:00.000Z' }),
    school('5', 'Escuela B', { arrivedAt: '2026-12-22T10:45:00.000Z' }),
  ],
  passengers: [
    rider('1', 'Tomás', '1', '4', 'DROPPED_OFF'),
    rider('2', 'Mateo', '2', '4', 'DROPPED_OFF'),
    rider('3', 'Lucía', '2', '5', 'NO_SHOW'),
    rider('4', 'Sofía', '3', '5', 'NOT_RIDING'),
  ],
};
const gps: TripPath = {
  points: [
    { lat: -34.899, lng: -56.15, capturedAt: '2026-12-22T10:01:00.000Z' },
    { lat: -34.897, lng: -56.152, capturedAt: '2026-12-22T10:20:00.000Z' },
    { lat: -34.895, lng: -56.15, capturedAt: '2026-12-22T10:45:00.000Z' },
  ],
  distanceKm: 13.7,
  durationMinutes: 46,
};

const open = (trip: Trip = outbound, handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /trips/1': { body: trip },
    'GET /trips/1/locations': { body: gps },
    ...handlers,
  });
  return { api, user: openApp('/trips/1', tokensFor('1')) };
};
const items = async (name: string) =>
  within(await screen.findByRole('region', { name }))
    .queryAllByRole('listitem')
    .map((item) => item.textContent);
/** Los datos de abajo del título. */
const facts = async () =>
  [...(await screen.findByRole('heading', { level: 1 })).nextElementSibling!.children].map((one) => one.textContent);
const map = () => screen.findByRole('region', { name: 'Ida al colegio en el mapa' });

describe('trip detail', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Las 9:00 del 22/12/2026 en Montevideo.
    vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('[H-01] [RN-73] shows the kilometers, how long it took, the driver and the vehicle', async () => {
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Ida al colegio' })).toBeInTheDocument();
    expect(await screen.findByText('13,7 km')).toBeInTheDocument();
    expect(await facts()).toEqual([
      'Terminado',
      'Ida',
      'Hoy',
      '07:00 a 07:46',
      '46 min',
      '13,7 km',
      'Juan Pérez',
      'SBA 1234',
    ]);
    expect(screen.getByRole('link', { name: 'Historial' })).toHaveAttribute('aria-current', 'page');
  });

  it('[H-01] shows on the map the path of the GPS and the stops in order', async () => {
    open();
    expect(await within(await map()).findByTitle('Casa de mamá')).toHaveTextContent('1');
    const region = await map();
    expect(within(region).getByTitle('Casa')).toHaveTextContent('3');
    expect(within(region).getByTitle('Escuela A')).toHaveTextContent('A');
    expect(within(region).getByTitle('Escuela B')).toHaveTextContent('B');
    await screen.findByText('13,7 km');
    // El camino es el del GPS, y no una línea derecha entre las paradas.
    expect(region.querySelectorAll('.map-path')).toHaveLength(1);
    expect(region.querySelector('.map-line')).toBeNull();
  });

  it('[H-01] on the way there says who got on at each stop, and when it arrived at each school', async () => {
    open();
    expect(await items('Subieron 2 de 3')).toEqual(['Lucía López no estaba', 'Sofía López no viajaba']);
    expect(await items('Paradas y marcas')).toEqual([
      '1' + 'Casa de mamá' + 'Tomás subió',
      '2' + 'Rivera y Soca' + 'Mateo subió · Lucía no estaba',
      '3' + 'Casa' + 'Sofía no viajaba',
      'A' + 'Escuela A' + 'Llegó a las 07:35 · bajaron 2',
      'B' + 'Escuela B' + 'Llegó a las 07:45 · no bajó nadie',
    ]);
  });

  it('[H-01] [RN-47] on the way back says who got off at home, and who was not marked', async () => {
    open({
      ...outbound,
      direction: 'RETURN',
      stops: [
        school('4', 'Escuela A', { departedAt: '2026-12-22T16:05:00.000Z' }),
        school('5', 'Escuela B'),
        home('1', 'Casa de mamá'),
        home('2', 'Rivera y Soca'),
      ],
      passengers: [
        rider('1', 'Tomás', '1', '4', 'DROPPED_OFF'),
        rider('2', 'Mateo', '2', '4', 'BOARDED'),
        rider('3', 'Lucía', '2', '5', 'PENDING'),
        rider('4', 'Ana', '2', '5', 'PENDING'),
      ],
    });
    expect(await items('Subieron 2 de 4')).toEqual(['Sin marcar: Lucía López y Ana López']);
    expect(await items('Paradas y marcas')).toEqual([
      'A' + 'Escuela A' + 'Salió a las 13:05 · subieron 2',
      'B' + 'Escuela B' + 'Sin marcar la salida',
      '1' + 'Casa de mamá' + 'Tomás bajó',
      '2' + 'Rivera y Soca' + 'Mateo quedó sin marcar que bajó · Lucía quedó sin marcar · Ana quedó sin marcar',
    ]);
  });

  it('[H-01] says when everyone got on, and why a trip was canceled', async () => {
    open(
      {
        ...outbound,
        status: 'CANCELED',
        cancellationReason: 'Se rompió la camioneta',
        stops: [home('1', 'Casa de mamá'), school('4', 'Escuela A')],
        passengers: [rider('1', 'Tomás', '1', '4', 'BOARDED')],
      },
      { 'GET /trips/1/locations': { body: { ...gps, durationMinutes: 70 } } },
    );
    expect(await screen.findByText('Se canceló: Se rompió la camioneta')).toBeInTheDocument();
    expect(screen.getByText('Subieron todos los que viajaban.')).toBeInTheDocument();
    expect(await screen.findByText('1 h 10 min')).toBeInTheDocument();
    expect(await items('Paradas y marcas')).toEqual([
      '1' + 'Casa de mamá' + 'Tomás subió',
      'A' + 'Escuela A' + 'Sin marcar la llegada',
    ]);
  });

  it('[H-01] [RN-45] a trip that closed by itself does not say how long it took', async () => {
    open({ ...outbound, status: 'AUTO_CLOSED', finishedAt: '2026-12-23T03:00:00.000Z' });
    await screen.findByText('13,7 km');
    expect(await facts()).toEqual([
      'Se cerró solo',
      'Ida',
      'Hoy',
      'Salió a las 07:00',
      '13,7 km',
      'Juan Pérez',
      'SBA 1234',
    ]);
  });

  it('[H-01] without GPS shows the stops, and does not say it was 0 km', async () => {
    open(outbound, { 'GET /trips/1/locations': { body: { points: [], distanceKm: 0, durationMinutes: 46 } } });
    expect(
      await screen.findByText('No hay ubicaciones del GPS de este viaje: se ven solo las paradas.'),
    ).toBeInTheDocument();
    expect(await within(await map()).findByTitle('Escuela A')).toBeInTheDocument();
    expect((await map()).querySelector('.map-path')).toBeNull();
    expect(await facts()).not.toContain('0 km');
  });

  it('[H-01] [UX-09] if the path does not load the rest is shown, and it can be asked again', async () => {
    const failure = apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.');
    const { api, user } = open(outbound, { 'GET /trips/1/locations': failure });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    expect(await items('Subieron 2 de 3')).toHaveLength(2);
    api.handlers['GET /trips/1/locations'] = { body: gps };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('13,7 km')).toBeInTheDocument();
  });

  it('[UX-09] a trip that is not there says so, and can be asked again', async () => {
    const { api, user } = open(outbound, {
      'GET /trips/1': apiError(404, 'NOT_FOUND', 'No encontramos ese viaje.'),
    });
    expect(await screen.findByText('No encontramos ese viaje.')).toBeInTheDocument();
    api.handlers['GET /trips/1'] = { body: outbound };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ida al colegio' })).toBeInTheDocument();
  });

  it('[H-01] is opened from the history, and goes back to it', async () => {
    const { user } = open(outbound, {
      'GET /routes': list([]),
      'GET /destinations': list([]),
      'GET /trips': list([{ ...outbound, passengers: { boarded: 2, noShow: 1, notRiding: 1, unmarked: 0 } }]),
    });
    await user.click(await screen.findByRole('link', { name: 'Historial de viajes' }));
    await user.click(await screen.findByRole('link', { name: 'Ver el viaje: Hoy · Ida al colegio' }));
    expect(await screen.findByRole('region', { name: 'Subieron 2 de 3' })).toBeInTheDocument();
  });
});
