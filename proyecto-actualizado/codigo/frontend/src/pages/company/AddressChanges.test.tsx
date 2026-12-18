import type { AddressChange } from '@micros/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { apiError, company, fakeApi, list, me, openApp, tokensFor } from '../../test/app';

const moved: AddressChange = {
  id: '60',
  addressId: '50',
  family: { id: '100', name: 'Familia López' },
  shortName: 'Casa de mamá',
  current: { addressLine: 'Av. Brasil 3000', lat: -34.9, lng: -56.14 },
  requested: { addressLine: 'Av. Brasil 3150', lat: -34.91, lng: -56.15 },
  requestedBy: { id: '40', firstName: 'Laura', lastName: 'Gómez' },
  createdAt: '2026-12-18T15:00:00.000Z',
};
const added: AddressChange = {
  ...moved,
  id: '61',
  family: { id: '101', name: 'Familia Pérez' },
  shortName: 'Lo de la abuela',
  current: null,
};

const open = (changes: AddressChange[], handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const state = { changes };
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /addresses/pending-changes': () => list(state.changes),
    ...handlers,
  });
  return { api, state, user: openApp('/passengers/address-changes', tokensFor('1')) };
};
const card = (name: string) => screen.findByRole('region', { name });
const CHANGED = 'Familia López cambió «Casa de mamá»';
const ADDED = 'Familia Pérez agregó «Lo de la abuela»';

describe('address changes', () => {
  it('[E-14] shows each change before and after, on the map, and that the stop does not move yet', async () => {
    open([moved, added]);
    const first = await card(CHANGED);
    expect(
      within(first)
        .getAllByRole('term')
        .map((term) => term.parentElement!.textContent),
    ).toEqual(['AntesAv. Brasil 3000', 'NuevoAv. Brasil 3150']);
    const map = await within(first).findByRole('region', { name: '«Casa de mamá» de Familia López en el mapa' });
    expect(await within(map).findByTitle('Antes')).toBeInTheDocument();
    expect(within(map).getByTitle('Nuevo')).toBeInTheDocument();
    expect(within(first).getByText('Lo pidió Laura Gómez el 18/12/2026.')).toBeInTheDocument();
    expect(within(first).getByText(/^La parada no se mueve hasta que lo aceptes/)).toBeInTheDocument();

    const second = await card(ADDED);
    expect(within(second).getAllByRole('definition')).toHaveLength(1);
    expect(within(second).queryByTitle('Antes')).not.toBeInTheDocument();
    expect(within(second).getByText('La familia no lo puede usar hasta que lo aceptes.')).toBeInTheDocument();
  });

  it('[E-14] [RN-23] accepting a change takes it off the list', async () => {
    const { api, state, user } = open([moved, added], {
      'POST /addresses/pending-changes/60/accept': () => {
        state.changes = [added];
        return {
          body: {
            id: '50',
            familyId: '100',
            shortName: 'Casa de mamá',
            ...moved.requested,
            status: 'ACCEPTED',
            pendingChange: null,
            createdAt: moved.createdAt,
          },
        };
      },
    });
    await user.click(within(await card(CHANGED)).getByRole('button', { name: 'Aceptar el cambio' }));
    expect(await screen.findByText('Aceptaste «Casa de mamá» de Familia López')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: CHANGED })).not.toBeInTheDocument());
    expect(await card(ADDED)).toBeInTheDocument();
    expect(api.to('POST /addresses/pending-changes/60/accept')).toHaveLength(1);
  });

  it('[E-14] rejects after asking, and then there is nothing left to review', async () => {
    const { api, state, user } = open([added], {
      'POST /addresses/pending-changes/61/reject': () => {
        state.changes = [];
        return { status: 204 };
      },
    });
    await user.click(within(await card(ADDED)).getByRole('button', { name: 'No aceptar' }));
    const dialog = screen.getByRole('dialog', { name: '¿No aceptar «Lo de la abuela»?' });
    expect(dialog).toHaveTextContent('Ese domicilio no se va a usar.');
    expect(api.to('POST /addresses/pending-changes/61/reject')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'No aceptar' }));
    expect(await screen.findByText('No aceptaste «Lo de la abuela» de Familia Pérez')).toBeInTheDocument();
    expect(await screen.findByText('No hay cambios para revisar')).toBeInTheDocument();
  });

  it('[E-14] rejecting a change keeps the previous address', async () => {
    const { user } = open([moved]);
    await user.click(within(await card(CHANGED)).getByRole('button', { name: 'No aceptar' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Sigue valiendo la dirección de antes.');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await card(CHANGED)).toBeInTheDocument();
  });

  it('[E-14] if the family asked for something else meanwhile, says so and shows the new one', async () => {
    const { state, user } = open([moved], {
      'POST /addresses/pending-changes/60/accept': () => {
        state.changes = [{ ...moved, id: '62', requested: { ...moved.requested, addressLine: 'Rivera 2200' } }];
        return apiError(404, 'NOT_FOUND', 'No encontramos lo que buscás.');
      },
    });
    await user.click(within(await card(CHANGED)).getByRole('button', { name: 'Aceptar el cambio' }));
    expect(await screen.findByText('No encontramos lo que buscás.')).toBeInTheDocument();
    expect(await within(await card(CHANGED)).findByText('Rivera 2200')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aceptar el cambio' })).toBeEnabled();
  });

  it('[UX-09] a list that fails can be retried', async () => {
    const { api, user } = open([], {
      'GET /addresses/pending-changes': apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.'),
    });
    await screen.findByText('Probá de nuevo en un rato.');
    api.handlers['GET /addresses/pending-changes'] = list([added]);
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await card(ADDED)).toBeInTheDocument();
  });
});
