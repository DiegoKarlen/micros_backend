import type { RouteDetail } from '@micros/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  apiError,
  company,
  destination,
  driver,
  fakeApi,
  list,
  me,
  openApp,
  passenger,
  route,
  routeDetail,
  stop,
  tokensFor,
  vehicle,
} from '../../test/app';

type Handlers = Parameters<typeof fakeApi>[0];

const draft = (extra: Partial<RouteDetail> = {}, step = 1) =>
  routeDetail(
    route('1', 'Escuela (ida)', { status: 'DRAFT', wizardStep: step, pairedRouteId: '2', vehicle: null, driver: null }),
    extra,
  );
const back = routeDetail(
  route('2', 'Escuela (vuelta)', { status: 'DRAFT', direction: 'RETURN', pairedRouteId: '1', departureTime: '12:00' }),
  { stops: [stop('21', 'Casa', '13:20', ['Sofía'])] },
);

function open(path: string, data: RouteDetail | null, handlers: Handlers = {}) {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /routes': list(data ? [data] : []),
    ...(data && { [`GET /routes/${data.id}`]: { body: data }, 'PATCH /routes/1': { body: data } }),
    'GET /routes/2': { body: back },
    'GET /destinations': list([destination('8', 'Colegio Sur'), destination('9', 'Escuela B')]),
    ...handlers,
  });
  return { api, user: openApp(path, tokensFor('1')) };
}
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

describe('the route wizard', () => {
  it('[R-04] creates a round-trip draft with its destination and times, and goes on to the passengers', async () => {
    const created = draft({}, 1);
    const { api } = open('/routes/new', null, {
      'POST /routes': { body: created },
      'GET /routes/1': { body: created },
      'PATCH /routes/1': { body: created },
      'PUT /routes/1/destinations': { body: created },
      'GET /passengers': list([]),
      'GET /routes/1/passengers': list([]),
    });
    expect(await title('¿A dónde van?')).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 5')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Sí, ida y vuelta' })).toBeChecked();

    fireEvent.change(screen.getByLabelText('Nombre del recorrido'), { target: { value: '  Escuela  ' } });
    fireEvent.change(await screen.findByLabelText('Agregar un destino'), { target: { value: '9' } });
    const card = screen.getByRole('listitem', { name: 'Escuela B' });
    fireEvent.change(within(card).getByLabelText('Entrada'), { target: { value: '08:00' } });
    next();

    expect(await title('¿A quiénes llevás?')).toBeInTheDocument();
    expect(screen.getByText('Paso 2 de 5')).toBeInTheDocument();
    expect(api.to('POST /routes').map(({ body }) => body)).toEqual([{ name: 'Escuela', roundTrip: true }]);
    expect(api.to('PUT /routes/1/destinations').map(({ body }) => body)).toEqual([
      { destinations: [{ destinationId: '9', entryTime: '08:00', departureTime: null }] },
    ]);
    // [R-04] El borrador recuerda por dónde va.
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([{ wizardStep: 2 }]);
    expect(screen.getByText('Borrador guardado: si salís, seguís después desde acá.')).toBeInTheDocument();
  });

  it('[R-04] asks for a name and a destination before creating anything', async () => {
    const { api } = open('/routes/new', null, { 'POST /routes': { body: draft() } });
    await title('¿A dónde van?');
    fireEvent.click(screen.getByRole('radio', { name: 'Solo un viaje' }));
    next();
    expect(await screen.findByText('Elegí al menos un destino.')).toBeInTheDocument();

    fireEvent.change(await screen.findByLabelText('Agregar un destino'), { target: { value: '8' } });
    next();
    expect(await screen.findByText('Escribí el nombre del recorrido.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del recorrido')).toHaveAccessibleDescription(
      'Escribí el nombre del recorrido. Si tiene vuelta, se le agrega «(ida)» y «(vuelta)».',
    );
    expect(api.to('POST /routes')).toEqual([]);
  });

  it('[R-12] changes the destinations of a draft: removes one and shows what the API refuses', async () => {
    const data = draft({}, 1);
    const { api } = open('/routes/1/edit', data, {
      'PUT /routes/1/destinations': apiError(400, 'VALIDATION', 'Revisá los datos.', {
        'destinations.0.destinationId': 'Elegí un destino activo.',
      }),
    });
    const card = await screen.findByRole('listitem', { name: 'Colegio Sur' });
    expect(within(card).getByLabelText('Entrada')).toHaveValue('08:00');
    expect(within(card).getByLabelText('Salida')).toHaveValue('13:00');
    fireEvent.change(await screen.findByLabelText('Agregar otro destino'), { target: { value: '9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Escuela B' }));
    next();

    expect(await within(card).findByText('Elegí un destino activo.')).toBeInTheDocument();
    expect(screen.getByText('Revisá los datos.')).toBeInTheDocument();
    expect(api.to('PUT /routes/1/destinations').map(({ body }) => body)).toEqual([
      { destinations: [{ destinationId: '8', entryTime: '08:00', departureTime: '13:00' }] },
    ]);
    // El nombre no cambió: no se manda.
    expect(api.to('PATCH /routes/1')).toEqual([]);
  });

  it('[R-04] [RN-22] picks the ready passengers of those destinations; the waiting ones are apart', async () => {
    const data = draft({ stops: [stop('11', 'Casa', '07:10', ['Tomás'])] }, 2);
    const ready = [
      passenger('110', 'Tomás', 'López', { status: 'READY' }),
      passenger('5', 'Mateo', 'Ruiz', { status: 'READY' }),
      passenger('6', 'Lucía', 'Ruiz', { status: 'READY' }),
    ];
    const { api } = open('/routes/1/edit', data, {
      'GET /passengers': ({ query }) =>
        query.status === 'READY' ? list(ready) : list([passenger('7', 'Sofía', 'Gómez')]),
      'GET /routes/1/passengers': list([
        { passenger: { id: '110', firstName: 'Tomás', lastName: 'López' }, startDate: null, endDate: null },
      ]),
      'POST /routes/1/passengers': apiError(409, 'PASSENGER_NOT_ASSIGNABLE', 'Hay pasajeros que no se pueden sumar.', {
        'passengerIds.1': 'Ningún día va a un destino de este recorrido.',
      }),
    });
    expect(await title('¿A quiénes llevás?')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Tomás López Colegio Sur' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Mateo Ruiz Colegio Sur' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Sofía/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar el link de Sofía Gómez' })).toBeInTheDocument();
    expect(api.to('GET /passengers').map(({ query }) => query)).toEqual([
      { status: 'READY', destinationId: '8', pageSize: '100' },
      { status: 'WAITING_FOR_FAMILY', destinationId: '8', pageSize: '100' },
    ]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Mateo Ruiz Colegio Sur' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lucía Ruiz Colegio Sur' }));
    expect(screen.getByText('Elegiste 3 pasajeros.')).toBeInTheDocument();
    next();

    expect(await screen.findByText('Hay pasajeros que no se pueden sumar.')).toBeInTheDocument();
    const lucia = screen.getByRole('checkbox', { name: 'Lucía Ruiz Colegio Sur' }).closest('li')!;
    expect(within(lucia).getByText('Ningún día va a un destino de este recorrido.')).toBeInTheDocument();
    expect(api.to('POST /routes/1/passengers').map(({ body }) => body)).toEqual([
      { passengerIds: ['5', '6'], startDate: null, endDate: null },
    ]);
    expect(screen.getByText('Paso 2 de 5')).toBeInTheDocument();
  });

  it('[R-04] takes out who was unticked, and asks for at least one', async () => {
    const data = draft({}, 2);
    const assignment = (id: string, firstName: string) => ({
      passenger: { id, firstName, lastName: 'López' },
      startDate: null,
      endDate: null,
    });
    const { api } = open('/routes/1/edit', data, {
      'GET /passengers': ({ query }) =>
        list(query.status === 'READY' ? [passenger('5', 'Tomás', 'López', { status: 'READY' })] : []),
      // Pedro ya no va a ese destino: igual se ve, para poder sacarlo.
      'GET /routes/1/passengers': list([assignment('5', 'Tomás'), assignment('6', 'Pedro')]),
      'DELETE /routes/1/passengers/6': { body: data },
      'GET /vehicles': list([]),
      'GET /members': list([]),
    });
    await title('¿A quiénes llevás?');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tomás López Colegio Sur' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pedro López' }));
    next();
    expect(await screen.findByText('Elegí al menos un pasajero.')).toBeInTheDocument();
    expect(api.to('DELETE /routes/1/passengers/6')).toEqual([]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Tomás López Colegio Sur' }));
    next();
    expect(await title('¿Qué días y a qué hora salís?')).toBeInTheDocument();
    expect(api.to('DELETE /routes/1/passengers/6')).toHaveLength(1);
    expect(api.to('POST /routes/1/passengers')).toEqual([]);
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([{ wizardStep: 3 }]);
  });

  it('[R-05] sets the days and the times of the outbound and of the return', async () => {
    const data = draft({}, 3);
    const { api } = open('/routes/1/edit', data, {
      'PATCH /routes/2': { body: back },
      'GET /vehicles': list([]),
      'GET /members': list([]),
    });
    expect(await title('¿Qué días y a qué hora salís?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'lunes' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'sábado' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Sale a buscarlos (ida)')).toHaveValue('07:00');
    expect(screen.getByLabelText('Sale del primer destino (vuelta)')).toHaveValue('12:00');

    fireEvent.click(screen.getByRole('button', { name: 'miércoles' }));
    fireEvent.click(screen.getByRole('button', { name: 'sábado' }));
    fireEvent.change(screen.getByLabelText('Sale a buscarlos (ida)'), { target: { value: '06:45' } });
    fireEvent.change(screen.getByLabelText('Sale del primer destino (vuelta)'), { target: { value: '13:00' } });
    next();

    expect(await title('¿Qué camioneta y quién maneja?')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([
      { weekdays: [1, 2, 4, 5, 6], departureTime: '06:45' },
      { wizardStep: 4 },
    ]);
    expect(api.to('PATCH /routes/2').map(({ body }) => body)).toEqual([{ departureTime: '13:00' }]);
  });

  it('[R-05] asks for at least one day and a valid return time', async () => {
    const { api } = open('/routes/1/edit', draft({}, 3));
    await title('¿Qué días y a qué hora salís?');
    for (const day of ['lunes', 'martes', 'miércoles', 'jueves', 'viernes']) {
      fireEvent.click(screen.getByRole('button', { name: day }));
    }
    next();
    expect(await screen.findByText('Elegí al menos un día.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'lunes' }));
    fireEvent.change(screen.getByLabelText('Sale del primer destino (vuelta)'), { target: { value: '' } });
    next();
    expect(await screen.findByLabelText('Sale del primer destino (vuelta)')).toHaveAccessibleDescription(
      'Escribí la hora así: 07:30.',
    );
    expect(api.to('PATCH /routes/1')).toEqual([]);
  });

  it('[R-07] chooses the vehicle, which brings its regular driver, and warns when they do not fit', async () => {
    const data = draft({ stops: [stop('11', 'Casa', '07:10', ['Tomás', 'Mateo', 'Lucía'])] }, 4);
    const small = vehicle('3', 'SBA 1234', {
      seats: 2,
      regularDriver: { id: '9', firstName: 'Juan', lastName: 'Pérez' },
    });
    const { api } = open('/routes/1/edit', data, {
      'GET /vehicles': list([small, vehicle('4', 'SBB 5678')]),
      'GET /members': list([driver('9', 'Juan', 'Pérez'), driver('10', 'Ana', 'Díaz')]),
    });
    expect(await title('¿Qué camioneta y quién maneja?')).toBeInTheDocument();
    next();
    expect(await screen.findByText('Elegí una camioneta.')).toBeInTheDocument();
    expect(screen.getByText('Elegí quién maneja.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'SBA 1234 (2 lugares)' }));
    expect(screen.getByRole('radio', { name: 'Juan Pérez' })).toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Van 3 pasajeros y la camioneta tiene 2 lugares. Podés seguir igual.',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Ana Díaz' }));
    // Cambiar de camioneta no pisa al conductor que ya se eligió.
    fireEvent.click(screen.getByRole('radio', { name: 'SBB 5678 (12 lugares)' }));
    expect(screen.getByRole('radio', { name: 'Ana Díaz' })).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    next();

    expect(await title('Revisá y confirmá')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([
      { vehicleId: '4', driverId: '10' },
      { wizardStep: 5 },
    ]);
  });

  it('[R-04] adds a vehicle without leaving the wizard', async () => {
    const created = vehicle('5', 'SBC 1111', { regularDriver: { id: '10', firstName: 'Ana', lastName: 'Díaz' } });
    const { api } = open('/routes/1/edit', draft({}, 4), {
      'GET /vehicles': list([]),
      'GET /members': list([driver('10', 'Ana', 'Díaz')]),
      'POST /vehicles': { body: created },
    });
    await title('¿Qué camioneta y quién maneja?');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar otra camioneta' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Matrícula'), { target: { value: 'SBC 1111' } });
    fireEvent.change(within(dialog).getByLabelText('Lugares para pasajeros'), { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to('POST /vehicles')).toHaveLength(1);
    expect(screen.getByText('Paso 4 de 5')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Ana Díaz' })).toBeChecked();
  });

  it('[R-04] [R-05] reviews the outbound and the return on the map and confirms', async () => {
    const data = draft({ stops: [stop('11', 'Casa', '07:10', ['Sofía'])] }, 5);
    const { api } = open('/routes/1/edit', data, {
      'POST /routes/1/confirm': { body: { ...data, status: 'ACTIVE' } },
    });
    expect(await title('Revisá y confirmá')).toBeInTheDocument();
    const paradas = await screen.findByRole('region', { name: 'Paradas' });
    expect(
      within(paradas)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['1CasaSofía · ~07:10SubirBajarCambiar', 'AColegio Sur~07:40']);
    expect(
      screen.getByText(
        'La vuelta se arma sola, en orden inverso y solo con los que vuelven. Podés cambiar el orden de cada una.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vuelta' }));
    expect(screen.getByRole('button', { name: 'Vuelta' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Paradas' }))
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['AColegio Sur~07:40', '1CasaSofía · ~13:20SubirBajarCambiar']),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar el recorrido' }));
    expect(await screen.findByText('Confirmaste Escuela (ida): ya sale.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Escuela (ida)' })).toBeInTheDocument();
    expect(api.to('POST /routes/1/confirm')).toHaveLength(1);
  });

  it('[R-04] says what is missing when the API refuses to confirm', async () => {
    open('/routes/1/edit', draft({}, 5), {
      'POST /routes/1/confirm': apiError(409, 'ROUTE_INCOMPLETE', 'Falta completar el recorrido.', {
        passengers: 'Sumá al menos un pasajero.',
        'return.driverId': 'Elegí quién maneja la vuelta.',
      }),
      'GET /vehicles': list([]),
      'GET /members': list([]),
    });
    await title('Revisá y confirmá');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar el recorrido' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Falta completar el recorrido.');
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Sumá al menos un pasajero.', 'Elegí quién maneja la vuelta.']);
    fireEvent.click(screen.getByRole('button', { name: 'Atrás' }));
    expect(await title('¿Qué camioneta y quién maneja?')).toBeInTheDocument();
  });

  it('[R-04] a draft goes on from the step it was left at, from its record', async () => {
    open('/routes/1', draft({}, 3), { 'GET /routes/1/day': { body: {} } });
    fireEvent.click(await screen.findByRole('link', { name: 'Seguir armándolo' }));
    expect(await title('¿Qué días y a qué hora salís?')).toBeInTheDocument();
    expect(screen.getByText('Paso 3 de 5')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar con el asistente' })).not.toBeInTheDocument();
  });

  it('[R-04] edits a confirmed route with the same steps, without confirming it again', async () => {
    // Su camioneta y su conductor ya no están entre los activos: igual se ven.
    const active = routeDetail(
      route('1', 'Ida al colegio', { vehicle: { id: '3', licensePlate: 'SBA 1234', seats: 12 } }),
      { stops: [stop('11', 'Casa', '07:10', ['Tomás'])] },
    );
    active.destinations[0]!.departureTime = null;
    const { api } = open('/routes/1', active, {
      'PUT /routes/1/destinations': { body: active },
      'GET /passengers': ({ query }) =>
        list(query.status === 'READY' ? [passenger('110', 'Tomás', 'López', { status: 'READY' })] : []),
      'GET /routes/1/passengers': list([
        { passenger: { id: '110', firstName: 'Tomás', lastName: 'López' }, startDate: null, endDate: null },
      ]),
      'GET /vehicles': list([vehicle('4', 'SBB 5678')]),
      'GET /members': list([driver('10', 'Ana', 'Díaz')]),
    });
    fireEvent.click(await screen.findByRole('link', { name: 'Editar con el asistente' }));
    expect(await title('¿A dónde van?')).toBeInTheDocument();
    expect(screen.queryByText('Borrador guardado: si salís, seguís después desde acá.')).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Sí, ida y vuelta' })).not.toBeInTheDocument();
    const card = screen.getByRole('listitem', { name: 'Colegio Sur' });
    expect(within(card).getByLabelText('Salida')).toHaveValue('');
    fireEvent.change(within(card).getByLabelText('Salida'), { target: { value: '12:30' } });
    fireEvent.change(screen.getByLabelText('Nombre del recorrido'), { target: { value: 'Ida a la escuela' } });
    next();

    expect(await title('¿A quiénes llevás?')).toBeInTheDocument();
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([{ name: 'Ida a la escuela' }]);
    expect(api.to('PUT /routes/1/destinations').map(({ body }) => body)).toEqual([
      { destinations: [{ destinationId: '8', entryTime: '08:00', departureTime: '12:30' }] },
    ]);
    next();
    expect(await title('¿Qué días y a qué hora salís?')).toBeInTheDocument();
    // Sin vuelta en borrador, solo se pregunta su hora.
    expect(screen.queryByLabelText('Sale del primer destino (vuelta)')).not.toBeInTheDocument();
    next();
    expect(await title('¿Qué camioneta y quién maneja?')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'SBA 1234 (12 lugares)' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'SBB 5678 (12 lugares)' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Juan Pérez' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ana Díaz' })).not.toBeChecked();
    next();
    expect(await title('Revisá y confirmá')).toBeInTheDocument();
    // Un recorrido confirmado no guarda el paso.
    expect(api.to('PATCH /routes/1').map(({ body }) => body)).toEqual([
      { name: 'Ida a la escuela' },
      { weekdays: [1, 2, 3, 4, 5], departureTime: '07:00' },
      { vehicleId: '3', driverId: '9' },
    ]);
  });

  it('[R-04] adds a destination without leaving the wizard', async () => {
    const school = { name: 'Liceo Norte', addressLine: 'Rambla 100, Montevideo', lat: -34.91, lng: -56.15 };
    const { api, user } = open('/routes/new', null, {
      'GET /places': { body: { data: [school] } },
      'POST /destinations': { status: 201, body: destination('20', 'Liceo Norte', school) },
    });
    await title('¿A dónde van?');
    await user.click(screen.getByRole('button', { name: 'Crear un destino nuevo' }));
    await user.type(await screen.findByRole('combobox', { name: 'Buscá la escuela o el club' }), 'norte');
    await user.click(await screen.findByRole('option', { name: /Liceo Norte/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('listitem', { name: 'Liceo Norte' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to('POST /destinations')).toHaveLength(1);
    expect(screen.getByText('Paso 1 de 5')).toBeInTheDocument();
  });

  it('[R-04] adds a passenger or resends a link without leaving the wizard', async () => {
    const waiting = passenger('7', 'Sofía', 'Gómez');
    open('/routes/1/edit', draft({}, 2), {
      'GET /passengers': ({ query }) => list(query.status === 'READY' ? [] : [waiting]),
      'GET /routes/1/passengers': list([]),
    });
    expect(await screen.findByText('Todavía no hay pasajeros listos que vayan a estos destinos.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sumar un pasajero' }));
    expect(await screen.findByRole('dialog', { name: 'Sumar un pasajero' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Reenviar el link de Sofía Gómez' }));
    expect(await screen.findByRole('dialog', { name: 'Reenviar el link de Sofía' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Paso 2 de 5')).toBeInTheDocument();
  });

  it('[R-04] a step that does not load can be tried again', async () => {
    let fail = true;
    open('/routes/1/edit', draft({}, 2), {
      'GET /passengers': () => (fail ? apiError(500, 'INTERNAL', 'Error') : list([])),
      'GET /routes/1/passengers': list([]),
    });
    const retry = await screen.findByRole('button', { name: 'Probar de nuevo' });
    fail = false;
    fireEvent.click(retry);
    expect(await title('¿A quiénes llevás?')).toBeInTheDocument();
  });

  it('[R-04] the last step of a confirmed route only goes back to it', async () => {
    const active = routeDetail(route('1', 'Ida al colegio', { pairedRouteId: '2' }));
    const { api } = open('/routes/1/edit?step=5', active);
    await title('Revisá y confirmá');
    expect(screen.queryByText(/La vuelta se arma sola/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(await screen.findByText('Guardaste los cambios de Ida al colegio')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Ida al colegio' })).toBeInTheDocument();
    expect(api.to('POST /routes/1/confirm')).toEqual([]);
  });

  it('[R-04] the list offers to create one', async () => {
    open('/routes', null);
    expect(await screen.findByText('Todavía no hay recorridos')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Crear recorrido' }));
    expect(await title('¿A dónde van?')).toBeInTheDocument();
  });

  it('shows the error and retries when the route does not load', async () => {
    let fail = true;
    const data = draft({}, 3);
    open('/routes/1/edit', data, {
      'GET /routes/1': () => (fail ? apiError(500, 'INTERNAL', 'Error') : { body: data }),
    });
    fail = true;
    const retry = await screen.findByRole('button', { name: 'Probar de nuevo' });
    fail = false;
    fireEvent.click(retry);
    expect(await title('¿Qué días y a qué hora salís?')).toBeInTheDocument();
  });
});
