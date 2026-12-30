import type { RouteDay, RouteDetail } from '@micros/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { apiError, company, fakeApi, list, me, openApp, route, routeDetail, stop, tokensFor } from '../../test/app';

const outbound = route('1', 'Ida al colegio', {
  destinations: [
    { id: '8', name: 'Escuela A' },
    { id: '9', name: 'Escuela B' },
  ],
  pairedRouteId: '2',
  passengerCount: 4,
});
const stops = [
  stop('11', 'Casa de mamá', '07:12', ['Tomás']),
  stop('12', 'Rivera y Soca', '07:20', ['Mateo', 'Lucía']),
  stop('13', 'Casa', '07:26', ['Sofía']),
];
const detail = routeDetail(outbound, { stops, occupancy: { peak: 4, seats: 12, overCapacity: false } });

function open(data: RouteDetail = detail, handlers: Parameters<typeof fakeApi>[0] = {}) {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    [`GET /routes/${data.id}`]: { body: data },
    'GET /routes': list([data]),
    [`GET /routes/${data.id}/passengers`]: list([]),
    ...handlers,
  });
  return { api, user: openApp(`/routes/${data.id}`, tokensFor('1')) };
}
const section = (name: string) => screen.findByRole('region', { name });
const items = (region: HTMLElement) =>
  within(region)
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('a route', () => {
  it('[R-01] [R-03] [R-10] shows its stops in order, then the destinations, on the map and how full it goes', async () => {
    open();
    expect(await screen.findByRole('heading', { level: 1, name: 'Ida al colegio' })).toBeInTheDocument();
    expect(screen.getByText('Lun a vie · 07:00')).toBeInTheDocument();
    expect(screen.getByText('SBA 1234 (12 lugares)')).toBeInTheDocument();
    expect(screen.getByText('Juan Pérez')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver la vuelta' })).toHaveAttribute('href', '/routes/2');

    const list = await section('Paradas');
    expect(items(list)).toEqual([
      '1Casa de mamáTomás · ~07:12SubirBajarCambiar',
      '2Rivera y SocaMateo y Lucía · ~07:20SubirBajarCambiar',
      '3CasaSofía · ~07:26SubirBajarCambiar',
      'AEscuela A~07:40',
      'BEscuela B~07:40',
    ]);
    expect(within(list).getByText('4 de 12 lugares en el tramo más cargado')).toBeInTheDocument();
    expect(within(list).queryByRole('alert')).not.toBeInTheDocument();

    // [R-03] La parada dice quiénes suben ahí.
    const map = await screen.findByRole('region', { name: 'Ida al colegio en el mapa' });
    expect(await within(map).findByTitle('Rivera y Soca: Mateo y Lucía')).toHaveTextContent('2');
    expect(within(map).getByTitle('Escuela B')).toHaveTextContent('B');
    // El camino previsto lleva su estilo: verde y cortado, no el azul de Leaflet.
    expect(map.querySelectorAll('path.map-line')).toHaveLength(1);
  });

  it('[R-05] the return starts at the destinations, and goes back to the outbound', async () => {
    open(
      routeDetail(route('2', 'Vuelta a casa', { direction: 'RETURN', pairedRouteId: '1' }), {
        stops: [stop('21', 'Casa', '13:20', ['Sofía'])],
      }),
    );
    expect(items(await section('Paradas'))).toEqual(['AColegio Sur~07:40', '1CasaSofía · ~13:20SubirBajarCambiar']);
    expect(screen.getByRole('link', { name: 'Ver la ida' })).toHaveAttribute('href', '/routes/1');
  });

  it('[R-01] moves a stop with the arrows and shows the times calculated again', async () => {
    const reordered = routeDetail(outbound, {
      stops: [
        stop('12', 'Rivera y Soca', '07:15', ['Mateo', 'Lucía']),
        { ...stops[0]!, estimatedTime: '07:21' },
        stops[2]!,
      ],
    });
    let saved = detail;
    const { api, user } = open(detail, {
      'GET /routes/1': () => ({ body: saved }),
      'PUT /routes/1/stops/order': () => {
        saved = reordered;
        return { body: reordered };
      },
    });
    const list = await section('Paradas');
    expect(within(list).getByRole('button', { name: 'Subir Casa de mamá' })).toBeDisabled();
    expect(within(list).getByRole('button', { name: 'Bajar Casa' })).toBeDisabled();
    await user.click(within(list).getByRole('button', { name: 'Subir Rivera y Soca' }));
    expect(await screen.findByText('Guardaste el orden. Las horas se calcularon de nuevo.')).toBeInTheDocument();
    expect(api.to('PUT /routes/1/stops/order')[0]!.body).toEqual({ stopIds: ['12', '11', '13'] });
    expect(items(list).slice(0, 2)).toEqual([
      '1Rivera y SocaMateo y Lucía · ~07:15SubirBajarCambiar',
      '2Casa de mamáTomás · ~07:21SubirBajarCambiar',
    ]);

    api.handlers['PUT /routes/1/stops/order'] = apiError(400, 'VALIDATION', 'Mandá las paradas en el orden nuevo.');
    await user.click(within(list).getByRole('button', { name: 'Bajar Casa de mamá' }));
    expect(await screen.findByText('Mandá las paradas en el orden nuevo.')).toBeInTheDocument();
    expect(api.to('PUT /routes/1/stops/order')[1]!.body).toEqual({ stopIds: ['12', '13', '11'] });
    expect(within(list).getByRole('button', { name: 'Bajar Casa de mamá' })).toBeEnabled();
  });

  it('[R-10] [RN-34] warns in red when more go than the seats, and who has no stop', async () => {
    open(
      routeDetail(outbound, {
        stops,
        occupancy: { peak: 14, seats: 12, overCapacity: true },
        withoutStop: [
          { id: '30', firstName: 'Ana', lastName: 'Ruiz' },
          { id: '31', firstName: 'Juan', lastName: 'Ruiz' },
        ],
      }),
    );
    const list = await section('Paradas');
    expect(within(list).getByRole('alert')).toHaveTextContent(
      'En el tramo más cargado van 14 pasajeros y la camioneta tiene 12 lugares.',
    );
    expect(
      within(list).getByText(
        'Ana y Juan: ningún día de este recorrido va a uno de sus destinos, así que no tiene parada.',
      ),
    ).toBeInTheDocument();
  });

  it('[R-10] without a vehicle, counts the passengers; a draft says it does not go out yet', async () => {
    open(
      routeDetail(route('1', 'Ida al colegio', { status: 'DRAFT', vehicle: null, driver: null }), {
        occupancy: { peak: 1, seats: null, overCapacity: false },
      }),
    );
    const list = await section('Paradas');
    expect(within(list).getByText('1 pasajero en el tramo más cargado')).toBeInTheDocument();
    expect(within(list).getByText('Todavía no tiene pasajeros.')).toBeInTheDocument();
    expect(screen.getByText('Es un borrador: todavía no sale.')).toBeInTheDocument();
    expect(screen.getByText('Sin camioneta')).toBeInTheDocument();
    expect(screen.getByText('Sin conductor')).toBeInTheDocument();
    expect(within(await section('Más')).queryByRole('button', { name: /activar/i })).not.toBeInTheDocument();
  });

  describe('a day', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 21, 9, 0));
    });
    afterEach(() => vi.useRealTimers());

    const day = (date: string, extra: Partial<RouteDay> = {}): RouteDay => ({
      date,
      operates: true,
      departureTime: '07:00',
      points: [
        {
          type: 'STOP',
          id: null,
          name: 'Casa de la abuela',
          addressLine: 'Larrañaga 3500',
          lat: -34.89,
          lng: -56.16,
          estimatedTime: '07:12',
          passengers: [
            { id: '5', firstName: 'Tomás', lastName: 'López', absent: false },
            { id: '6', firstName: 'Sofía', lastName: 'López', absent: true },
          ],
          onBoard: 1,
        },
        {
          type: 'DESTINATION',
          id: '8',
          name: 'Escuela A',
          addressLine: 'Av. Italia 3000',
          lat: -34.88,
          lng: -56.13,
          estimatedTime: '07:35',
          passengers: [],
          onBoard: 0,
        },
      ],
      occupancy: { peak: 1, seats: 12, overCapacity: false },
      ...extra,
    });

    it('[R-15] shows tomorrow, today or another day, only with who goes that day', async () => {
      const { api, user } = open(detail, {
        'GET /routes/1/day': ({ query }) => ({ body: day(query.date!) }),
      });
      await section('Paradas');
      expect(screen.getByRole('button', { name: 'Todos los días' })).toHaveAttribute('aria-pressed', 'true');
      await user.click(screen.getByRole('button', { name: 'Mañana' }));
      const tomorrow = await section('Cómo queda el 22/12/2026');
      expect(api.to('GET /routes/1/day')[0]!.query).toEqual({ date: '2026-12-22' });
      expect(items(tomorrow)).toEqual([
        '1Casa de la abuelaTomás y Sofía no viaja · ~07:12 · Sale con 1 pasajero',
        'AEscuela A~07:35',
      ]);
      expect(within(tomorrow).getByText('1 de 12 lugares en el tramo más cargado')).toBeInTheDocument();
      expect(
        await within(screen.getByRole('region', { name: 'Ida al colegio en el mapa' })).findByTitle(
          'Casa de la abuela',
        ),
      ).toHaveTextContent('1');

      await user.click(screen.getByRole('button', { name: 'Hoy' }));
      expect(await section('Cómo queda el 21/12/2026')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Otro día' }));
      expect(screen.getByLabelText('Fecha')).toHaveValue('2026-12-21');
      // Borrar la fecha no deja la pantalla sin día.
      fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '' } });
      expect(screen.getByLabelText('Fecha')).toHaveValue('2026-12-21');
      fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2027-03-05' } });
      expect(await section('Cómo queda el 5/3/2027')).toBeInTheDocument();
      expect(api.to('GET /routes/1/day').at(-1)!.query).toEqual({ date: '2027-03-05' });

      await user.click(screen.getByRole('button', { name: 'Todos los días' }));
      expect(await section('Paradas')).toBeInTheDocument();
      expect(screen.queryByLabelText('Fecha')).not.toBeInTheDocument();
    });

    it('[R-15] a day it does not go out, or nobody travels, says so', async () => {
      const { api, user } = open(routeDetail(route('1', 'Ida al colegio', { weekdays: [1, 3, 5] }), { stops }), {
        'GET /routes/1/day': { body: day('2026-12-22', { operates: false, points: [] }) },
      });
      await user.click(await screen.findByRole('button', { name: 'Mañana' }));
      expect(await screen.findByText('Ese día no sale: va lun, mié y vie.')).toBeInTheDocument();

      api.handlers['GET /routes/1/day'] = { body: day('2026-12-21', { points: [day('').points[1]!] }) };
      await user.click(screen.getByRole('button', { name: 'Hoy' }));
      expect(await screen.findByText('Ese día no viaja nadie.')).toBeInTheDocument();
    });

    it('[UX-09] a day that fails can be retried', async () => {
      const { api, user } = open(detail, {
        'GET /routes/1/day': apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.'),
      });
      await user.click(await screen.findByRole('button', { name: 'Hoy' }));
      await screen.findByText('Probá de nuevo en un rato.');
      api.handlers['GET /routes/1/day'] = { body: day('2026-12-21') };
      await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
      expect(await section('Cómo queda el 21/12/2026')).toBeInTheDocument();
    });
  });

  it('[R-17] deactivates after asking, and activates again', async () => {
    const state = { status: 'ACTIVE' as RouteDetail['status'] };
    const current = () => routeDetail({ ...outbound, status: state.status }, { stops });
    const { api, user } = open(detail, {
      'GET /routes/1': () => ({ body: current() }),
      'POST /routes/1/deactivate': () => {
        state.status = 'INACTIVE';
        return { body: current() };
      },
      'POST /routes/1/activate': () => {
        state.status = 'ACTIVE';
        return { body: current() };
      },
    });
    await user.click(within(await section('Más')).getByRole('button', { name: 'Desactivar el recorrido' }));
    const dialog = screen.getByRole('dialog', { name: '¿Desactivar Ida al colegio?' });
    expect(dialog).toHaveTextContent('Deja de aparecer en Hoy');
    expect(api.to('POST /routes/1/deactivate')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText('Desactivaste Ida al colegio')).toBeInTheDocument();
    expect(await screen.findByText('Está desactivado: no aparece en Hoy.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Activar el recorrido' }));
    expect(await screen.findByText('Activaste Ida al colegio')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Está desactivado: no aparece en Hoy.')).not.toBeInTheDocument());
    expect(api.to('POST /routes/1/activate')).toHaveLength(1);
  });

  it('[R-17] activating again can fail and be retried', async () => {
    const { user } = open(routeDetail({ ...outbound, status: 'INACTIVE' }), {
      'POST /routes/1/activate': apiError(409, 'ROUTE_DRAFT', 'Todavía es un borrador.'),
    });
    await user.click(await screen.findByRole('button', { name: 'Activar el recorrido' }));
    expect(await screen.findByText('Todavía es un borrador.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activar el recorrido' })).toBeEnabled();
  });

  it('[RN-32] a route with trips is not deleted, and one without them is', async () => {
    const { api, user } = open(detail, {
      'DELETE /routes/1': apiError(409, 'ROUTE_IN_USE', 'Ya hizo viajes: desactivalo.'),
    });
    await user.click(within(await section('Más')).getByRole('button', { name: 'Borrar el recorrido' }));
    const dialog = screen.getByRole('dialog', { name: '¿Borrar Ida al colegio?' });
    expect(dialog).toHaveTextContent('Se borra para siempre. Si ya hizo viajes, no se puede: desactivalo.');
    await user.click(within(dialog).getByRole('button', { name: 'Borrar el recorrido' }));
    expect(await within(dialog).findByText('Ya hizo viajes: desactivalo.')).toBeInTheDocument();

    api.handlers['DELETE /routes/1'] = { status: 204 };
    api.handlers['GET /routes'] = list([]);
    await user.click(within(dialog).getByRole('button', { name: 'Borrar el recorrido' }));
    expect(await screen.findByText('Borraste Ida al colegio')).toBeInTheDocument();
    expect(await screen.findByText('Todavía no hay recorridos')).toBeInTheDocument();
  });

  it('[R-04] deleting a draft deletes its return too', async () => {
    const { user } = open(routeDetail({ ...outbound, status: 'DRAFT' }));
    await user.click(within(await section('Más')).getByRole('button', { name: 'Borrar el recorrido' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Se borra para siempre, con su vuelta si la tiene.');
  });

  it('[UX-09] a route that cannot be loaded can be retried', async () => {
    const { api, user } = open(detail, { 'GET /routes/1': apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.') });
    await screen.findByText('Probá de nuevo en un rato.');
    api.handlers['GET /routes/1'] = { body: detail };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ida al colegio' })).toBeInTheDocument();
  });
});
