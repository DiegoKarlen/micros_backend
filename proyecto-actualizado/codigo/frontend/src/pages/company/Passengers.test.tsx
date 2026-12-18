import { screen, waitFor, within } from '@testing-library/react';
import {
  apiError,
  company,
  destination,
  fakeApi,
  invitation,
  invitationLink,
  list,
  me,
  openApp,
  passenger,
  passengerDetail,
  tokensFor,
} from '../../test/app';

const school = destination('8', 'Colegio Sur');
const club = destination('9', 'Club Este');
const session = {
  'GET /me': { body: me([company('1', 'Transporte Sol')]) },
  'GET /destinations': list([school, club]),
  'GET /addresses/pending-changes': list([]),
};
const open = (handlers: Parameters<typeof fakeApi>[0]) => {
  const api = fakeApi({ ...session, ...handlers });
  return { api, user: openApp('/passengers', tokensFor('1')) };
};
const cells = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
const tomas = passenger('5', 'Tomás', 'López');
const sofia = passenger('6', 'Sofía', 'Pérez', {
  status: 'READY',
  ridesReturn: false,
  destination: { id: '9', name: 'Club Este' },
});
const old = passenger('7', 'Mateo', 'Silva', { status: 'INACTIVE', ridesOutbound: false });

describe('passengers', () => {
  it('[E-14] says how many address changes wait for the company, only if there are any', async () => {
    const { api, user } = open({ 'GET /passengers': list([tomas]), 'GET /addresses/pending-changes': list([], 2) });
    expect(await screen.findByText('Hay 2 cambios de domicilio que esperan que los aceptes.')).toBeInTheDocument();
    api.handlers['GET /addresses/pending-changes'] = list([]);
    await user.click(screen.getByRole('link', { name: 'Revisar' }));
    expect(await screen.findByText('No hay cambios para revisar')).toBeInTheDocument();
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Pasajeros' }));
    expect(await screen.findByText('Tomás López')).toBeInTheDocument();
    expect(screen.queryByText(/cambios? de domicilio/)).not.toBeInTheDocument();
  });

  it('[E-12] lists each passenger with destination, status and rides, and how many there are', async () => {
    const all = [tomas, sofia, old];
    const { api } = open({
      'GET /passengers': ({ query }) => list(all.filter((one) => !query.status || one.status === query.status)),
    });
    const table = await screen.findByRole('table', { name: 'Pasajeros' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => cells(row).slice(0, 4))).toEqual([
      ['Tomás López', 'Colegio Sur', 'Esperando a la familia', 'Ida y vuelta'],
      ['Sofía Pérez', 'Club Este', 'Listo para asignar', 'Solo ida'],
      ['Mateo Silva', 'Colegio Sur', 'Dado de baja', 'Solo vuelta'],
    ]);
    expect(await screen.findByRole('button', { name: 'Todos · 3' })).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Esperando a la familia · 1', 'Listos para asignar · 1', 'Dados de baja · 1']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
    }
    // Reenviar el link, solo a quien espera a la familia.
    expect(screen.getAllByRole('button', { name: /^Reenviar el link de/ })).toHaveLength(1);
    expect(api.to('GET /passengers').map((call) => call.query)).toContainEqual({ page: '1' });
  });

  it('[E-12] filters by status and by destination', async () => {
    const all = [tomas, sofia];
    const { api, user } = open({
      'GET /passengers': ({ query }) =>
        list(
          all.filter(
            (one) =>
              (!query.status || one.status === query.status) &&
              (!query.destinationId || one.destination.id === query.destinationId),
          ),
        ),
    });
    await user.click(await screen.findByRole('button', { name: 'Listos para asignar · 1' }));
    expect(await screen.findByText('Sofía Pérez')).toBeInTheDocument();
    expect(screen.queryByText('Tomás López')).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Destino'), 'Colegio Sur');
    expect(await screen.findByText('No hay pasajeros con ese filtro')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Listos para asignar · 0' })).toBeInTheDocument();
    expect(api.to('GET /passengers').map((call) => call.query)).toContainEqual({
      status: 'READY',
      destinationId: '8',
      page: '1',
    });
  });

  it('[E-04] [E-06] adds a passenger and offers to send the link to the guardian by WhatsApp', async () => {
    const { api, user } = open({
      'GET /passengers': () => list(api.to('POST /passengers').length ? [tomas] : []),
      'POST /passengers': { status: 201, body: { passenger: tomas, invitation: invitationLink(invitation('30')) } },
    });
    expect(await screen.findByText('Todavía no sumaste ningún pasajero')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sumar un pasajero' }));
    const dialog = screen.getByRole('dialog', { name: 'Sumar un pasajero' });
    // Por defecto viaja a la ida y a la vuelta, y no pide documento ni domicilio.
    expect(within(dialog).getByLabelText('A la ida')).toBeChecked();
    expect(within(dialog).getByLabelText('A la vuelta')).toBeChecked();
    expect(within(dialog).queryByLabelText(/Documento|Domicilio/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('El documento y los domicilios los carga la familia con el link.')).toBeVisible();

    await user.type(within(dialog).getByLabelText('Nombre'), 'Tomás');
    await user.type(within(dialog).getByLabelText('Apellido'), 'López');
    await user.selectOptions(within(dialog).getByLabelText('¿A qué destino va?'), 'Colegio Sur');
    await user.type(within(dialog).getByLabelText('Nombre del responsable'), 'Laura Gómez');
    await user.type(within(dialog).getByLabelText('Celular del responsable'), '+598 99 123 456');
    await user.click(within(dialog).getByRole('button', { name: 'Sumar pasajero' }));

    const done = await screen.findByRole('dialog', { name: 'Sumaste a Tomás' });
    expect(api.to('POST /passengers')[0]!.body).toEqual({
      firstName: 'Tomás',
      lastName: 'López',
      destinationId: '8',
      ridesOutbound: true,
      ridesReturn: true,
      guardian: { name: 'Laura Gómez', mobilePhone: '+598 99 123 456' },
    });
    expect(within(done).getByRole('link', { name: 'Mandar por WhatsApp a Laura Gómez' })).toHaveAttribute(
      'href',
      'https://wa.me/59899123456?text=Hola%2C%20Laura%20G%C3%B3mez.%0Ahttps%3A%2F%2Fmicros.test%2Finvitation%3Ftoken%3Dabc',
    );
    expect(await screen.findByRole('cell', { name: 'Tomás López' })).toBeInTheDocument();
    await user.click(within(done).getByRole('button', { name: 'Copiar el link' }));
    expect(await screen.findByText('Copiaste el link')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe('https://micros.test/invitation?token=abc');
  });

  it('[E-06] [UX-09] the link can be sent without the country code and copied by hand', async () => {
    const { user } = open({
      'GET /passengers': list([tomas]),
      'GET /passengers/5': { body: passengerDetail(tomas, { invitations: [invitation('30')] }) },
      'POST /invitations/30/resend': { body: invitationLink(invitation('30', { mobilePhone: '099 123 456' })) },
    });
    await user.click(await screen.findByRole('button', { name: 'Reenviar el link de Tomás López' }));
    await user.click(await screen.findByRole('button', { name: 'Crear el link' }));
    // WhatsApp pregunta a quién mandarlo.
    expect(await screen.findByRole('link', { name: /Mandar por WhatsApp/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/wa\.me\/\?text=Hola/),
    );
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Copiar el link' }));
    expect(await screen.findByText('No pudimos copiarlo. Seleccionalo y copialo a mano.')).toBeInTheDocument();
    expect(screen.getByLabelText('Link de la invitación')).toHaveValue('https://micros.test/invitation?token=abc');
  });

  it('[E-04] [UX-09] says what is missing, and keeps what was typed when the API rejects it', async () => {
    const { api, user } = open({
      'GET /passengers': list([tomas]),
      'POST /passengers': apiError(400, 'VALIDATION_ERROR', 'Revisá los datos.', {
        destinationId: 'Elegí un destino activo de la empresa.',
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Sumar un pasajero' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sumar pasajero' }));
    expect(within(dialog).getByText('Escribí el nombre del pasajero.')).toBeInTheDocument();
    expect(within(dialog).getByText('Escribí el apellido del pasajero.')).toBeInTheDocument();
    expect(within(dialog).getByText('Escribí el nombre del responsable.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Revisá el celular/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('¿A qué destino va?')).toBeInvalid();
    expect(api.to('POST /passengers')).toEqual([]);

    await user.type(within(dialog).getByLabelText('Nombre'), 'Tomás');
    await user.type(within(dialog).getByLabelText('Apellido'), 'López');
    await user.selectOptions(within(dialog).getByLabelText('¿A qué destino va?'), 'Club Este');
    await user.type(within(dialog).getByLabelText('Nombre del responsable'), 'Laura');
    await user.type(within(dialog).getByLabelText('Celular del responsable'), '099123456');
    await user.click(within(dialog).getByLabelText('A la ida'));
    await user.click(within(dialog).getByLabelText('A la vuelta'));
    await user.click(within(dialog).getByRole('button', { name: 'Sumar pasajero' }));
    expect(within(dialog).getByText('Elegí si viaja a la ida, a la vuelta o las dos.')).toBeInTheDocument();
    expect(api.to('POST /passengers')).toEqual([]);

    await user.click(within(dialog).getByLabelText('A la vuelta'));
    await user.click(within(dialog).getByRole('button', { name: 'Sumar pasajero' }));
    expect(await within(dialog).findByText('Elegí un destino activo de la empresa.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Tomás');
    expect(api.to('POST /passengers')[0]!.body).toMatchObject({ ridesOutbound: false, ridesReturn: true });
  });

  it('[E-04] [UX-11] a new destination can be added without losing what was typed, and the only one comes chosen', async () => {
    const { api, user } = open({
      'GET /destinations': list([school]),
      'GET /passengers': list([tomas]),
      'GET /places': { body: { data: [{ name: 'Club Este', addressLine: 'Rambla 200', lat: -34.9, lng: -56.1 }] } },
      'POST /destinations': { status: 201, body: club },
    });
    await user.click(await screen.findByRole('button', { name: 'Sumar un pasajero' }));
    const dialog = screen.getByRole('dialog', { name: 'Sumar un pasajero' });
    const chosen = within(dialog).getByLabelText('¿A qué destino va?');
    await waitFor(() => expect(chosen).toHaveDisplayValue('Colegio Sur'));
    await user.type(within(dialog).getByLabelText('Nombre'), 'Tomás');
    await user.click(within(dialog).getByRole('button', { name: 'Agregar otro destino' }));
    const other = screen.getByRole('dialog', { name: 'Agregar destino' });
    await user.type(within(other).getByRole('combobox'), 'club');
    await user.click(await within(other).findByRole('option', { name: /Club Este/ }));
    await user.click(within(other).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(chosen).toHaveDisplayValue('Club Este'));
    expect(screen.queryByRole('dialog', { name: 'Agregar destino' })).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nombre')).toHaveValue('Tomás');
    expect(api.to('POST /passengers')).toEqual([]);
  });

  it('[E-12] [RN-02] resends the link to the family, warning that the old one stops working', async () => {
    const { api, user } = open({
      'GET /passengers': list([tomas]),
      'GET /passengers/5': {
        body: passengerDetail(tomas, {
          invitations: [
            invitation('31', { role: 'AUTHORIZED', name: 'Marta' }),
            invitation('32', { status: 'CANCELED', name: 'Pedro' }),
            invitation('30', { status: 'EXPIRED' }),
          ],
        }),
      },
      'POST /invitations/30/resend': { body: invitationLink(invitation('30')) },
    });
    await user.click(await screen.findByRole('button', { name: 'Reenviar el link de Tomás López' }));
    expect(
      await screen.findByText(
        'Vamos a crear un link nuevo para Laura Gómez (+598 99 123 456). El anterior deja de servir.',
      ),
    ).toBeInTheDocument();
    expect(api.to('POST /invitations/30/resend')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Crear el link' }));
    expect(await screen.findByRole('link', { name: 'Mandar por WhatsApp a Laura Gómez' })).toBeInTheDocument();
    expect(api.to('POST /invitations/30/resend')).toHaveLength(1);
  });

  it('[E-12] [UX-09] explains why there is no link to resend, or why it failed', async () => {
    let detail = passengerDetail(tomas, {
      familyMembers: [{ userId: '40', type: 'GUARDIAN', firstName: 'Laura', lastName: 'Gómez', phone: '099' }],
      invitations: [invitation('30', { status: 'ACCEPTED' })],
    });
    const { api, user } = open({
      'GET /passengers': list([tomas]),
      'GET /passengers/5': () => ({ body: detail }),
      'GET /passengers/5/weekly-plan': { body: { entries: [] } },
      'POST /invitations/30/resend': apiError(409, 'INVITATION_NOT_RENEWABLE', 'Esa invitación ya no se puede usar.'),
    });
    const resend = () => user.click(screen.getByRole('button', { name: 'Reenviar el link de Tomás López' }));
    const close = () => user.click(screen.getByRole('button', { name: 'Cerrar' }));
    await screen.findByText('Tomás López');
    await resend();
    expect(await screen.findByText(/La familia ya aceptó la invitación/)).toBeInTheDocument();
    await close();

    detail = passengerDetail(tomas, { invitations: [invitation('30')] });
    await resend();
    await user.click(await screen.findByRole('button', { name: 'Crear el link' }));
    expect(await screen.findByText('Esa invitación ya no se puede usar.')).toBeInTheDocument();
    await close();

    detail = passengerDetail(tomas);
    await resend();
    expect(await screen.findByText(/No hay una invitación para reenviar/)).toBeInTheDocument();
    await close();

    api.handlers['GET /passengers/5'] = apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.');
    await resend();
    expect(await screen.findByText('Probá de nuevo en un rato.')).toBeInTheDocument();
  });
});
