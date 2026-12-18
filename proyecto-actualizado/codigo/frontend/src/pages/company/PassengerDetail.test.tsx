import type { PassengerDetail } from '@micros/shared';
import { screen, waitFor, within } from '@testing-library/react';
import {
  address,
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

const tomas = passenger('5', 'Tomás', 'López', { status: 'READY', documentNumber: '51234567' });
const laura = { userId: '40', type: 'GUARDIAN' as const, firstName: 'Laura', lastName: 'Gómez', phone: '099 123 456' };
const marta = { userId: '41', type: 'AUTHORIZED' as const, firstName: 'Marta', lastName: 'Ruiz', phone: '099 654 321' };
const mum = address('50', 'Casa de mamá');
const dad = address('51', 'Casa de papá', { addressLine: 'Rivera 2200', lat: -34.91 });
const full = passengerDetail(tomas, {
  addresses: [mum, dad],
  familyMembers: [laura, marta],
  invitations: [
    invitation('30', { status: 'ACCEPTED' }),
    invitation('31', { role: 'AUTHORIZED', name: 'Pedro', status: 'PENDING' }),
    invitation('32', { name: 'Ana', status: 'EXPIRED' }),
    invitation('33', { name: 'Luis', status: 'CANCELED' }),
  ],
});
const entry = (
  weekday: number,
  direction: 'OUTBOUND' | 'RETURN',
  home: { id: string; shortName: string },
  to = tomas.destination,
) => ({
  weekday,
  direction,
  address: { id: home.id, shortName: home.shortName },
  destination: to,
});

const open = (detail: PassengerDetail, handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /destinations': list([destination('8', 'Colegio Sur'), destination('9', 'Club Este')]),
    'GET /passengers/5': { body: detail },
    'GET /passengers/5/weekly-plan': { body: { entries: [] } },
    ...handlers,
  });
  return { api, user: openApp('/passengers/5', tokensFor('1')) };
};
const section = (name: string) => screen.findByRole('region', { name });
const items = (region: HTMLElement) =>
  within(region)
    .getAllByRole('listitem')
    .map((item) => item.firstElementChild!.textContent);

describe('passenger record', () => {
  it('[E-15] [E-05] shows document, addresses on the map, family and invitations', async () => {
    open(full);
    expect(await screen.findByRole('heading', { name: 'Tomás López' })).toBeInTheDocument();
    expect(screen.getByText('Listo para asignar')).toBeInTheDocument();
    expect(await section('Documento')).toHaveTextContent('51234567');

    const addresses = await section('Domicilios');
    expect(items(addresses)).toEqual(['Casa de mamáAv. Brasil 3000', 'Casa de papáRivera 2200']);
    const map = await within(addresses).findByRole('region', { name: 'Domicilios en el mapa' });
    expect(await within(map).findByTitle('Casa de mamá')).toBeInTheDocument();
    expect(within(map).getByTitle('Casa de papá')).toBeInTheDocument();

    const family = await section('Familia');
    expect(items(family)).toEqual(['Laura GómezResponsable · 099 123 456', 'Marta RuizAutorizado · 099 654 321']);
    expect(within(family).getByRole('link', { name: '099 123 456' })).toHaveAttribute('href', 'tel:099 123 456');

    expect(screen.getByRole('link', { name: 'Cambiar documento, domicilios o plan' })).toHaveAttribute(
      'href',
      '/passengers/5/details',
    );
    expect(within(addresses).queryByRole('link', { name: /^Revisar/ })).not.toBeInTheDocument();

    const invitations = await section('Invitaciones');
    expect(items(invitations)).toEqual([
      'Laura GómezResponsable · +598 99 123 456Aceptada',
      'PedroAutorizado · +598 99 123 456Pendiente: vence el 25/12/2026',
      'AnaResponsable · +598 99 123 456Venció el 25/12/2026',
      'LuisResponsable · +598 99 123 456Cancelada',
    ]);
    // Se reenvían las pendientes y las vencidas; se cancelan solo las pendientes.
    expect(within(invitations).getAllByRole('button', { name: /^Reenviar/ })).toHaveLength(2);
    expect(within(invitations).getAllByRole('button', { name: /^Cancelar/ })).toHaveLength(1);
  });

  it('[R-09] [RN-24] says the weekly plan in words', async () => {
    const week = [1, 2, 3, 4, 5];
    open(full, {
      'GET /passengers/5/weekly-plan': {
        body: {
          entries: [
            ...week.map((day) => entry(day, 'OUTBOUND', mum)),
            entry(1, 'RETURN', mum),
            entry(2, 'RETURN', dad),
            entry(3, 'RETURN', mum),
            entry(4, 'RETURN', dad, { id: '9', name: 'Club Este' }),
          ],
        },
      },
    });
    const plan = await section('Plan semanal');
    await within(plan).findByText('Casa de mamá: de lunes a viernes');
    expect(
      within(plan)
        .getAllByRole('definition')
        .map((line) => line.textContent),
    ).toEqual([
      'Casa de mamá: de lunes a viernes',
      'Casa de mamá: lunes y miércoles',
      'Casa de papá: martes',
      'Casa de papá (va a Club Este): jueves',
    ]);
  });

  it('[R-09] a direction without days is not travelled', async () => {
    open(full, { 'GET /passengers/5/weekly-plan': { body: { entries: [entry(1, 'OUTBOUND', mum)] } } });
    const plan = await section('Plan semanal');
    await within(plan).findByText('Casa de mamá: lunes');
    expect(within(plan).getByText('No viaja')).toBeInTheDocument();
  });

  it('[E-12] [E-15] while waiting for the family says what is missing and resends the link', async () => {
    const waiting = passenger('5', 'Tomás', 'López');
    const { api, user } = open(passengerDetail(waiting, { invitations: [invitation('30')] }), {
      'POST /invitations/30/resend': { body: invitationLink(invitation('30')) },
    });
    expect(await screen.findByText(/Falta que la familia cargue el documento y el domicilio/)).toBeInTheDocument();
    expect(await section('Documento')).toHaveTextContent('Todavía no está cargado.');
    expect(await section('Domicilios')).toHaveTextContent('Todavía no hay ninguno cargado.');
    expect(await section('Familia')).toHaveTextContent('Nadie aceptó la invitación todavía.');
    expect(await within(await section('Plan semanal')).findByText('Todavía no está cargado.')).toBeInTheDocument();

    // [E-13] O los carga la empresa.
    expect(screen.getByRole('link', { name: 'Cargar los datos yo' })).toHaveAttribute('href', '/passengers/5/details');

    await user.click(screen.getByRole('button', { name: 'Reenviar el link' }));
    await user.click(await screen.findByRole('button', { name: 'Crear el link' }));
    expect(await screen.findByRole('link', { name: 'Mandar por WhatsApp a Laura Gómez' })).toBeInTheDocument();
    expect(api.to('POST /invitations/30/resend')).toHaveLength(1);
  });

  it('[E-14] shows which addresses wait for the company', async () => {
    const moving = {
      ...mum,
      pendingChange: { id: '60', addressLine: 'Av. Brasil 3150', lat: -34.9, lng: -56.1 },
    };
    open({ ...full, addresses: [moving, { ...dad, status: 'PENDING' }] });
    expect(items(await section('Domicilios'))).toEqual([
      'Casa de mamáAv. Brasil 3000La familia pidió cambiarlo a Av. Brasil 3150. Espera que lo aceptes.',
      'Casa de papáRivera 2200Nuevo: espera que lo aceptes.',
    ]);
    for (const name of ['Casa de mamá', 'Casa de papá']) {
      expect(screen.getByRole('link', { name: `Revisar el cambio de ${name}` })).toHaveAttribute(
        'href',
        '/passengers/address-changes',
      );
    }
  });

  it('[E-15] edits name, destination and rides', async () => {
    const { api, user } = open(passengerDetail({ ...tomas, destination: { id: '7', name: 'Escuela Cerrada' } }), {
      'PATCH /passengers/5': { body: { ...tomas, firstName: 'Tomás Andrés' } },
    });
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    // Sigue con su destino aunque esté desactivado.
    expect(screen.getByLabelText('¿A qué destino va?')).toHaveDisplayValue('Escuela Cerrada');
    await user.type(screen.getByLabelText('Nombre'), ' Andrés');
    await user.click(screen.getByLabelText('A la vuelta'));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los cambios de Tomás Andrés López')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to('PATCH /passengers/5')[0]!.body).toEqual({
      firstName: 'Tomás Andrés',
      lastName: 'López',
      destinationId: '7',
      ridesOutbound: true,
      ridesReturn: false,
    });
    await waitFor(() => expect(api.to('GET /passengers/5')).toHaveLength(2));
  });

  it('[E-06] adds a sibling to the same family without asking for a guardian', async () => {
    const sibling = passenger('6', 'Sofía', 'López');
    const { api, user } = open(full, {
      'POST /passengers': { status: 201, body: { passenger: sibling, invitation: null } },
    });
    await user.click(await screen.findByRole('button', { name: 'Sumar un hermano' }));
    const dialog = screen.getByRole('dialog', { name: 'Sumar un hermano de Tomás López' });
    expect(within(dialog).queryByLabelText('Celular del responsable')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nombre'), 'Sofía');
    await user.type(within(dialog).getByLabelText('Apellido'), 'López');
    await user.selectOptions(within(dialog).getByLabelText('¿A qué destino va?'), 'Club Este');
    await user.click(within(dialog).getByRole('button', { name: 'Sumar pasajero' }));

    const done = await screen.findByRole('dialog', { name: 'Sumaste a Sofía' });
    expect(done).toHaveTextContent('Su familia ya usa MICROS, así que no necesita otra invitación.');
    expect(within(done).queryByRole('link', { name: /WhatsApp/ })).not.toBeInTheDocument();
    expect(api.to('POST /passengers')[0]!.body).toEqual({
      firstName: 'Sofía',
      lastName: 'López',
      destinationId: '9',
      ridesOutbound: true,
      ridesReturn: true,
      familyId: '100',
    });
    api.handlers['GET /passengers/6'] = { body: passengerDetail(sibling) };
    api.handlers['GET /passengers/6/weekly-plan'] = { body: { entries: [] } };
    await user.click(within(done).getByRole('link', { name: 'Ver ficha' }));
    expect(await screen.findByRole('heading', { name: 'Sofía López' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('[E-06] [RN-03] invites an authorized person, also by mail', async () => {
    const { api, user } = open(full, {
      'POST /invitations': {
        status: 201,
        body: invitationLink(invitation('34', { role: 'AUTHORIZED', name: 'Rosa' })),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Invitar a otra persona' }));
    const dialog = screen.getByRole('dialog', { name: 'Invitar a la familia de Tomás' });
    expect(within(dialog).getByText('Carga los domicilios y puede invitar a otros.')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('¿Qué es del pasajero?'), 'Autorizado');
    expect(within(dialog).getByText(/Ve los viajes, pero no el documento ni los domicilios/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Invitar' }));
    expect(within(dialog).getByText('Escribí el nombre de la persona que invitás.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nombre'), 'Rosa');
    await user.type(within(dialog).getByLabelText('Celular'), '+598 99 123 456');
    await user.type(within(dialog).getByLabelText('Email (opcional)'), 'rosa@ejemplo.local');
    await user.click(within(dialog).getByRole('button', { name: 'Invitar' }));
    expect(await screen.findByRole('link', { name: 'Mandar por WhatsApp a Rosa' })).toBeInTheDocument();
    expect(api.to('POST /invitations')[0]!.body).toEqual({
      role: 'AUTHORIZED',
      name: 'Rosa',
      mobilePhone: '+598 99 123 456',
      email: 'rosa@ejemplo.local',
      passengerId: '5',
    });
  });

  it('[E-08] resends one invitation and cancels another, asking first', async () => {
    const { api, user } = open(full, {
      'POST /invitations/32/resend': { body: invitationLink(invitation('32', { name: 'Ana' })) },
      'DELETE /invitations/31': { status: 204 },
    });
    await user.click(await screen.findByRole('button', { name: 'Reenviar el link a Ana' }));
    await user.click(screen.getByRole('button', { name: 'Crear el link' }));
    expect(await screen.findByRole('link', { name: 'Mandar por WhatsApp a Ana' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cerrar' }));

    await user.click(screen.getByRole('button', { name: 'Cancelar la invitación de Pedro' }));
    expect(api.to('DELETE /invitations/31')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Cancelar la invitación' }));
    expect(await screen.findByText('Cancelaste la invitación')).toBeInTheDocument();
    expect(api.to('DELETE /invitations/31')).toHaveLength(1);
  });

  it('[F-14] removes someone from the family, asking first', async () => {
    const { api, user } = open(full, { 'DELETE /passengers/5/family-members/41': { status: 204 } });
    await user.click(await screen.findByRole('button', { name: 'Quitar a Marta Ruiz' }));
    const dialog = screen.getByRole('dialog', { name: '¿Quitar a Marta de la familia de Tomás?' });
    expect(api.to('DELETE /passengers/5/family-members/41')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText('Quitaste a Marta')).toBeInTheDocument();
    expect(api.to('DELETE /passengers/5/family-members/41')).toHaveLength(1);
  });

  it('[E-16] [UX-07] deactivates after confirming, saying it still counts for the period', async () => {
    const { api, user } = open(full, {
      'GET /passengers/5': () => ({
        body: api.to('DELETE /passengers/5').length
          ? { ...full, status: 'INACTIVE', deactivatedAt: '2026-12-18T15:00:00.000Z' }
          : full,
      }),
      'DELETE /passengers/5': { status: 204 },
    });
    await user.click(await screen.findByRole('button', { name: 'Dar de baja' }));
    const dialog = screen.getByRole('dialog', { name: '¿Dar de baja a Tomás?' });
    expect(dialog).toHaveTextContent('Sigue contando para tu plan hasta que termine el período.');
    expect(api.to('DELETE /passengers/5')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Dar de baja' }));
    expect(await screen.findByText('Diste de baja a Tomás')).toBeInTheDocument();
    expect(await screen.findByText(/^Dado de baja el 18\/12\/2026/)).toBeInTheDocument();
    // Dado de baja solo se mira o se reactiva.
    for (const name of [
      'Editar',
      'Dar de baja',
      'Sumar un hermano',
      'Invitar a otra persona',
      /^Quitar/,
      /^Reenviar/,
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Reactivar' })).toBeInTheDocument();
  });

  it('[E-19] reactivates the same passenger, with its data', async () => {
    const inactive = { ...full, status: 'INACTIVE' as const, deactivatedAt: '2026-12-18T15:00:00.000Z' };
    const { api, user } = open(full, {
      'GET /passengers/5': () => ({ body: api.to('POST /passengers/5/activate').length > 1 ? full : inactive }),
      'POST /passengers/5/activate': () =>
        api.to('POST /passengers/5/activate').length > 1
          ? { body: tomas }
          : apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.'),
    });
    const button = await screen.findByRole('button', { name: 'Reactivar' });
    await user.click(button);
    expect(await screen.findByText('Probá de nuevo en un rato.')).toBeInTheDocument();
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByText('Reactivaste a Tomás. Sumalo de nuevo a sus recorridos.')).toBeInTheDocument();
    expect(await screen.findByText('Listo para asignar')).toBeInTheDocument();
    expect(await section('Documento')).toHaveTextContent('51234567');
  });

  it('[RN-08] [UX-09] a passenger that is not there is explained, with a way back', async () => {
    const { user } = open(full, {
      'GET /passengers/5': apiError(404, 'NOT_FOUND', 'No encontramos lo que buscás.'),
      'GET /passengers': list([]),
    });
    expect(await screen.findByText('No encontramos lo que buscás.')).toBeInTheDocument();
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Pasajeros' }));
    expect(await screen.findByText('Todavía no sumaste ningún pasajero')).toBeInTheDocument();
  });

  it('[UX-09] a weekly plan that fails can be retried', async () => {
    const { api, user } = open(full, {
      'GET /passengers/5/weekly-plan': apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.'),
    });
    const plan = await section('Plan semanal');
    await within(plan).findByText('Probá de nuevo en un rato.');
    api.handlers['GET /passengers/5/weekly-plan'] = { body: { entries: [entry(1, 'RETURN', mum)] } };
    await user.click(within(plan).getByRole('button', { name: 'Probar de nuevo' }));
    expect(await within(plan).findByText('Casa de mamá: lunes')).toBeInTheDocument();
  });
});
