import type { RouteDetail } from '@micros/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  apiError,
  company,
  fakeApi,
  list,
  me,
  openApp,
  passenger,
  passengerDetail,
  route,
  routeDetail,
  stop,
  tokensFor,
} from '../../test/app';

type Handlers = Parameters<typeof fakeApi>[0];

const corner = { ...stop('14', 'Rivera y Soca', '07:20', []), manual: true };
const detail = routeDetail(route('1', 'Ida al colegio'), {
  stops: [stop('11', 'Casa de mamá', '07:12', ['Tomás']), stop('12', 'Casa', '07:26', ['Sofía']), corner],
});
const assignment = (id: string, firstName: string, startDate: string | null = null, endDate: string | null = null) => ({
  passenger: { id, firstName, lastName: 'López' },
  startDate,
  endDate,
});

function open(handlers: Handlers = {}, data: RouteDetail = detail, path = `/routes/${data.id}`) {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /routes': list([data]),
    [`GET /routes/${data.id}`]: { body: data },
    [`GET /routes/${data.id}/passengers`]: list([assignment('110', 'Tomás'), assignment('120', 'Sofía')]),
    ...handlers,
  });
  return { api, user: openApp(path, tokensFor('1')) };
}
const stopRows = async () =>
  within(await screen.findByRole('region', { name: 'Paradas' }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('strong')!.textContent);

describe('stops and dates of a route', () => {
  it('[R-06] changes the name and the time of a stop', async () => {
    const renamed = routeDetail(route('1', 'Ida al colegio'), {
      stops: [{ ...detail.stops[0]!, name: 'Casa de la abuela', estimatedTime: '07:05' }, ...detail.stops.slice(1)],
    });
    const { api } = open({
      'PATCH /routes/1/stops/11': { body: renamed },
      'GET /routes/1': () => ({ body: api.to('PATCH /routes/1/stops/11').length ? renamed : detail }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar Casa de mamá' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cambiar Casa de mamá' });
    expect(within(dialog).getByLabelText('Hora estimada')).toHaveValue('07:12');
    // Solo las paradas a mano se borran.
    expect(within(dialog).queryByRole('button', { name: 'Borrar la parada' })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Nombre de la parada'), { target: { value: 'Casa de la abuela' } });
    fireEvent.change(within(dialog).getByLabelText('Hora estimada'), { target: { value: '07:05' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Guardaste Casa de la abuela')).toBeInTheDocument();
    expect(await stopRows()).toEqual(['Casa de la abuela', 'Casa', 'Rivera y Soca', 'Colegio Sur']);
    expect(screen.getByText('Tomás · ~07:05')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1/stops/11').map(({ body }) => body)).toEqual([
      { name: 'Casa de la abuela', estimatedTime: '07:05' },
    ]);
  });

  it('[R-06] sends only what changed, shows what the API refuses, and closes without changes', async () => {
    const { api } = open({
      'PATCH /routes/1/stops/12': apiError(400, 'VALIDATION', 'Revisá los datos.', {
        estimatedTime: 'La hora de la parada no puede ser antes de la salida.',
      }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar Casa' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to('PATCH /routes/1/stops/12')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar Casa' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Hora estimada'), { target: { value: '06:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByLabelText('Hora estimada')).toHaveAccessibleDescription(
      'La hora de la parada no puede ser antes de la salida. La calcula el sistema; cambiala si sabés que pasa a otra hora.',
    );
    expect(api.to('PATCH /routes/1/stops/12').map(({ body }) => body)).toEqual([{ estimatedTime: '06:00' }]);
  });

  it('[R-16] a stop made by hand can be deleted, unless somebody gets on there', async () => {
    let fail = true;
    const without = routeDetail(route('1', 'Ida al colegio'), { stops: detail.stops.slice(0, 2) });
    const { api } = open({
      'GET /routes/1': () => ({ body: fail ? detail : without }),
      'DELETE /routes/1/stops/14': () =>
        fail
          ? apiError(409, 'STOP_NOT_EMPTY', 'En esa parada suben pasajeros. Sacalos del recorrido antes de borrarla.')
          : { body: without },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar Rivera y Soca' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Borrar la parada' }));
    expect(
      await within(dialog).findByText('En esa parada suben pasajeros. Sacalos del recorrido antes de borrarla.'),
    ).toBeInTheDocument();

    fail = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Borrar la parada' }));
    expect(await screen.findByText('Borraste Rivera y Soca')).toBeInTheDocument();
    expect(await stopRows()).toEqual(['Casa de mamá', 'Casa', 'Colegio Sur']);
    expect(api.to('DELETE /routes/1/stops/14')).toHaveLength(2);
  });

  it('[R-16] adds a stop marked on the map from Más, with who gets on there', async () => {
    const place = { name: 'Rivera y Comercio', addressLine: 'Rivera y Comercio, Montevideo', lat: -34.9, lng: -56.16 };
    const added = routeDetail(route('1', 'Ida al colegio'), {
      stops: [...detail.stops, { ...stop('15', 'Rivera y Comercio', '07:30', ['Sofía']), manual: true }],
    });
    const { api, user } = open({
      'GET /places': { body: { data: [place] } },
      'POST /routes/1/stops': { body: added },
      'GET /routes/1': () => ({ body: api.to('POST /routes/1/stops').length ? added : detail }),
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar una parada a mano' }));
    const dialog = await screen.findByRole('dialog', { name: 'Agregar una parada a mano' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Sofía López' }));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Elegí el lugar en el mapa.')).toBeInTheDocument();
    expect(api.to('POST /routes/1/stops')).toEqual([]);

    await user.type(within(dialog).getByRole('combobox', { name: 'Buscá la esquina o la dirección' }), 'rivera');
    await user.click(await screen.findByRole('option', { name: /Rivera y Comercio/ }));
    expect(within(dialog).getByLabelText('Nombre de la parada')).toHaveValue('Rivera y Comercio');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Agregaste Rivera y Comercio')).toBeInTheDocument();
    expect(await stopRows()).toEqual(['Casa de mamá', 'Casa', 'Rivera y Soca', 'Rivera y Comercio', 'Colegio Sur']);
    expect(api.to('POST /routes/1/stops').map(({ body }) => body)).toEqual([{ ...place, passengerIds: ['120'] }]);
  });

  it('[R-16] says which passenger cannot use the new stop', async () => {
    const place = { name: 'Rivera y Comercio', addressLine: 'Rivera y Comercio, Montevideo', lat: -34.9, lng: -56.16 };
    const { user } = open({
      'GET /places': { body: { data: [place] } },
      'POST /routes/1/stops': apiError(400, 'VALIDATION', 'Revisá los datos.', {
        'passengerIds.0': 'Ese pasajero no tiene parada en este recorrido.',
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar una parada a mano' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('combobox', { name: 'Buscá la esquina o la dirección' }), 'rivera');
    await user.click(await screen.findByRole('option', { name: /Rivera y Comercio/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Tomás López' }));
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    const row = within(dialog).getByRole('checkbox', { name: 'Tomás López' }).closest('li')!;
    expect(await within(row).findByText('Ese pasajero no tiene parada en este recorrido.')).toBeInTheDocument();
    expect(within(dialog).getByText('Revisá los datos.')).toBeInTheDocument();
  });

  it('[R-08] shows from and until when each one travels, and changes it from the route', async () => {
    const changed = [
      assignment('110', 'Tomás', '2027-03-01', '2027-06-30'),
      assignment('120', 'Sofía', null, '2027-01-15'),
    ];
    let saved = false;
    const { api } = open({
      'GET /routes/1/passengers': () =>
        list(saved ? changed : [assignment('110', 'Tomás'), assignment('120', 'Sofía', null, '2027-01-15')]),
      'PATCH /routes/1/passengers/110': ({ body }) => {
        const { startDate, endDate } = body as { startDate: string; endDate: string };
        if (startDate > endDate) {
          return apiError(400, 'VALIDATION', 'Revisá los datos.', {
            endDate: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
          });
        }
        saved = true;
        return { body: detail };
      },
    });
    const section = await screen.findByRole('region', { name: 'Pasajeros' });
    expect(await within(section).findByText('Sin fechas: viaja siempre')).toBeInTheDocument();
    expect(within(section).getByText('Hasta el 15/1/2027')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'Tomás López' })).toHaveAttribute('href', '/passengers/110');

    fireEvent.click(within(section).getByRole('button', { name: 'Cambiar las fechas de Tomás López' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fechas de Tomás López' });
    fireEvent.change(within(dialog).getByLabelText('Desde'), { target: { value: '2027-07-01' } });
    fireEvent.change(within(dialog).getByLabelText('Hasta'), { target: { value: '2027-06-30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(
      await within(dialog).findByText('La fecha hasta tiene que ser igual o posterior a la fecha desde.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Hasta')).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(within(dialog).getByLabelText('Desde'), { target: { value: '2027-03-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste las fechas de Tomás')).toBeInTheDocument();
    expect(await within(section).findByText('Desde el 1/3/2027 hasta el 30/6/2027')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1/passengers/110').map(({ body }) => body)).toEqual([
      { startDate: '2027-07-01', endDate: '2027-06-30' },
      { startDate: '2027-03-01', endDate: '2027-06-30' },
    ]);
  });

  it('[R-08] clearing both dates sends them empty: from today and with no end', async () => {
    const { api } = open({
      'GET /routes/1/passengers': list([assignment('110', 'Tomás', '2027-03-01')]),
      'PATCH /routes/1/passengers/110': { body: detail },
    });
    const section = await screen.findByRole('region', { name: 'Pasajeros' });
    expect(await within(section).findByText('Desde el 1/3/2027, sin fin')).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Cambiar las fechas de Tomás López' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Desde'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to('PATCH /routes/1/passengers/110').map(({ body }) => body)).toEqual([
      { startDate: null, endDate: null },
    ]);
  });

  it('[R-08] the passenger record shows their routes, their stop and dates, and changes them', async () => {
    const tomas = passenger('110', 'Tomás', 'López', { status: 'READY' });
    const record = passengerDetail(tomas, {
      routes: [
        {
          id: '1',
          name: 'Ida al colegio',
          direction: 'OUTBOUND',
          startDate: null,
          endDate: '2027-06-30',
          stops: [{ id: '11', name: 'Casa de mamá', position: 2 }],
        },
      ],
    });
    const { api } = open(
      {
        'GET /passengers/110': { body: record },
        'GET /passengers/110/weekly-plan': { body: { sameEveryDay: true, entries: [] } },
        'PATCH /routes/1/passengers/110': { body: detail },
      },
      detail,
      '/passengers/110',
    );
    const section = await screen.findByRole('region', { name: 'Recorridos' });
    expect(within(section).getByRole('link', { name: 'Ida al colegio' })).toHaveAttribute('href', '/routes/1');
    expect(within(section).getByText('Ida · Parada 2: Casa de mamá · Hasta el 30/6/2027')).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Cambiar las fechas en Ida al colegio' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fechas de Tomás López' });
    expect(within(dialog).getByLabelText('Hasta')).toHaveValue('2027-06-30');
    fireEvent.change(within(dialog).getByLabelText('Desde'), { target: { value: '2027-01-10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste las fechas de Tomás')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1/passengers/110').map(({ body }) => body)).toEqual([
      { startDate: '2027-01-10', endDate: '2027-06-30' },
    ]);
  });

  it('[R-08] a passenger with no routes says so', async () => {
    const tomas = passenger('110', 'Tomás', 'López', { status: 'READY' });
    open(
      {
        'GET /passengers/110': { body: passengerDetail(tomas, { routes: [] }) },
        'GET /passengers/110/weekly-plan': { body: { sameEveryDay: true, entries: [] } },
      },
      detail,
      '/passengers/110',
    );
    const section = await screen.findByRole('region', { name: 'Recorridos' });
    expect(within(section).getByText('Todavía no está en ningún recorrido.')).toBeInTheDocument();
  });

  it('[R-08] the wizard can give dates to the passengers it adds', async () => {
    const draft = routeDetail(route('1', 'Escuela (ida)', { status: 'DRAFT', wizardStep: 2 }));
    const { api } = open(
      {
        'GET /passengers': ({ query }) =>
          list(query.status === 'READY' ? [passenger('5', 'Mateo', 'Ruiz', { status: 'READY' })] : []),
        'GET /routes/1/passengers': list([]),
        'POST /routes/1/passengers': { body: draft },
        'PATCH /routes/1': { body: draft },
      },
      draft,
      '/routes/1/edit',
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Mateo Ruiz Colegio Sur' }));
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2027-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Revisá las fechas.')).toBeInTheDocument();
    expect(screen.getByLabelText('Hasta')).toHaveAccessibleDescription(
      'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    );
    expect(api.to('POST /routes/1/passengers')).toEqual([]);

    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() =>
      expect(api.to('POST /routes/1/passengers').map(({ body }) => body)).toEqual([
        { passengerIds: ['5'], startDate: '2027-03-01', endDate: null },
      ]),
    );
  });
});
