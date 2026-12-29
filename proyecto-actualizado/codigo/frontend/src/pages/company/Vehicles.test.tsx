import { screen, waitFor, within } from '@testing-library/react';
import { apiError, company, driver, fakeApi, list, me, openApp, tokensFor, vehicle } from '../../test/app';

const juan = { id: '20', firstName: 'Juan', lastName: 'Pérez' };
const session = { 'GET /me': { body: me([company('1', 'Transporte Sol')]) } };
const open = (handlers: Parameters<typeof fakeApi>[0]) => {
  const api = fakeApi({ ...session, ...handlers });
  return { api, user: openApp('/vehicles', tokensFor('1')) };
};
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('vehicles', () => {
  it('[E-03] lists plate, seats and usual driver of the ones in use', async () => {
    const { api } = open({
      'GET /vehicles': list([
        vehicle('5', 'SBA 1234', { regularDriver: juan }),
        vehicle('6', 'SBB 5678', { seats: 9 }),
      ]),
    });
    const table = await screen.findByRole('table', { name: 'Camionetas' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(cells(rows[0]!).slice(0, 3)).toEqual(['SBA 1234', '12', 'Juan Pérez']);
    expect(cells(rows[1]!).slice(0, 3)).toEqual(['SBB 5678', '9', 'Sin conductor habitual']);
    expect(api.to('GET /vehicles')[0]!.query).toEqual({ active: 'true', page: '1' });
    expect(screen.getByRole('link', { name: 'Camionetas' })).toHaveAttribute('aria-current', 'page');
  });

  it('[E-03] adds one with a driver of the company and refreshes the list', async () => {
    const saved = vehicle('7', 'SBC 9012', { regularDriver: juan });
    const { api, user } = open({
      'GET /vehicles': () => list(api.to('POST /vehicles').length ? [saved] : []),
      'GET /members': list([driver('20', 'Juan', 'Pérez'), driver('21', 'Marta', 'Silva')]),
      'POST /vehicles': { status: 201, body: saved },
    });
    expect(await screen.findByText('Todavía no cargaste ninguna camioneta')).toBeInTheDocument();
    // [UX-16] El vacío ofrece el paso siguiente, y es el único botón para agregar.
    await user.click(screen.getByRole('button', { name: 'Agregar camioneta' }));

    const dialog = screen.getByRole('dialog', { name: 'Agregar camioneta' });
    expect(within(dialog).getByLabelText('Matrícula')).toHaveFocus();
    await user.keyboard(' sbc  9012 ');
    await user.type(within(dialog).getByLabelText('Lugares para pasajeros'), '12');
    await within(dialog).findByRole('option', { name: 'Marta Silva' });
    await user.selectOptions(within(dialog).getByLabelText('Conductor habitual'), 'Juan Pérez');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Agregaste la camioneta SBC 9012')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'SBC 9012' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to('POST /vehicles')[0]!.body).toEqual({ licensePlate: 'SBC 9012', seats: 12, regularDriverId: '20' });
    expect(api.to('GET /members')[0]!.query).toEqual({ role: 'DRIVER', status: 'ACTIVE', pageSize: '100' });
  });

  it('[E-03] [UX-09] says what to fix in each field, and a repeated plate next to the plate', async () => {
    const { api, user } = open({
      'GET /vehicles': list([]),
      'GET /members': list([]),
      'POST /vehicles': apiError(409, 'LICENSE_PLATE_TAKEN', 'Ya tenés una con esa matrícula.', {
        licensePlate: 'Esta matrícula ya está cargada.',
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Agregar camioneta' }));
    await user.type(screen.getByLabelText('Matrícula'), 'SBA 1234');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    const seats = screen.getByLabelText('Lugares para pasajeros');
    expect(seats).toHaveAccessibleDescription('Escribí la cantidad de lugares.');
    await waitFor(() => expect(seats).toHaveFocus());

    await user.type(seats, '100');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(seats).toHaveAccessibleDescription('Revisá la cantidad de lugares: de 1 a 99.');
    expect(api.to('POST /vehicles')).toEqual([]);

    await user.clear(seats);
    await user.type(seats, '12');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tenés una con esa matrícula.');
    expect(screen.getByLabelText('Matrícula')).toHaveAccessibleDescription('Esta matrícula ya está cargada.');
    expect(screen.getByLabelText('Matrícula')).toHaveValue('SBA 1234');
  });

  it('[E-03] edits one, and can leave it without its usual driver', async () => {
    const { api, user } = open({
      'GET /vehicles': list([vehicle('5', 'SBA 1234', { regularDriver: juan })]),
      // Aunque no lleguen los conductores, se ve el que tiene.
      'GET /members': apiError(500, 'INTERNAL', 'Falló'),
      'PATCH /vehicles/5': { body: vehicle('5', 'SBA 1234', { seats: 15 }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Editar SBA 1234' }));
    const select = screen.getByLabelText('Conductor habitual');
    expect(select).toHaveDisplayValue('Juan Pérez');
    expect(await screen.findByText('No pudimos traer los conductores. Cerrá y probá de nuevo.')).toBeInTheDocument();
    await user.selectOptions(select, 'Sin conductor habitual');
    await user.clear(screen.getByLabelText('Lugares para pasajeros'));
    await user.type(screen.getByLabelText('Lugares para pasajeros'), '15');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los cambios de SBA 1234')).toBeInTheDocument();
    expect(api.to('PATCH /vehicles/5')[0]!.body).toEqual({
      licensePlate: 'SBA 1234',
      seats: 15,
      regularDriverId: null,
    });
  });

  it('[RN-33] deactivates after confirming, and activates again from the other list', async () => {
    let active = true;
    const set = (next: boolean) => () => {
      active = next;
      return { status: 204 };
    };
    const { api, user } = open({
      'GET /vehicles': ({ query }) =>
        list(query.active === String(active) ? [vehicle('5', 'SBA 1234', { active })] : []),
      'POST /vehicles/5/deactivate': set(false),
      'POST /vehicles/5/activate': set(true),
    });
    await user.click(await screen.findByRole('button', { name: 'Desactivar SBA 1234' }));
    const dialog = screen.getByRole('dialog', { name: '¿Desactivar SBA 1234?' });
    await user.keyboard('{Escape}');
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desactivar SBA 1234' })).toHaveFocus();
    expect(api.to('POST /vehicles/5/deactivate')).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Desactivar SBA 1234' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText('Desactivaste SBA 1234')).toBeInTheDocument();
    expect(await screen.findByText('Todavía no cargaste ninguna camioneta')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Desactivadas' }));
    await user.click(await screen.findByRole('button', { name: 'Activar SBA 1234' }));
    expect(await screen.findByText('Activaste SBA 1234')).toBeInTheDocument();
    expect(await screen.findByText('No hay camionetas desactivadas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Borrar|Eliminar/ })).not.toBeInTheDocument();
  });

  it('[UX-09] a change that fails is explained where the person is', async () => {
    const failed = apiError(404, 'NOT_FOUND', 'No encontramos esa camioneta.');
    const { user } = open({
      'GET /vehicles': ({ query }) => list([vehicle('5', 'SBA 1234', { active: query.active === 'true' })]),
      'POST /vehicles/5/deactivate': failed,
      'POST /vehicles/5/activate': failed,
    });
    await user.click(await screen.findByRole('button', { name: 'Desactivar SBA 1234' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Desactivar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No encontramos esa camioneta.');
    await user.click(within(dialog).getByRole('button', { name: 'Volver' }));

    await user.click(screen.getByRole('button', { name: 'Desactivadas' }));
    await user.click(await screen.findByRole('button', { name: 'Activar SBA 1234' }));
    expect(await screen.findByText('No encontramos esa camioneta.')).toBeInTheDocument();
  });

  it('[UX-09] a list that does not load can be asked again', async () => {
    const { api, user } = open({ 'GET /vehicles': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.') });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    api.handlers['GET /vehicles'] = list([vehicle('5', 'SBA 1234')]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('SBA 1234')).toBeInTheDocument();
  });

  it('[E-03] pages a long list, and goes back when the last page is left empty', async () => {
    let total = 51;
    const { user } = open({
      'GET /vehicles': ({ query }) =>
        list(query.page === '1' ? [vehicle('1', 'AAA 1')] : total === 51 ? [vehicle('51', 'ZZZ 51')] : [], total),
      'POST /vehicles/51/deactivate': () => {
        total = 50;
        return { status: 204 };
      },
    });
    const pages = await screen.findByRole('navigation', { name: 'Páginas' });
    expect(pages).toHaveTextContent('Página 1 de 2');
    expect(within(pages).getByRole('button', { name: 'Anteriores' })).toBeDisabled();
    await user.click(within(pages).getByRole('button', { name: 'Siguientes' }));
    expect(await screen.findByText('ZZZ 51')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguientes' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Anteriores' }));
    expect(await screen.findByText('AAA 1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Siguientes' }));
    await user.click(await screen.findByRole('button', { name: 'Desactivar ZZZ 51' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desactivar' }));
    expect(await screen.findByText('AAA 1')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Páginas' })).not.toBeInTheDocument();
  });

  it('[UX-02] a dialog is left with «Volver», never with an ambiguous «Cancelar»', async () => {
    const { user } = open({
      'GET /vehicles': list([vehicle('5', 'SBA 1234')]),
      'GET /members': list([driver('20', 'Juan', 'Pérez')]),
    });
    const footer = (dialog: HTMLElement) =>
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent)
        .slice(1);

    await user.click(await screen.findByRole('button', { name: 'Desactivar SBA 1234' }));
    expect(footer(screen.getByRole('dialog'))).toEqual(['Volver', 'Desactivar']);
    await user.click(screen.getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Agregar camioneta' }));
    expect(footer(screen.getByRole('dialog')).slice(-2)).toEqual(['Volver', 'Guardar']);
  });

  it('[UX-04] keeps the keyboard inside an open dialog', async () => {
    const { user } = open({ 'GET /vehicles': list([vehicle('5', 'SBA 1234')]) });
    await user.click(await screen.findByRole('button', { name: 'Desactivar SBA 1234' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: 'Desactivar' })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole('button', { name: 'Cerrar' })).toHaveFocus();
  });

  it('[RNF-01] the menu opens and closes on a phone, and shrinks on a computer', async () => {
    const { user } = open({ 'GET /vehicles': list([]) });
    const opener = await screen.findByRole('button', { name: 'Abrir el menú' });
    await user.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: 'Cerrar el menú' }));
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Achicar el menú' }));
    await user.click(screen.getByRole('button', { name: 'Agrandar el menú' }));
    expect(screen.getByRole('button', { name: 'Achicar el menú' })).toBeInTheDocument();
  });
});
