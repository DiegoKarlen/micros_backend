import type { MemberDetail, MemberRole, MyCompany } from '@micros/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { apiError, company, fakeApi, invitation, invitationLink, list, me, openApp, tokensFor } from '../../test/app';

/** Un miembro desde el 1/12/2026, en uso. */
const member = (
  userId: string,
  firstName: string,
  lastName: string,
  role: MemberRole,
  extra: Partial<MemberDetail> = {},
): MemberDetail => ({
  id: `${role === 'DRIVER' ? 'd' : 'a'}${userId}`,
  userId,
  firstName,
  lastName,
  email: `${firstName.toLowerCase()}@ejemplo.local`,
  phone: '+598 99 000 003',
  role,
  status: 'ACTIVE',
  deactivatedAt: null,
  createdAt: '2026-12-01T15:00:00.000Z',
  routes: [],
  ...extra,
});
const toSchool = { id: '4', name: 'Ida al colegio', direction: 'OUTBOUND', status: 'ACTIVE' } as const;
const backHome = { id: '5', name: 'Vuelta a casa', direction: 'RETURN', status: 'ACTIVE' } as const;
const juan = member('9', 'Juan', 'Pérez', 'DRIVER', { routes: [toSchool, backHome] });
/** Laura (id 7) es quien entró. */
const laura = member('7', 'Laura', 'Gómez', 'ADMIN');
const carlos = member('8', 'Carlos', 'Rodríguez', 'ADMIN');

const open = (handlers: Parameters<typeof fakeApi>[0] = {}, mine: Partial<MyCompany> = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol', mine)]) },
    'GET /members': ({ query }) =>
      list(query.status === 'ACTIVE' ? (query.role === 'DRIVER' ? [juan] : [laura, carlos]) : []),
    ...handlers,
  });
  return { api, user: openApp('/team', tokensFor('1')) };
};
const table = (name: string) => screen.findByRole('table', { name });
const rows = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const membersAsked = (api: ReturnType<typeof fakeApi>) =>
  api.to('GET /members').map(({ query }) => `${query.role} ${query.status} ${query.page ?? ''}${query.pageSize ?? ''}`);

describe('team', () => {
  it('[E-02] shows the drivers and the administrators in use, and who is you', async () => {
    const { api } = open();
    expect(
      within(await table('Conductores'))
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Nombre', 'Contacto', 'Recorridos', 'Cuándo', 'Acciones']);
    expect(rows(await table('Conductores'))).toEqual([
      [
        'Juan Pérez',
        '+598 99 000 003juan@ejemplo.local',
        'Ida al colegio y Vuelta a casa',
        'Desde el 1/12/2026',
        'Dar de baja',
      ],
    ]);
    expect(rows(await table('Administradores'))).toEqual([
      ['Laura Gómez Vos', '+598 99 000 003laura@ejemplo.local', 'Desde el 1/12/2026', 'Dar de baja'],
      ['Carlos Rodríguez', '+598 99 000 003carlos@ejemplo.local', 'Desde el 1/12/2026', 'Dar de baja'],
    ]);
    expect(membersAsked(api).sort()).toEqual(['ADMIN ACTIVE 1', 'DRIVER ACTIVE 1']);
    expect(screen.getByRole('switch', { name: 'Yo manejo' })).not.toBeChecked();
    // La nota al pie, además del enlace del menú.
    const note = within(screen.getByRole('main')).getByRole('link', { name: 'Invitaciones' });
    expect(note).toHaveAttribute('href', '/invitations');
    expect(screen.getByRole('link', { name: 'Equipo' })).toHaveAttribute('aria-current', 'page');
  });

  it('[E-02] [A-01] [UX-04] a driver joins only by invitation, and the link is given to send it', async () => {
    const sent = invitation('40', {
      role: 'DRIVER',
      name: 'María Silva',
      mobilePhone: '+598 99 555 111',
      passenger: null,
    });
    const { api, user } = open({ 'POST /invitations': { status: 201, body: invitationLink(sent) } });
    await user.click(await screen.findByRole('button', { name: 'Invitar a un conductor' }));
    const dialog = screen.getByRole('dialog', { name: 'Invitar a un conductor' });
    expect(within(dialog).queryByLabelText('¿Qué es del pasajero?')).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Nombre'), 'María Silva');
    await user.type(within(dialog).getByLabelText('Celular'), '+598 99 555 111');
    await user.click(within(dialog).getByRole('button', { name: 'Invitar' }));

    expect(await within(dialog).findByLabelText('Link de la invitación')).toHaveValue(
      'https://micros.test/invitation?token=abc',
    );
    // El link reemplaza al botón de invitar: el foco pasa a WhatsApp, así sigue dentro del diálogo.
    expect(within(dialog).getByRole('link', { name: /^Mandar por WhatsApp/ })).toHaveFocus();
    expect(api.to('POST /invitations').map((call) => call.body)).toEqual([
      { role: 'DRIVER', name: 'María Silva', mobilePhone: '+598 99 555 111' },
    ]);
  });

  it('[E-02] [RN-03] an administrator is invited the same way', async () => {
    const sent = invitation('41', { role: 'ADMIN', name: 'Ana Díaz', passenger: null });
    const { api, user } = open({ 'POST /invitations': { status: 201, body: invitationLink(sent) } });
    await user.click(await screen.findByRole('button', { name: 'Invitar a un administrador' }));
    const dialog = screen.getByRole('dialog', { name: 'Invitar a un administrador' });
    await user.type(within(dialog).getByLabelText('Nombre'), 'Ana Díaz');
    await user.type(within(dialog).getByLabelText('Celular'), '+598 99 123 456');
    await user.type(within(dialog).getByLabelText('Email (opcional)'), 'ana@ejemplo.local');
    await user.click(within(dialog).getByRole('button', { name: 'Invitar' }));
    expect(await within(dialog).findByLabelText('Link de la invitación')).toBeInTheDocument();
    expect(api.to('POST /invitations')[0]!.body).toEqual({
      role: 'ADMIN',
      name: 'Ana Díaz',
      mobilePhone: '+598 99 123 456',
      email: 'ana@ejemplo.local',
    });
  });

  it('[E-02] [RN-09] a driver is let go after explaining what happens to their routes', async () => {
    const { api, user } = open({ 'DELETE /members/d9': { status: 204 } });
    await user.click(await screen.findByRole('button', { name: 'Dar de baja a Juan Pérez' }));
    const dialog = screen.getByRole('dialog', { name: '¿Dar de baja a Juan Pérez como conductor?' });
    expect(dialog).toHaveTextContent(
      'Quedan sin conductor: Ida al colegio y Vuelta a casa. También deja de ser el conductor habitual de sus camionetas. Te avisamos para que elijas otro. No se puede con un viaje en curso.',
    );
    expect(api.to('DELETE /members/d9')).toEqual([]);

    const asked = api.to('GET /members').length;
    await user.click(within(dialog).getByRole('button', { name: 'Dar de baja' }));
    expect(await screen.findByText('Diste de baja a Juan Pérez como conductor')).toBeInTheDocument();
    expect(api.to('DELETE /members/d9')).toHaveLength(1);
    expect(api.to('GET /members').length).toBeGreaterThan(asked);
  });

  it('[E-02] [RN-09] says which routes are not in use, and when a driver has none', async () => {
    const draft = { id: '6', name: 'Ida al club', direction: 'OUTBOUND', status: 'DRAFT' } as const;
    const off = { id: '7', name: 'Vuelta del club', direction: 'RETURN', status: 'INACTIVE' } as const;
    const { user } = open({
      'GET /members': ({ query }) =>
        list(
          query.role === 'DRIVER'
            ? [
                member('9', 'Juan', 'Pérez', 'DRIVER', { routes: [draft, toSchool, off] }),
                member('10', 'Rosa', 'Núñez', 'DRIVER', { routes: [draft] }),
                member('11', 'Pedro', 'Sosa', 'DRIVER'),
              ]
            : [],
        ),
    });
    expect(rows(await table('Conductores')).map((cells) => cells[2])).toEqual([
      'Ida al club (borrador), Ida al colegio y Vuelta del club (desactivado)',
      'Ida al club (borrador)',
      'Sin recorridos',
    ]);

    await user.click(screen.getByRole('button', { name: 'Dar de baja a Rosa Núñez' }));
    expect(screen.getByRole('dialog', { name: '¿Dar de baja a Rosa Núñez como conductor?' })).toHaveTextContent(
      'Queda sin conductor: Ida al club (borrador). También deja de ser el conductor habitual de sus camionetas. Te avisamos para que elijas otro. No se puede con un viaje en curso.',
    );
    await user.click(screen.getByRole('button', { name: 'Volver' }));

    await user.click(screen.getByRole('button', { name: 'Dar de baja a Pedro Sosa' }));
    expect(screen.getByRole('dialog', { name: '¿Dar de baja a Pedro Sosa como conductor?' })).toHaveTextContent(
      'No tiene recorridos a su cargo. Deja de ser el conductor habitual de sus camionetas. No se puede con un viaje en curso.',
    );
  });

  it('[E-02] [RN-09] a driver with a trip in progress is not let go, and the API says why', async () => {
    const { user } = open({
      'DELETE /members/d9': apiError(
        409,
        'TRIP_IN_PROGRESS',
        'No se puede dar de baja a un conductor con un viaje en curso. Esperá a que lo termine.',
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Dar de baja a Juan Pérez' }));
    const dialog = screen.getByRole('dialog', { name: '¿Dar de baja a Juan Pérez como conductor?' });
    await user.click(within(dialog).getByRole('button', { name: 'Dar de baja' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'No se puede dar de baja a un conductor con un viaje en curso. Esperá a que lo termine.',
    );
  });

  it('[RN-07] [D-44] the company never stays without an administrator, and leaving yourself is warned', async () => {
    const { user } = open({
      'DELETE /members/a7': apiError(
        409,
        'LAST_ADMIN',
        'La empresa tiene que tener al menos un administrador. Sumá otro administrador antes de quitar este.',
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Dar de baja a Carlos Rodríguez' }));
    expect(
      screen.getByRole('dialog', { name: '¿Dar de baja a Carlos Rodríguez como administrador?' }),
    ).toHaveTextContent('Deja de administrar esta empresa. Su cuenta no se borra.');
    await user.click(screen.getByRole('button', { name: 'Volver' }));

    await user.click(screen.getByRole('button', { name: 'Dar de baja a Laura Gómez' }));
    const dialog = screen.getByRole('dialog', { name: '¿Dar de baja a Laura Gómez como administrador?' });
    expect(dialog).toHaveTextContent(
      'Dejás de administrar esta empresa y ya no vas a poder entrar a este panel. Tu cuenta no se borra.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Dar de baja' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'La empresa tiene que tener al menos un administrador. Sumá otro administrador antes de quitar este.',
    );
  });

  it('[E-02] shows who was let go, and can bring them back', async () => {
    const gone = { ...juan, routes: [], status: 'INACTIVE' as const, deactivatedAt: '2026-12-10T15:00:00.000Z' };
    const { api, user } = open({
      'GET /members': ({ query }) => list(query.role === 'DRIVER' && query.status === 'INACTIVE' ? [gone] : []),
      'PATCH /members/d9': { body: juan },
    });
    await user.click(await screen.findByRole('button', { name: 'Dados de baja' }));
    expect(rows(await table('Conductores'))).toEqual([
      ['Juan Pérez', '+598 99 000 003juan@ejemplo.local', 'Dado de baja el 10/12/2026', 'Reactivar'],
    ]);
    expect(screen.queryByRole('button', { name: 'Invitar a un conductor' })).not.toBeInTheDocument();
    expect(await screen.findByText('No hay administradores dados de baja')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reactivar a Juan Pérez' }));
    expect(await screen.findByText('Juan Pérez vuelve a ser conductor')).toBeInTheDocument();
    expect(api.to('PATCH /members/d9').map((call) => call.body)).toEqual([{ status: 'ACTIVE' }]);
  });

  it('[E-02] [UX-16] an empty list says what it is for and what to do next', async () => {
    const { user } = open({ 'GET /members': list([]) });
    expect(await screen.findByRole('heading', { name: 'Todavía no hay conductores' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Los conductores hacen los viajes con la app del celular. Tocá «Invitar a un conductor» y mandale el link al primero. Si manejás vos, prendé «Yo manejo».',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No hay administradores' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Los administradores manejan la empresa desde este panel. Tocá «Invitar a un administrador» y mandale el link al primero.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dados de baja' }));
    expect(await screen.findByRole('heading', { name: 'No hay conductores dados de baja' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No hay administradores dados de baja' })).toBeInTheDocument();
    expect(screen.getAllByText('Si das de baja a alguien del equipo, queda acá y lo podés reactivar.')).toHaveLength(2);
  });

  it('[UX-09] bringing back someone who deleted their account explains why not', async () => {
    const gone = { ...juan, email: null, status: 'INACTIVE' as const, deactivatedAt: '2026-12-10T15:00:00.000Z' };
    const { user } = open({
      'GET /members': ({ query }) => list(query.role === 'DRIVER' && query.status === 'INACTIVE' ? [gone] : []),
      'PATCH /members/d9': apiError(
        409,
        'ACCOUNT_DELETED',
        'Esa persona borró su cuenta. Para que vuelva, invitala de nuevo.',
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Dados de baja' }));
    await user.click(await screen.findByRole('button', { name: 'Reactivar a Juan Pérez' }));
    expect(
      await screen.findByText('Esa persona borró su cuenta. Para que vuelva, invitala de nuevo.'),
    ).toBeInTheDocument();
  });

  it('[E-02] «Yo manejo» adds the driver role to the administrator, and can be turned off', async () => {
    let roles: MyCompany['roles'] = ['ADMIN'];
    const lauraDriving = member('7', 'Laura', 'Gómez', 'DRIVER', { routes: [toSchool] });
    const { api, user } = open({
      'GET /me': () => ({ body: me([company('1', 'Transporte Sol', { roles })]) }),
      'GET /members': ({ query }) =>
        list(
          query.role === 'DRIVER' && roles.includes('DRIVER')
            ? [juan, lauraDriving]
            : query.role === 'DRIVER'
              ? [juan]
              : [],
        ),
      'POST /members/drive-myself': () => {
        roles = ['ADMIN', 'DRIVER'];
        return { body: lauraDriving };
      },
      'DELETE /members/d7': () => {
        roles = ['ADMIN'];
        return { status: 204 };
      },
    });
    // Es un interruptor, y dice en palabras si está prendido (boceto emp-equipo).
    const state = () => within(screen.getByText('Yo manejo').closest('label')!);
    const toggle = await screen.findByRole('switch', { name: 'Yo manejo' });
    expect(toggle).toHaveAccessibleDescription('Te suma como conductor, con tu misma cuenta.');
    expect(state().getByText('No')).toBeInTheDocument();
    await user.click(toggle);
    expect(await screen.findByText('Ya sos conductor de la empresa')).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Yo manejo' })).toBeChecked();
    expect(state().getByText('Sí')).toBeInTheDocument();
    expect(api.to('POST /members/drive-myself')).toHaveLength(1);

    // Para apagarlo hace falta su fila de conductor, que llega aparte.
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Yo manejo' })).toBeEnabled());
    await user.click(screen.getByRole('switch', { name: 'Yo manejo' }));
    const dialog = screen.getByRole('dialog', { name: '¿Dejar de manejar?' });
    expect(dialog).toHaveTextContent(
      'Queda sin conductor: Ida al colegio. También dejás de ser el conductor habitual de tus camionetas. Te avisamos para que elijas otro. No se puede con un viaje en curso.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Dejar de manejar' }));
    expect(await screen.findByText('Ya no sos conductor de la empresa')).toBeInTheDocument();
    expect(api.to('DELETE /members/d7')).toHaveLength(1);
    expect(await screen.findByRole('switch', { name: 'Yo manejo' })).not.toBeChecked();
    expect(state().getByText('No')).toBeInTheDocument();
  });

  it('[UX-09] if «Yo manejo» cannot be turned on, says why and stays off', async () => {
    const { user } = open({
      'POST /members/drive-myself': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.'),
    });
    await user.click(await screen.findByRole('switch', { name: 'Yo manejo' }));
    expect(await screen.findByText('Algo falló. Probá de nuevo.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Yo manejo' })).not.toBeChecked();
  });

  it('[E-02] the system administrator does not get «Yo manejo»', async () => {
    fakeApi({
      'GET /me': { body: me([company('1', 'Transporte Sol')], { isSystemAdmin: true }) },
      'GET /members': list([]),
    });
    openApp('/team', tokensFor('1'));
    expect(await screen.findByText('Todavía no hay conductores')).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Yo manejo' })).not.toBeInTheDocument();
  });
});
