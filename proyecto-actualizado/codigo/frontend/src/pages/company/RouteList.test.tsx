import { screen, within } from '@testing-library/react';
import { apiError, company, fakeApi, list, me, openApp, route, tokensFor } from '../../test/app';

const open = (handlers: Parameters<typeof fakeApi>[0]) => {
  const api = fakeApi({ 'GET /me': { body: me([company('1', 'Transporte Sol')]) }, ...handlers });
  return { api, user: openApp('/routes', tokensFor('1')) };
};
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const rows = async () =>
  within(await screen.findByRole('table', { name: 'Recorridos' }))
    .getAllByRole('row')
    .slice(1);

describe('routes', () => {
  it('[R-17] lists each route with its destinations, days, vehicle, driver, passengers and status', async () => {
    const { api } = open({
      'GET /routes': list([
        route('1', 'Ida al colegio', {
          destinations: [
            { id: '8', name: 'Escuela A' },
            { id: '9', name: 'Escuela B' },
          ],
          passengerCount: 8,
        }),
        route('2', 'Vuelta del club', {
          direction: 'RETURN',
          weekdays: [1, 3, 5],
          departureTime: '18:30',
          status: 'DRAFT',
          vehicle: null,
          driver: null,
          destinations: [],
          passengerCount: 3,
        }),
        route('3', 'Sábados', { weekdays: [1, 2, 3, 4, 5, 6, 7], status: 'INACTIVE' }),
      ]),
    });
    const [first, second, third] = await rows();
    expect(cells(first!).slice(0, 6)).toEqual([
      'Ida al colegioIda',
      'Escuela A y Escuela B',
      'Lun a vie · 07:00',
      'SBA 1234 · Juan',
      '8 de 12',
      'Activo',
    ]);
    expect(cells(second!).slice(0, 6)).toEqual([
      'Vuelta del clubVuelta',
      '—',
      'lun, mié y vie · 18:30',
      'Sin camioneta · Sin conductor',
      '3',
      'Borrador',
    ]);
    expect(cells(third!).slice(2, 6)).toEqual(['Todos los días · 07:00', 'SBA 1234 · Juan', '0 de 12', 'Desactivado']);
    expect(within(first!).getByRole('link', { name: 'Ver Ida al colegio' })).toHaveAttribute('href', '/routes/1');
    expect(api.to('GET /routes')[0]!.query).toEqual({ page: '1' });
    expect(screen.getByRole('link', { name: 'Recorridos' })).toHaveAttribute('aria-current', 'page');
  });

  it('[R-17] filters by status, and says when there are none', async () => {
    const { api, user } = open({
      'GET /routes': ({ query }) => list(query.status === 'INACTIVE' ? [] : [route('1', 'Ida al colegio')]),
    });
    await rows();
    await user.click(screen.getByRole('button', { name: 'Desactivados' }));
    expect(await screen.findByText('No hay recorridos con ese estado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desactivados' })).toHaveAttribute('aria-pressed', 'true');
    expect(api.to('GET /routes').at(-1)!.query).toEqual({ status: 'INACTIVE', page: '1' });
    await user.click(screen.getByRole('button', { name: 'Borradores' }));
    expect(api.to('GET /routes').at(-1)!.query).toEqual({ status: 'DRAFT', page: '1' });
  });

  it('[UX-01] without routes, explains what will be there', async () => {
    open({ 'GET /routes': list([]) });
    expect(await screen.findByText('Todavía no hay recorridos')).toBeInTheDocument();
    expect(screen.getByText(/^Cuando armes uno/)).toBeInTheDocument();
  });

  it('[UX-09] a list that fails can be retried', async () => {
    const { api, user } = open({ 'GET /routes': apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.') });
    await screen.findByText('Probá de nuevo en un rato.');
    api.handlers['GET /routes'] = list([route('1', 'Ida al colegio')]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await rows()).toHaveLength(1);
  });
});
