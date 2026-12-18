import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { apiError, company, destination, fakeApi, list, me, openApp, tokensFor } from '../../test/app';

const session = { 'GET /me': { body: me([company('1', 'Transporte Sol')]) } };
const open = (handlers: Parameters<typeof fakeApi>[0]) => {
  const api = fakeApi({ ...session, ...handlers });
  return { api, user: openApp('/destinations', tokensFor('1')) };
};
const school = { name: 'Colegio Sur', addressLine: 'Rambla 100, Montevideo', lat: -34.91, lng: -56.15 };
const club = { name: 'Club Sur', addressLine: 'Rambla 200, Montevideo', lat: -34.92, lng: -56.16 };

describe('destinations', () => {
  it('[R-14] finds a place by name, shows it on the map and saves it', async () => {
    const saved = destination('9', 'Colegio Sur', school);
    const { api, user } = open({
      'GET /destinations': () => list(api.to('POST /destinations').length ? [saved] : []),
      'GET /places': { body: { data: [school, club] } },
      'POST /destinations': { status: 201, body: saved },
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar destino' }));
    const search = screen.getByRole('combobox', { name: 'Buscá la escuela o el club' });
    expect(search).toHaveFocus();
    await user.type(search, 'sur');
    await user.click(await screen.findByRole('option', { name: /Colegio Sur/ }));

    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Colegio Sur');
    expect(screen.getByLabelText('Dirección')).toHaveValue('Rambla 100, Montevideo');
    expect(await screen.findByTitle('Lugar en el mapa')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Agregaste Colegio Sur')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'Rambla 100, Montevideo' })).toBeInTheDocument();
    expect(api.to('POST /destinations')[0]!.body).toEqual(school);
    // Espera a que termine de escribir: una sola búsqueda.
    expect(api.to('GET /places').map((call) => call.query)).toEqual([{ search: 'sur' }]);
  });

  it('[R-14] the place can be chosen with the keyboard, searching first near the other destinations', async () => {
    const { api, user } = open({
      'GET /destinations': list([destination('8', 'Club Este')]),
      'GET /places': { body: { data: [school, club] } },
    });
    await screen.findByText('Club Este');
    await user.click(screen.getByRole('button', { name: 'Agregar destino' }));
    await user.keyboard('sur');
    await screen.findByRole('option', { name: /Colegio Sur/ });
    const selected = () => screen.getByRole('option', { selected: true });
    await user.keyboard('{ArrowUp}');
    expect(selected()).toHaveTextContent('Club Sur');
    await user.keyboard('{ArrowDown}');
    expect(selected()).toHaveTextContent('Colegio Sur');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByLabelText('Nombre')).toHaveValue('Club Sur');
    expect(api.to('GET /places')[0]!.query).toEqual({ search: 'sur', lat: '-34.88', lng: '-56.13' });
    expect(api.to('POST /destinations')).toEqual([]);

    // Escape cierra la lista y no el diálogo.
    await user.type(screen.getByRole('combobox'), 'a');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('[R-14] [UX-09] a place that is not found can be marked on the map', async () => {
    const { api, user } = open({
      'GET /destinations': list([]),
      'GET /places': { body: { data: [] } },
      'POST /destinations': { status: 201, body: destination('9', 'Escuela Rural') },
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar destino' }));
    await user.keyboard('escuela rural');
    expect(
      await screen.findByText('No encontramos ese lugar. Probá con la dirección, o marcalo en el mapa.'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nombre'), 'Escuela Rural');
    await user.type(screen.getByLabelText('Dirección'), 'Ruta 5 km 60');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Elegí el lugar en el mapa.')).toBeInTheDocument();

    const map = await screen.findByRole('region', { name: 'Lugar en el mapa' });
    fireEvent.click(map.querySelector('.leaflet-container')!, { clientX: 0, clientY: 0 });
    expect(await within(map).findByTitle('Lugar en el mapa')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Agregaste Escuela Rural')).toBeInTheDocument();
    const body = api.to('POST /destinations')[0]!.body as { lat: number; lng: number };
    expect(body).toMatchObject({ name: 'Escuela Rural', addressLine: 'Ruta 5 km 60' });
    // El mapa de prueba no tiene tamaño: el clic cae en su centro.
    expect(body.lat).toBeCloseTo(-25, 0);
    expect(body.lng).toBeCloseTo(-60, 0);
  });

  it('[R-14] [UX-09] explains a search that fails', async () => {
    const { user } = open({
      'GET /destinations': list([]),
      'GET /places': apiError(500, 'INTERNAL', 'No pudimos buscar. Probá de nuevo.'),
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar destino' }));
    await user.keyboard('sur');
    expect(await screen.findByText('No pudimos buscar. Probá de nuevo.')).toBeInTheDocument();
  });

  it('[R-14] moving a destination to another place keeps its name', async () => {
    const { api, user } = open({
      'GET /destinations': list([destination('8', 'Club Este')]),
      'GET /places': { body: { data: [school] } },
      'PATCH /destinations/8': { body: destination('8', 'Club Este', { ...school, name: 'Club Este' }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Editar Club Este' }));
    expect(screen.getByLabelText('Dirección')).toHaveValue('Av. Italia 3000, Montevideo');
    await user.type(screen.getByRole('combobox'), 'sur');
    await user.click(await screen.findByRole('option', { name: /Colegio Sur/ }));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los cambios de Club Este')).toBeInTheDocument();
    expect(api.to('PATCH /destinations/8')[0]!.body).toEqual({ ...school, name: 'Club Este' });
  });

  it('[R-14] filters by name', async () => {
    const all = [destination('8', 'Club Este'), destination('9', 'Colegio Sur')];
    const { api, user } = open({
      'GET /destinations': ({ query }) =>
        list(all.filter(({ name }) => name.toLowerCase().includes(query.search ?? ''))),
    });
    await screen.findByText('Club Este');
    const search = screen.getByRole('searchbox', { name: 'Buscar un destino por nombre' });
    await user.type(search, 'sur');
    await waitFor(() => expect(screen.queryByText('Club Este')).not.toBeInTheDocument());
    expect(await screen.findByText('Colegio Sur')).toBeInTheDocument();
    expect(api.to('GET /destinations').at(-1)!.query).toEqual({ search: 'sur', active: 'true', page: '1' });

    await user.type(search, 'xx');
    expect(await screen.findByText('Ningún destino se llama así')).toBeInTheDocument();
  });

  it('[RN-33] deactivates and activates, never deletes', async () => {
    let active = true;
    const set = (next: boolean) => () => {
      active = next;
      return { status: 204 };
    };
    const { user } = open({
      'GET /destinations': ({ query }) =>
        list(query.active === String(active) ? [destination('8', 'Club Este', { active })] : []),
      'POST /destinations/8/deactivate': set(false),
      'POST /destinations/8/activate': set(true),
    });
    await user.click(await screen.findByRole('button', { name: 'Desactivar Club Este' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText('Desactivaste Club Este')).toBeInTheDocument();
    expect(await screen.findByText('Todavía no cargaste ningún destino')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Desactivados' }));
    await user.click(await screen.findByRole('button', { name: 'Activar Club Este' }));
    expect(await screen.findByText('Activaste Club Este')).toBeInTheDocument();
    expect(await screen.findByText('No hay destinos desactivados')).toBeInTheDocument();
  });
});
