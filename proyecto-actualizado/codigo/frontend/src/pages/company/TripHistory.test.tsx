import type { Company, TripSummary } from '@micros/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { apiError, company, destination, fakeApi, list, me, openApp, route, tokensFor } from '../../test/app';

const current = (timeZone = 'America/Montevideo'): Company => ({
  id: '1',
  name: 'Transporte Sol',
  taxId: '210000000018',
  country: 'UY',
  timeZone,
  contactName: 'Laura Gómez',
  contactPhone: '+598 99 000 002',
  contactEmail: 'laura@ejemplo.local',
  status: 'ACTIVE',
  trialEndsOn: null,
  billingDay: 10,
  createdAt: '2026-12-01T12:00:00.000Z',
});
/** La ida del 22/12/2026, de 7:00 a 7:46 en Montevideo, con Juan en SBA 1234. */
const trip = (id: string, extra: Partial<TripSummary> = {}): TripSummary => ({
  id,
  route: { id: '4', name: 'Ida al colegio' },
  direction: 'OUTBOUND',
  date: '2026-12-22',
  status: 'FINISHED',
  startedAt: '2026-12-22T10:00:00.000Z',
  finishedAt: '2026-12-22T10:46:00.000Z',
  driver: { id: '9', firstName: 'Juan', lastName: 'Pérez' },
  vehicle: { id: '3', licensePlate: 'SBA 1234' },
  passengers: { boarded: 8, noShow: 0, notRiding: 0, unmarked: 0 },
  ...extra,
});

const open = (handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /companies/current': { body: current() },
    'GET /routes': list([
      route('4', 'Ida al colegio'),
      route('5', 'Ida al club', { status: 'INACTIVE' }),
      route('6', 'Sin terminar', { status: 'DRAFT' }),
    ]),
    'GET /destinations': list([destination('8', 'Colegio Sur'), destination('7', 'Club Norte', { active: false })]),
    'GET /trips': list([]),
    ...handlers,
  });
  return { api, user: openApp('/trips', tokensFor('1')) };
};
const rows = () =>
  within(screen.getByRole('table', { name: 'Historial de viajes' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const queries = (api: ReturnType<typeof fakeApi>, path = 'GET /trips') => api.to(path).map((call) => call.query);
/** Los últimos 7 días, contando el 22/12. */
const last7 = { from: '2026-12-16', to: '2026-12-22' };

describe('trip history', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Las 9:00 del 22/12/2026 en Montevideo.
    vi.setSystemTime(new Date('2026-12-22T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('[H-07] shows the trips of the last 7 days, with who drove and how many got on', async () => {
    const { api } = open({
      'GET /trips': list([
        trip('1', { passengers: { boarded: 7, noShow: 1, notRiding: 2, unmarked: 0 } }),
        trip('2', { route: { id: '5', name: 'Vuelta a casa' }, direction: 'RETURN', date: '2026-12-21' }),
        trip('3', { date: '2026-12-18', passengers: { boarded: 5, noShow: 2, notRiding: 1, unmarked: 1 } }),
      ]),
    });
    await screen.findByRole('table', { name: 'Historial de viajes' });
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Viaje',
      'Horario',
      'Conductor y camioneta',
      'Subieron',
      'Estado',
    ]);
    expect(rows()).toEqual([
      [
        'Hoy · Ida al colegio' + 'Ida',
        '07:00 a 07:46',
        'Juan Pérez · SBA 1234',
        '7 de 8' + '1 no estaba · 2 no viajaban',
        'Terminado',
      ],
      ['Ayer · Vuelta a casa' + 'Vuelta', '07:00 a 07:46', 'Juan Pérez · SBA 1234', '8 de 8', 'Terminado'],
      [
        '18/12/2026 · Ida al colegio' + 'Ida',
        '07:00 a 07:46',
        'Juan Pérez · SBA 1234',
        '5 de 8' + '2 no estaban · 1 no viajaba · 1 sin marcar',
        'Terminado',
      ],
    ]);
    expect(queries(api)).toEqual([{ ...last7, page: '1' }]);
    expect(screen.getByRole('button', { name: 'Últimos 7 días' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Los viajes viejos se borran solos después de un tiempo.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Historial' })).toHaveAttribute('aria-current', 'page');
  });

  it('[H-07] [RN-45] says how each trip ended, without an end time that is not of the trip', async () => {
    open({
      'GET /trips': list([
        trip('1', { status: 'IN_PROGRESS', finishedAt: null }),
        trip('2', { status: 'CANCELED' }),
        trip('3', { status: 'AUTO_CLOSED', finishedAt: '2026-12-23T03:00:00.000Z' }),
      ]),
    });
    await screen.findByRole('table', { name: 'Historial de viajes' });
    expect(rows().map(([, times, , , status]) => [times, status])).toEqual([
      ['Salió a las 07:00', 'En curso'],
      ['07:00 a 07:46', 'Cancelado'],
      ['Salió a las 07:00', 'Se cerró solo'],
    ]);
  });

  it('[H-07] [RNF-19] today and the times are those of the company, not of the computer', async () => {
    // Ya es 23/12 en Tokio, y todavía 22/12 en Montevideo.
    vi.setSystemTime(new Date('2026-12-22T20:30:00.000Z'));
    const { api } = open({
      'GET /companies/current': { body: current('Asia/Tokyo') },
      'GET /trips': list([
        trip('1', {
          date: '2026-12-23',
          startedAt: '2026-12-22T20:00:00.000Z',
          finishedAt: '2026-12-22T20:25:00.000Z',
        }),
      ]),
    });
    await screen.findByRole('table', { name: 'Historial de viajes' });
    expect(rows()[0]!.slice(0, 2)).toEqual(['Hoy · Ida al colegio' + 'Ida', '05:00 a 05:25']);
    expect(queries(api)).toEqual([{ from: '2026-12-17', to: '2026-12-23', page: '1' }]);
  });

  it('[H-07] filters by route and by destination, also those no longer in use', async () => {
    const { api, user } = open();
    expect(await screen.findByText('No hay viajes en los últimos 7 días')).toBeInTheDocument();
    const options = (name: string) =>
      within(screen.getByRole('combobox', { name }))
        .getAllByRole('option')
        .map((option) => option.textContent);
    await screen.findByRole('option', { name: 'Ida al colegio' });
    await screen.findByRole('option', { name: 'Colegio Sur' });
    expect(options('Recorrido')).toEqual(['Todos los recorridos', 'Ida al colegio', 'Ida al club (desactivado)']);
    expect(options('Destino')).toEqual(['Todos los destinos', 'Colegio Sur', 'Club Norte (desactivado)']);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Recorrido' }), 'Ida al colegio');
    expect(await screen.findByText('No hay viajes con estos filtros')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Destino' }), 'Colegio Sur');
    await waitFor(() =>
      expect(queries(api)).toEqual([
        { ...last7, page: '1' },
        { ...last7, routeId: '4', page: '1' },
        { ...last7, routeId: '4', destinationId: '8', page: '1' },
      ]),
    );
  });

  it('[H-07] filters by date, both days included, and says when the range is backwards', async () => {
    const { api, user } = open();
    await user.click(await screen.findByRole('button', { name: 'Todas las fechas' }));
    expect(await screen.findByText('Todavía no hay viajes')).toBeInTheDocument();
    expect(queries(api).at(-1)).toEqual({ page: '1' });
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();

    // Las otras fechas arrancan en las que se estaban viendo.
    await user.click(screen.getByRole('button', { name: 'Últimos 7 días' }));
    await user.click(screen.getByRole('button', { name: 'Otras fechas' }));
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-12-16');
    expect(screen.getByLabelText('Hasta')).toHaveValue('2026-12-22');
    await user.clear(screen.getByLabelText('Hasta'));
    await user.type(screen.getByLabelText('Hasta'), '2026-12-18');
    await waitFor(() => expect(queries(api).at(-1)).toEqual({ from: '2026-12-16', to: '2026-12-18', page: '1' }));

    const asked = queries(api).length;
    await user.clear(screen.getByLabelText('Hasta'));
    await waitFor(() => expect(queries(api)).toHaveLength(asked + 1));
    await user.type(screen.getByLabelText('Hasta'), '2026-12-10');
    expect(screen.getByLabelText('Hasta')).toHaveAccessibleDescription(
      'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar a Excel' })).toBeDisabled();
    expect(queries(api)).toHaveLength(asked + 1);
  });

  it('[H-07] exports everything that is filtered to Excel, not only the page', async () => {
    const saved: { name: string; content: Blob }[] = [];
    let content: Blob;
    // jsdom no baja archivos: se mira qué archivo se guarda y con qué nombre.
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        content = blob;
        return 'blob:excel';
      },
      revokeObjectURL: () => {},
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, content });
    });
    const { api, user } = open({
      'GET /trips': list([trip('1')], 120),
      'GET /trips/export': { body: 'excel' },
    });
    await user.click(await screen.findByRole('button', { name: 'Siguientes' }));
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'Colegio Sur' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Destino' }), 'Colegio Sur');
    // Un filtro nuevo vuelve a la primera página.
    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Exportar a Excel' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(queries(api, 'GET /trips/export')).toEqual([{ ...last7, destinationId: '8' }]);
    expect(saved[0]!.name).toBe('viajes-2026-12-16-a-2026-12-22.xlsx');
    expect(await saved[0]!.content.text()).toBe('"excel"');

    await user.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    await waitFor(() => expect(queries(api).at(-1)).toEqual({ destinationId: '8', page: '1' }));
    await user.click(await screen.findByRole('button', { name: 'Exportar a Excel' }));
    await waitFor(() => expect(saved).toHaveLength(2));
    expect(saved[1]!.name).toBe('viajes-2026-12-22.xlsx');
  });

  it('[H-07] [UX-09] there is nothing to export without trips, and a failed export says why', async () => {
    const { api, user } = open();
    expect(await screen.findByText('No hay viajes en los últimos 7 días')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar a Excel' })).toBeDisabled();

    api.handlers['GET /trips'] = list([trip('1')]);
    api.handlers['GET /trips/export'] = apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.');
    await user.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    await screen.findByRole('table', { name: 'Historial de viajes' });
    await user.click(screen.getByRole('button', { name: 'Exportar a Excel' }));
    expect(await screen.findByText('Algo falló. Probá de nuevo.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Exportar a Excel' })).toBeEnabled();
  });

  it('[H-07] [UX-16] an empty list says what it is for and what to do next', async () => {
    const { user } = open();
    expect(await screen.findByRole('heading', { name: 'No hay viajes en los últimos 7 días' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Acá vas a ver cada viaje que hagan los conductores, con su horario y quiénes subieron. Para ver los anteriores, elegí «Todas las fechas».',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    expect(await screen.findByRole('heading', { name: 'Todavía no hay viajes' })).toBeInTheDocument();
    expect(
      screen.getByText('Acá vas a ver cada viaje que hagan los conductores, con su horario y quiénes subieron.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Otras fechas' }));
    expect(await screen.findByRole('heading', { name: 'No hay viajes con estos filtros' })).toBeInTheDocument();
    expect(
      screen.getByText('Probá con otras fechas, o con todos los recorridos y todos los destinos.'),
    ).toBeInTheDocument();
  });

  it('[UX-09] what does not load can be asked again', async () => {
    const failure = apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.');
    const { api, user } = open({ 'GET /companies/current': failure, 'GET /trips': failure });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    expect(api.to('GET /trips')).toEqual([]);
    api.handlers['GET /companies/current'] = { body: current() };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));

    expect(await screen.findByRole('combobox', { name: 'Recorrido' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    api.handlers['GET /trips'] = list([trip('1')]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('Hoy · Ida al colegio')).toBeInTheDocument();
  });
});
