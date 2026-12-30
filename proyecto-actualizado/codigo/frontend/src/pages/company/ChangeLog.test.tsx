import type { ChangeLogEntry } from '@micros/shared';
import { screen, within } from '@testing-library/react';
import {
  apiError,
  company,
  destination,
  fakeApi,
  list,
  me,
  openApp,
  passenger,
  passengerDetail,
  tokensFor,
} from '../../test/app';

const carlos = { id: '3', firstName: 'Carlos', lastName: 'Pérez', isSystemAdmin: false };
/** Un cambio de Carlos Pérez el 22/12/2026 al mediodía (UTC), que es el mismo día en cualquier zona. */
const entry = (id: string, extra: Partial<ChangeLogEntry>): ChangeLogEntry => ({
  id,
  createdAt: '2026-12-22T12:00:00.000Z',
  author: 'Carlos Pérez',
  user: carlos,
  entity: 'passenger',
  entityId: '12',
  passengerId: '12',
  passengerName: 'Tomás López',
  action: 'UPDATE',
  before: null,
  after: null,
  ...extra,
});

const open = (path = '/change-log', handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /change-log': list([]),
    ...handlers,
  });
  return { api, user: openApp(path, tokensFor('1')) };
};
/** Cada fila: el título y sus campos, quién y cuándo. */
const rows = () =>
  within(screen.getByRole('table', { name: 'Registro de cambios' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const queries = (api: ReturnType<typeof fakeApi>) => api.to('GET /change-log').map((call) => call.query);

/** El 22/12/2026 a las 9:00 en Montevideo: los últimos 30 días van desde el 23/11. */
const now = new Date('2026-12-22T12:00:00.000Z');
const last30 = '2026-11-23';

describe('change log', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('[E-09] [RN-71] shows each change with who, when, and the value before and after', async () => {
    const { api } = open('/change-log', {
      'GET /change-log': list([
        entry('1', {
          action: 'DEACTIVATE',
          before: { firstName: 'Valentina', status: 'READY', destinationId: '8', ridesReturn: true },
          after: { firstName: 'Valentina', status: 'INACTIVE', destinationId: '8', ridesReturn: false },
        }),
        entry('2', {
          author: 'Sistema',
          user: null,
          entity: 'address',
          before: { shortName: 'Casa', addressLine: 'Av. Brasil 3000', lat: -34.9, status: 'PENDING' },
          after: { shortName: 'Casa', addressLine: 'Av. Brasil 3150', lat: -34.91, status: 'ACCEPTED' },
        }),
        entry('3', {
          entity: 'vehicle',
          entityId: '4',
          passengerId: null,
          passengerName: null,
          action: 'CREATE',
          after: { licensePlate: 'SBA 1234', seats: 12, active: true, regularDriverId: '9' },
        }),
        entry('4', {
          entity: 'route',
          passengerId: null,
          passengerName: null,
          before: { weekdays: [1, 2], departureTime: '07:00', driverId: null },
          after: { weekdays: [1, 2, 3], departureTime: '07:00', driverId: '9' },
        }),
      ]),
    });

    await screen.findByRole('table', { name: 'Registro de cambios' });
    expect(rows().map(([change, who]) => [change, who])).toEqual([
      [
        'Pasajero dado de baja · Tomás López' + 'Estado: Listo para asignar → Inactivo' + 'Viaja a la vuelta: Sí → No',
        'Carlos Pérez',
      ],
      [
        'Domicilio cambiado · Tomás López' +
          'Dirección: Av. Brasil 3000 → Av. Brasil 3150' +
          'Estado: Pendiente → Aceptado',
        'Sistema',
      ],
      ['Camioneta agregada' + 'Matrícula: SBA 1234' + 'Lugares: 12' + 'En uso: Sí', 'Carlos Pérez'],
      ['Recorrido cambiado' + 'Días: lunes y martes → lunes, martes y miércoles', 'Carlos Pérez'],
    ]);
    for (const [, , when] of rows()) expect(when).toMatch(/^22\/12\/26,? 0?9:00$/);
    expect(queries(api)).toEqual([{ from: last30, page: '1' }]);
    expect(screen.getByRole('link', { name: 'Registro de cambios' })).toHaveAttribute('aria-current', 'page');
  });

  it('[E-09] [D-45] marks what the system administrator did, and names the rest by entity and action', async () => {
    open('/change-log', {
      'GET /change-log': list([
        entry('1', {
          author: 'Ana Soto',
          user: { id: '1', firstName: 'Ana', lastName: 'Soto', isSystemAdmin: true },
          entity: 'company',
          passengerId: null,
          passengerName: null,
          action: 'ENTER',
          after: { asSystemAdmin: true },
        }),
        entry('2', { action: 'CORRECTION' }),
        entry('3', { entity: 'trip_passenger', action: 'CORRECTION' }),
        entry('4', { entity: 'fee_settings', passengerId: null, passengerName: null, action: 'UPDATE' }),
      ]),
    });
    await screen.findByRole('table', { name: 'Registro de cambios' });
    expect(rows().map(([change, who]) => [change, who])).toEqual([
      ['El administrador del sistema entró a la empresa', 'Ana Soto Administrador del sistema'],
      ['Pasajero: corrección · Tomás López', 'Carlos Pérez'],
      ['trip_passenger: corrección · Tomás López', 'Carlos Pérez'],
      ['Mensualidades: cambio', 'Carlos Pérez'],
    ]);
  });

  it('[E-09] shows dates, country, time zone and empty values as a person reads them', async () => {
    open('/change-log', {
      'GET /change-log': list([
        entry('1', {
          entity: 'company',
          passengerId: null,
          passengerName: null,
          before: { country: 'UY', timeZone: 'America/Montevideo', taxId: null },
          after: { country: 'AR', timeZone: 'America/Argentina/Buenos_Aires', taxId: '30-12345678-9' },
        }),
        entry('2', {
          entity: 'route_assignment',
          before: { routeId: '6', startDate: null, endDate: '2026-12-31' },
          after: { routeId: '6', startDate: '2027-03-01', endDate: null },
        }),
        entry('3', {
          entity: 'invitation',
          before: { status: 'PENDING', expiresAt: '2026-12-20T12:00:00.000Z' },
          after: { status: 'PAUSED', expiresAt: '2026-12-27T12:00:00.000Z' },
        }),
      ]),
    });
    await screen.findByRole('table', { name: 'Registro de cambios' });
    expect(rows().map(([change]) => change)).toEqual([
      'Datos de la empresa cambiados' +
        'País: Uruguay → Argentina' +
        'Zona horaria: Montevideo → Buenos Aires' +
        'Identificación fiscal: — → 30-12345678-9',
      'Fechas en un recorrido cambiadas · Tomás López' + 'Desde: — → 1/3/2027' + 'Hasta: 31/12/2026 → —',
      // Un estado que la web todavía no conoce se muestra como viene.
      'Invitación cambiada · Tomás López' + 'Estado: Pendiente → PAUSED' + 'Vence: 20/12/2026 → 27/12/2026',
    ]);
  });

  it('[E-09] filters by date, both days included, and says when the range is backwards', async () => {
    const { api, user } = open();
    expect(await screen.findByText('No hay cambios en los últimos 30 días')).toBeInTheDocument();
    expect(screen.queryByLabelText('Desde')).not.toBeInTheDocument();
    // Las otras fechas arrancan en las que se estaban viendo.
    await user.click(screen.getByRole('button', { name: 'Otras fechas' }));
    expect(screen.getByLabelText('Desde')).toHaveValue(last30);
    await user.clear(screen.getByLabelText('Desde'));
    await user.type(screen.getByLabelText('Desde'), '2026-12-01');
    await user.type(screen.getByLabelText('Hasta'), '2026-12-15');
    expect(await screen.findByText('No hay cambios con estos filtros')).toBeInTheDocument();
    expect(queries(api).at(-1)).toEqual({ from: '2026-12-01', to: '2026-12-15', page: '1' });

    await user.clear(screen.getByLabelText('Desde'));
    expect(await screen.findByText('No hay cambios con estos filtros')).toBeInTheDocument();
    expect(queries(api).at(-1)).toEqual({ to: '2026-12-15', page: '1' });
    const asked = api.to('GET /change-log').length;
    await user.type(screen.getByLabelText('Desde'), '2026-12-20');
    expect(screen.getByLabelText('Hasta')).toHaveAccessibleDescription(
      'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(api.to('GET /change-log')).toHaveLength(asked);
  });

  it('[E-09] starts with the last 30 days, and can show every date', async () => {
    const { api, user } = open();
    expect(await screen.findByText('No hay cambios en los últimos 30 días')).toBeInTheDocument();
    const dates = within(screen.getByRole('group', { name: 'Fechas' }));
    expect(dates.getAllByRole('button').map((button) => [button.textContent, button.ariaPressed])).toEqual([
      ['Últimos 30 días', 'true'],
      ['Todas las fechas', 'false'],
      ['Otras fechas', 'false'],
    ]);

    await user.click(dates.getByRole('button', { name: 'Todas las fechas' }));
    expect(await screen.findByText('Todavía no hay cambios')).toBeInTheDocument();
    expect(dates.getByRole('button', { name: 'Todas las fechas' })).toHaveAttribute('aria-pressed', 'true');
    expect(queries(api)).toEqual([{ from: last30, page: '1' }, { page: '1' }]);
  });

  it('[E-09] [RNF-19] today and the times are those of the company, not of the computer', async () => {
    // Ya es 23/12 en Tokio, y todavía 22/12 en Montevideo.
    vi.setSystemTime(new Date('2026-12-22T20:30:00.000Z'));
    const { api } = open('/change-log', {
      'GET /me': { body: me([company('1', 'Transporte Sol', { timeZone: 'Asia/Tokyo' })]) },
      'GET /change-log': list([
        entry('1', {
          createdAt: '2026-12-22T20:15:00.000Z',
          entity: 'invitation',
          before: { expiresAt: '2026-12-24T12:00:00.000Z' },
          after: { expiresAt: '2026-12-24T20:00:00.000Z' },
        }),
      ]),
    });
    await screen.findByRole('table', { name: 'Registro de cambios' });
    expect(rows()[0]![0]).toBe('Invitación cambiada · Tomás López' + 'Vence: 24/12/2026 → 25/12/2026');
    expect(rows()[0]![2]).toMatch(/^23\/12\/26,? 0?5:15$/);
    expect(queries(api)).toEqual([{ from: '2026-11-24', page: '1' }]);
  });

  it('[E-09] shows the changes of one passenger from their record, and then all of them again', async () => {
    const tomas = passenger('12', 'Tomás', 'López', { status: 'READY' });
    const { api, user } = open('/passengers/12', {
      'GET /destinations': list([destination('8', 'Colegio Sur')]),
      'GET /passengers/12': { body: passengerDetail(tomas) },
      'GET /passengers/12/weekly-plan': { body: { entries: [] } },
      'GET /change-log': ({ query }) =>
        list(query.passengerId ? [entry('1', { action: 'CREATE', after: { firstName: 'Tomás' } })] : []),
    });
    await user.click(await screen.findByRole('link', { name: 'Ver cambios' }));

    expect(await screen.findByText('Pasajero: Tomás López')).toBeInTheDocument();
    expect(await screen.findByText('Pasajero agregado')).toBeInTheDocument();
    expect(queries(api)).toEqual([{ passengerId: '12', from: last30, page: '1' }]);

    await user.click(screen.getByRole('button', { name: 'Ver todos los pasajeros' }));
    expect(await screen.findByText('No hay cambios en los últimos 30 días')).toBeInTheDocument();
    expect(queries(api).at(-1)).toEqual({ from: last30, page: '1' });
    expect(
      screen.getByText('Para ver solo los cambios de un pasajero, entrá a su ficha y tocá «Ver cambios».'),
    ).toBeInTheDocument();
  });

  it('[E-09] a passenger that is not valid in the address is explained, without asking the API', async () => {
    const { api } = open('/change-log?passengerId=abc');
    expect(await screen.findByRole('alert')).toHaveTextContent('El pasajero no es válido.');
    expect(api.to('GET /change-log')).toEqual([]);
  });

  it('[E-09] goes through the pages, newest first as the API sends them', async () => {
    const { api, user } = open('/change-log', {
      'GET /change-log': ({ query }) =>
        list([entry(query.page!, { action: 'CREATE', after: { firstName: `Página ${query.page}` } })], 120),
    });
    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguientes' }));
    expect(await screen.findByText('Página 2 de 3')).toBeInTheDocument();
    expect(rows()[0]![0]).toBe('Pasajero agregado · Tomás López' + 'Nombre: Página 2');
    expect(queries(api)).toEqual([
      { from: last30, page: '1' },
      { from: last30, page: '2' },
    ]);
    // Al cambiar las fechas se vuelve a la primera página.
    await user.click(screen.getByRole('button', { name: 'Todas las fechas' }));
    expect(await screen.findByText('Página 1 de 3')).toBeInTheDocument();
    expect(queries(api).at(-1)).toEqual({ page: '1' });
  });

  it('[UX-09] a list that does not load can be asked again', async () => {
    const { api, user } = open('/change-log', {
      'GET /change-log': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.'),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    api.handlers['GET /change-log'] = list([entry('1', { action: 'DEACTIVATE' })]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('Pasajero dado de baja')).toBeInTheDocument();
  });
});
