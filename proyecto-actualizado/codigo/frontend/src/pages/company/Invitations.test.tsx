import type { Invitation } from '@micros/shared';
import { screen, within } from '@testing-library/react';
import {
  apiError,
  company,
  fakeApi,
  invitation,
  invitationLink,
  list as listOf,
  me,
  openApp,
  tokensFor,
} from '../../test/app';

/** La lista trae cuántos días vale una invitación. Con otro valor que el de siempre (7), se ve que sale de la API. */
const list = (data: Invitation[], validDays = 10) => ({ body: { data, total: data.length, validDays } });

/** Laura, responsable de Tomás, mandada el 18/12 y que vence el 25/12; María, conductora. */
const laura = invitation('30');
const maria = invitation('31', {
  role: 'DRIVER',
  name: 'María Silva',
  mobilePhone: '+598 99 555 111',
  passenger: null,
});

const open = (handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /invitations': list([laura, maria]),
    ...handlers,
  });
  return { api, user: openApp('/invitations', tokensFor('1')) };
};
const rows = () =>
  within(screen.getByRole('table', { name: 'Invitaciones' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const headers = () =>
  within(screen.getByRole('table', { name: 'Invitaciones' }))
    .getAllByRole('columnheader')
    .map((header) => header.textContent);
const tab = (name: string) => screen.getByRole('button', { name });

describe('invitations', () => {
  it('[E-08] shows the pending ones: to whom, as what, when, and who invited', async () => {
    const { api } = open();
    await screen.findByRole('table', { name: 'Invitaciones' });
    expect(rows()).toEqual([
      [
        'Laura Gómez+598 99 123 456',
        'Familia de Tomás',
        'Mandada el 18/12/2026Vence el 25/12/2026',
        'Laura Gómez',
        'ReenviarCancelar',
      ],
      [
        'María Silva+598 99 555 111',
        'Conductor',
        'Mandada el 18/12/2026Vence el 25/12/2026',
        'Laura Gómez',
        'ReenviarCancelar',
      ],
    ]);
    expect(tab('Pendientes')).toHaveAttribute('aria-pressed', 'true');
    expect(api.to('GET /invitations').map((call) => call.query)).toEqual([{ status: 'PENDING', page: '1' }]);
    expect(
      screen.getByText(
        'Reenviar crea un link nuevo y el anterior deja de servir. Cada link sirve una sola vez y vale 10 días.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invitaciones' })).toHaveAttribute('aria-current', 'page');
  });

  it('[E-08] [RN-02] says how many days a link is valid as the API says, and nothing about it if it does not load', async () => {
    const { api, user } = open({ 'GET /invitations': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.') });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    const note = 'Reenviar crea un link nuevo y el anterior deja de servir. Cada link sirve una sola vez';
    expect(screen.getByText(`${note}.`)).toBeInTheDocument();

    api.handlers['GET /invitations'] = list([laura], 1);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText(`${note} y vale 1 día.`)).toBeInTheDocument();
  });

  it('[E-08] [D-46] shows accepted, expired and canceled apart, and only an expired one can be sent again', async () => {
    const { api, user } = open({
      'GET /invitations': ({ query }) =>
        ({
          ACCEPTED: list([invitation('30', { status: 'ACCEPTED', usedAt: '2026-12-19T15:00:00.000Z' })]),
          EXPIRED: list([invitation('30', { status: 'EXPIRED' })]),
          CANCELED: list([invitation('30', { status: 'CANCELED', canceledAt: '2026-12-20T15:00:00.000Z' })]),
        })[query.status!] ?? list([]),
    });
    await screen.findByText('No hay invitaciones pendientes');

    await user.click(tab('Aceptadas'));
    expect(await screen.findByText('Aceptada el 19/12/2026')).toBeInTheDocument();
    expect(headers()).toEqual(['A quién', 'Como', 'Cuándo', 'Invitó']);

    await user.click(tab('Vencidas'));
    expect(await screen.findByText('Venció el 25/12/2026')).toBeInTheDocument();
    expect(rows()[0]!.at(-1)).toBe('Reenviar');

    await user.click(tab('Canceladas'));
    expect(await screen.findByText('Cancelada el 20/12/2026')).toBeInTheDocument();
    expect(headers()).toEqual(['A quién', 'Como', 'Cuándo', 'Invitó']);
    expect(screen.queryByText(/Reenviar crea un link nuevo/)).not.toBeInTheDocument();
    expect(tab('Canceladas')).toHaveAttribute('aria-pressed', 'true');

    expect(api.to('GET /invitations').map((call) => call.query.status)).toEqual([
      'PENDING',
      'ACCEPTED',
      'EXPIRED',
      'CANCELED',
    ]);
  });

  it('[E-08] [RN-02] sending again warns that the old link stops working, and gives the new one', async () => {
    const { api, user } = open({ 'POST /invitations/31/resend': { body: invitationLink(maria) } });
    await user.click(await screen.findByRole('button', { name: 'Reenviar el link a María Silva' }));

    const dialog = screen.getByRole('dialog', { name: 'Reenviar el link de María Silva' });
    expect(dialog).toHaveTextContent(
      'Vamos a crear un link nuevo para María Silva (+598 99 555 111). El anterior deja de servir.',
    );
    expect(api.to('POST /invitations/31/resend')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Crear el link' }));

    expect(await within(dialog).findByLabelText('Link de la invitación')).toHaveValue(
      'https://micros.test/invitation?token=abc',
    );
    expect(within(dialog).getByRole('link', { name: 'Mandar por WhatsApp a María Silva' })).toHaveAttribute(
      'href',
      `https://wa.me/59899555111?text=${encodeURIComponent('Hola, María Silva.\nhttps://micros.test/invitation?token=abc')}`,
    );
    expect(api.to('POST /invitations/31/resend')).toHaveLength(1);
    expect(api.to('GET /invitations')).toHaveLength(2);
  });

  it('[UX-04] the new link takes the focus, so the keyboard stays in the dialog', async () => {
    const { user } = open({ 'POST /invitations/31/resend': { body: invitationLink(maria) } });
    await user.click(await screen.findByRole('button', { name: 'Reenviar el link a María Silva' }));
    const dialog = screen.getByRole('dialog', { name: 'Reenviar el link de María Silva' });
    await user.click(within(dialog).getByRole('button', { name: 'Crear el link' }));

    expect(await within(dialog).findByRole('link', { name: 'Mandar por WhatsApp a María Silva' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('[E-08] canceling asks first, and then the list is asked again', async () => {
    const { api, user } = open({ 'DELETE /invitations/30': { status: 204 } });
    await user.click(await screen.findByRole('button', { name: 'Cancelar la invitación de Laura Gómez' }));
    const dialog = screen.getByRole('dialog', { name: '¿Cancelar la invitación de Laura Gómez?' });
    expect(dialog).toHaveTextContent('El link que le mandaste deja de servir.');
    expect(api.to('DELETE /invitations/30')).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar la invitación' }));
    expect(await screen.findByText('Cancelaste la invitación')).toBeInTheDocument();
    expect(api.to('DELETE /invitations/30')).toHaveLength(1);
    expect(api.to('GET /invitations')).toHaveLength(2);
  });

  it('[UX-09] a cancel the API refuses says why, and keeps the dialog open', async () => {
    const { user } = open({
      'DELETE /invitations/30': apiError(409, 'INVITATION_USED', 'Esa invitación ya se aceptó.'),
    });
    await user.click(await screen.findByRole('button', { name: 'Cancelar la invitación de Laura Gómez' }));
    const dialog = screen.getByRole('dialog', { name: '¿Cancelar la invitación de Laura Gómez?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar la invitación' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Esa invitación ya se aceptó.');
  });

  it('[E-08] [UX-16] an empty list says what it is for and what to do next', async () => {
    const { user } = open({ 'GET /invitations': list([]), 'GET /passengers': listOf([]) });
    expect(await screen.findByRole('heading', { name: 'No hay invitaciones pendientes' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Acá ves a quién invitaste y todavía no aceptó, para reenviarle el link o cancelarlo. Para invitar a una familia, sumá un pasajero o entrá a su ficha.',
      ),
    ).toBeInTheDocument();

    for (const [name, title, help] of [
      [
        'Aceptadas',
        'Todavía no aceptaron ninguna invitación',
        'Cuando alguien acepte la invitación que le mandaste, lo vas a ver acá. Si alguien demora, reenviale el link desde «Pendientes».',
      ],
      [
        'Vencidas',
        'No hay invitaciones vencidas',
        'Si alguien no usa su link a tiempo, lo vas a ver acá para mandarle uno nuevo.',
      ],
      [
        'Canceladas',
        'No hay invitaciones canceladas',
        'Si cancelás una invitación, queda acá. Para cancelar una, andá a «Pendientes».',
      ],
    ] as const) {
      await user.click(tab(name));
      expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.getByText(help)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Ir a Pasajeros' })).not.toBeInTheDocument();
    }

    await user.click(tab('Pendientes'));
    await user.click(await screen.findByRole('link', { name: 'Ir a Pasajeros' }));
    expect(await screen.findByRole('heading', { name: 'Pasajeros' })).toBeInTheDocument();
  });

  it('[UX-09] a list that does not load can be asked again', async () => {
    const { api, user } = open({ 'GET /invitations': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.') });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    api.handlers['GET /invitations'] = list([laura]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('Familia de Tomás')).toBeInTheDocument();
  });
});
