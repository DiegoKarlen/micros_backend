import type { Address, Passenger, SetWeeklyPlanRequest } from '@micros/shared';
import { screen, waitFor, within } from '@testing-library/react';
import {
  address,
  apiError,
  company,
  destination,
  fakeApi,
  list,
  me,
  openApp,
  passenger,
  passengerDetail,
  tokensFor,
} from '../../test/app';

const WEEK = [1, 2, 3, 4, 5];
const mum = address('50', 'Casa de mamá');
const dad = address('51', 'Casa de papá', { addressLine: 'Rivera 2200', lat: -34.91 });
const tomas = passenger('5', 'Tomás', 'López');
const place = { name: 'Rivera 2200', addressLine: 'Rivera 2200, Montevideo', lat: -34.91, lng: -56.15, type: null };

type Plan = { weekday: number; direction: 'OUTBOUND' | 'RETURN'; address: Address; destination?: object };

/** Una API que guarda lo que se carga, como la real. */
function open({
  passengers = [tomas],
  addresses = [],
  plan = [],
  handlers = {},
}: {
  passengers?: Passenger[];
  addresses?: Address[];
  plan?: Plan[];
  handlers?: Parameters<typeof fakeApi>[0];
} = {}) {
  const state = { passengers, addresses };
  const plans: Record<string, object[]> = {
    '5': plan.map(({ address: { id, shortName }, ...entry }) => ({
      destination: tomas.destination,
      ...entry,
      address: { id, shortName },
    })),
  };
  const routes = passengers.map((one): Parameters<typeof fakeApi>[0] => {
    const current = () => state.passengers.find(({ id }) => id === one.id)!;
    return {
      [`GET /passengers/${one.id}`]: () => ({ body: passengerDetail(current(), { addresses: state.addresses }) }),
      [`PUT /passengers/${one.id}/document`]: ({ body }) => {
        const changed = { ...current(), ...(body as { documentNumber: string }) };
        state.passengers = state.passengers.map((other) => (other.id === one.id ? changed : other));
        return { body: changed };
      },
      [`GET /passengers/${one.id}/weekly-plan`]: () => ({ body: { entries: plans[one.id] ?? [] } }),
      [`PUT /passengers/${one.id}/weekly-plan`]: ({ body }) => {
        plans[one.id] = (body as SetWeeklyPlanRequest).entries.map(({ weekday, direction, addressId }) => ({
          weekday,
          direction,
          address: { id: addressId, shortName: state.addresses.find(({ id }) => id === addressId)!.shortName },
          destination: one.destination,
        }));
        return { body: { entries: plans[one.id] } };
      },
    };
  });
  const family = () => ({
    id: '100',
    name: 'Familia López',
    passengers: state.passengers.map((one) => ({ ...one, familyMembers: [] })),
    addresses: state.addresses,
  });
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /destinations': list([destination('8', 'Colegio Sur')]),
    'GET /families/100': () => ({ body: family() }),
    'POST /families/100/addresses': ({ body }) => {
      const added = address(`${60 + state.addresses.length}`, '', body as Partial<Address>);
      state.addresses = [...state.addresses, added];
      return { status: 201, body: added };
    },
    'POST /families/100/confirm-details': () => {
      state.passengers = state.passengers.map((one) => ({ ...one, status: 'READY' }));
      return { body: family() };
    },
    ...Object.assign({}, ...routes),
    ...handlers,
  });
  return { api, state, user: openApp('/passengers/5/details', tokensFor('1')) };
}

type User = ReturnType<typeof openApp>;
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const next = (user: User) => user.click(screen.getByRole('button', { name: 'Siguiente' }));
const documentTitle = (name: string) => title(`¿Cuál es el documento de ${name}?`);
const planTitle = (name: string) => title(`¿Qué domicilio usa ${name}?`);
const addressesTitle = () => title('¿Dónde lo buscan y lo dejan?');

/** Pasa el documento y los domicilios, que ya estaban cargados. */
async function toPlan(user: User) {
  await documentTitle('Tomás');
  await next(user);
  await addressesTitle();
  await next(user);
  await planTitle('Tomás');
}
const ready = { ...tomas, status: 'READY' as const, documentNumber: '51234567' };
const day = (name: string) => within(screen.getByRole('group', { name }));
const planSent = (api: ReturnType<typeof fakeApi>) => api.to('PUT /passengers/5/weekly-plan').at(-1)!.body;

describe('loading the details for the family', () => {
  it('[E-13] [UX-10] loads document, address and plan step by step, and leaves the passenger ready', async () => {
    const { api, user } = open({ handlers: { 'GET /places': { body: { data: [place] } } } });
    await waitFor(async () => expect(await documentTitle('Tomás')).toHaveFocus());
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Atrás' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Documento'), '5.123.456-7');
    await next(user);

    expect(await addressesTitle()).toHaveFocus();
    expect(screen.getByText('Paso 2 de 4')).toBeInTheDocument();
    expect(api.to('PUT /passengers/5/document')[0]!.body).toEqual({ documentNumber: '51234567' });
    await user.click(screen.getByRole('button', { name: 'Agregar un domicilio' }));
    const dialog = screen.getByRole('dialog', { name: 'Agregar un domicilio' });
    await user.type(within(dialog).getByRole('combobox', { name: 'Buscá la dirección' }), 'Rivera');
    await user.click(await within(dialog).findByRole('option', { name: /Rivera 2200/ }));
    // Se busca primero cerca del destino.
    expect(api.to('GET /places')[0]!.query).toEqual({ search: 'Rivera', lat: '-34.88', lng: '-56.13' });
    expect(within(dialog).getByLabelText('Dirección')).toHaveValue('Rivera 2200, Montevideo');
    await user.type(within(dialog).getByLabelText('Nombre corto'), 'Casa');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Rivera 2200, Montevideo')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to('POST /families/100/addresses')[0]!.body).toEqual({
      shortName: 'Casa',
      addressLine: 'Rivera 2200, Montevideo',
      lat: -34.91,
      lng: -56.15,
    });
    await next(user);

    // [UX-11] Con un solo domicilio, ya viene elegido.
    await planTitle('Tomás');
    expect(screen.getByRole('radio', { name: 'Sí, igual de lunes a viernes' })).toBeChecked();
    expect(screen.getByLabelText('Ida (lo buscan)')).toHaveDisplayValue('Casa');
    await next(user);

    await title('Revisá que esté todo bien');
    expect(screen.getByText('Paso 4 de 4')).toBeInTheDocument();
    const review = screen.getByRole('region', { name: 'Tomás López' });
    expect(within(review).getByText('Documento: 51234567')).toBeInTheDocument();
    expect(await within(review).findAllByText('Casa: de lunes a viernes')).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Domicilios' })).toHaveTextContent('CasaRivera 2200, Montevideo');
    expect(api.to('POST /families/100/confirm-details')).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Confirmar los datos' }));

    expect(await screen.findByText('Tomás ya está listo para asignar')).toBeInTheDocument();
    expect(await title('Tomás López')).toBeInTheDocument();
    expect(await screen.findByText('Listo para asignar')).toBeInTheDocument();
    expect(planSent(api)).toEqual({
      entries: WEEK.flatMap((weekday) => [
        { weekday, direction: 'OUTBOUND', addressId: '60' },
        { weekday, direction: 'RETURN', addressId: '60' },
      ]),
    });
    // Recorre todo: con la máquina ocupada puede pasar los 5 segundos.
  }, 20_000);

  it('[E-13] [RN-20] a missing or repeated document is explained in its field and does not go on', async () => {
    const { api, user } = open({
      handlers: {
        'PUT /passengers/5/document': apiError(409, 'DOCUMENT_TAKEN', 'Hablá con la empresa.', {
          documentNumber: 'Hablá con la empresa.',
        }),
      },
    });
    await documentTitle('Tomás');
    await next(user);
    expect(screen.getByLabelText('Documento')).toBeInvalid();
    expect(api.to('PUT /passengers/5/document')).toEqual([]);
    await user.type(screen.getByLabelText('Documento'), '51234567');
    await next(user);
    expect(await screen.findByText(/^Ese documento ya lo tiene otro pasajero de tu empresa/)).toBeInTheDocument();
    expect(screen.queryByText('Hablá con la empresa.')).not.toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument();

    api.handlers['PUT /passengers/5/document'] = apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.');
    await next(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Probá de nuevo en un rato.');
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument();
  });

  it('[E-13] [RN-22] does not go on without an accepted address', async () => {
    const { user } = open({
      passengers: [{ ...tomas, documentNumber: '51234567' }],
      addresses: [{ ...mum, status: 'PENDING' }],
    });
    await documentTitle('Tomás');
    await next(user);
    await addressesTitle();
    expect(screen.getByText('Nuevo: espera que lo aceptes.')).toBeInTheDocument();
    await next(user);
    expect(screen.getByText('Agregá al menos un domicilio para seguir.')).toBeInTheDocument();
    expect(screen.getByText('Paso 2 de 4')).toBeInTheDocument();
    // Atrás vuelve con lo cargado.
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await documentTitle('Tomás');
    expect(screen.getByLabelText('Documento')).toHaveValue('51234567');
  });

  it('[E-13] [RN-24] [R-09] a plan that changes by day: who does not travel a day, has no address', async () => {
    const { api, user } = open({ passengers: [ready], addresses: [mum, dad] });
    await toPlan(user);
    // Con más de un domicilio no se adivina cuál es.
    await next(user);
    expect(screen.getAllByText('Elegí un domicilio', { selector: 'p' })).toHaveLength(2);
    expect(api.to('PUT /passengers/5/weekly-plan')).toEqual([]);
    await user.selectOptions(screen.getByLabelText('Ida (lo buscan)'), 'Casa de mamá');
    await user.selectOptions(screen.getByLabelText('Vuelta (lo dejan)'), 'Casa de papá');

    await user.click(screen.getByRole('radio', { name: 'No' }));
    expect(screen.queryByRole('group', { name: 'sábado' })).not.toBeInTheDocument();
    await user.selectOptions(day('martes').getByLabelText('Vuelta (lo dejan)'), 'Casa de mamá');
    await user.selectOptions(day('viernes').getByLabelText('Ida (lo buscan)'), 'No viaja');
    await next(user);
    await title('Revisá que esté todo bien');
    expect(planSent(api)).toEqual({
      entries: [
        { weekday: 1, direction: 'OUTBOUND', addressId: '50' },
        { weekday: 1, direction: 'RETURN', addressId: '51' },
        { weekday: 2, direction: 'OUTBOUND', addressId: '50' },
        { weekday: 2, direction: 'RETURN', addressId: '50' },
        { weekday: 3, direction: 'OUTBOUND', addressId: '50' },
        { weekday: 3, direction: 'RETURN', addressId: '51' },
        { weekday: 4, direction: 'OUTBOUND', addressId: '50' },
        { weekday: 4, direction: 'RETURN', addressId: '51' },
        { weekday: 5, direction: 'RETURN', addressId: '51' },
      ],
    });
  });

  it('[RN-24] keeps the weekend and the other destinations of the saved plan', async () => {
    const club = { id: '9', name: 'Club Este' };
    const { api, user } = open({
      passengers: [{ ...ready, ridesReturn: false }],
      addresses: [mum, dad],
      plan: [
        { weekday: 1, direction: 'OUTBOUND', address: mum },
        { weekday: 3, direction: 'OUTBOUND', address: mum, destination: club },
        { weekday: 6, direction: 'OUTBOUND', address: dad },
      ],
    });
    await toPlan(user);
    expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
    // Solo viaja a la ida.
    expect(screen.queryByLabelText('Vuelta (lo dejan)')).not.toBeInTheDocument();
    expect(day('miércoles').getByText('Ese día va a Club Este.')).toBeInTheDocument();
    await user.selectOptions(day('miércoles').getByLabelText('Ida (lo buscan)'), 'Casa de papá');
    await next(user);
    await title('Revisá que esté todo bien');
    expect(planSent(api)).toEqual({
      entries: [
        { weekday: 1, direction: 'OUTBOUND', addressId: '50' },
        { weekday: 3, direction: 'OUTBOUND', addressId: '51', destinationId: '9' },
        { weekday: 6, direction: 'OUTBOUND', addressId: '51' },
      ],
    });

    // «Igual todos los días» usa lo del lunes para toda la semana.
    await user.click(screen.getByRole('button', { name: 'Atrás' }));
    await planTitle('Tomás');
    await user.click(screen.getByRole('radio', { name: 'Sí, igual de lunes a viernes' }));
    expect(screen.getByLabelText('Ida (lo buscan)')).toHaveDisplayValue('Casa de mamá');
    await next(user);
    await title('Revisá que esté todo bien');
    expect(planSent(api)).toEqual({
      entries: WEEK.map((weekday) => ({ weekday, direction: 'OUTBOUND', addressId: '50' })),
    });
  });

  it('[R-09] a plan without any day says what is missing', async () => {
    const { api, user } = open({ passengers: [ready], addresses: [mum, dad] });
    await toPlan(user);
    await user.click(screen.getByRole('radio', { name: 'No' }));
    await next(user);
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí el domicilio de al menos un día.');
    expect(api.to('PUT /passengers/5/weekly-plan')).toEqual([]);
  });

  it('[E-13] [E-12] with siblings waiting, loads all of them and confirms once', async () => {
    const sofia = passenger('6', 'Sofía', 'López');
    const done = passenger('7', 'Mateo', 'López', { status: 'READY' });
    const { api, user } = open({ passengers: [sofia, tomas, done], addresses: [mum] });
    await documentTitle('Tomás');
    expect(screen.getByText('Paso 1 de 6')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Documento'), '51234567');
    await next(user);
    await documentTitle('Sofía');
    expect(screen.getByLabelText('Documento')).toHaveValue('');
    await user.type(screen.getByLabelText('Documento'), '52222222');
    await next(user);
    await addressesTitle();
    await next(user);
    await planTitle('Tomás');
    await next(user);
    await planTitle('Sofía');
    await next(user);
    await title('Revisá que esté todo bien');
    expect(screen.queryByRole('region', { name: 'Mateo López' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar los datos' }));
    expect(await screen.findByText('Tomás y Sofía ya están listos para asignar')).toBeInTheDocument();
    expect(api.to('PUT /passengers/6/document')[0]!.body).toEqual({ documentNumber: '52222222' });
    expect(api.to('PUT /passengers/6/weekly-plan')).toHaveLength(1);
    expect(api.to('POST /families/100/confirm-details')).toHaveLength(1);
  });

  it('[E-13] a ready passenger is changed without confirming the family again', async () => {
    const waiting = passenger('6', 'Sofía', 'López');
    const { api, user } = open({ passengers: [ready, waiting], addresses: [mum] });
    await toPlan(user);
    await next(user);
    await title('Revisá que esté todo bien');
    await user.click(screen.getByRole('button', { name: 'Confirmar los datos' }));
    expect(await screen.findByText('Guardaste los datos de Tomás')).toBeInTheDocument();
    expect(await title('Tomás López')).toBeInTheDocument();
    expect(api.to('POST /families/100/confirm-details')).toEqual([]);
  });

  it('[UX-09] if confirming fails, it says why and can be tried again', async () => {
    const { user } = open({
      passengers: [{ ...tomas, documentNumber: '51234567' }],
      addresses: [mum],
      handlers: {
        'POST /families/100/confirm-details': apiError(409, 'DETAILS_INCOMPLETE', 'Falta el documento de Ana.'),
      },
    });
    await toPlan(user);
    await next(user);
    await title('Revisá que esté todo bien');
    await user.click(screen.getByRole('button', { name: 'Confirmar los datos' }));
    expect(await screen.findByText('Falta el documento de Ana.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar los datos' })).toBeEnabled();
  });

  it('[E-13] [E-05] changing only the short name does not touch what the family asked for', async () => {
    const asked = { ...mum, pendingChange: { id: '70', addressLine: 'Av. Brasil 3150', lat: -34.9, lng: -56.1 } };
    const { api, user } = open({
      passengers: [ready],
      addresses: [asked],
      handlers: { 'PATCH /addresses/50': { body: asked } },
    });
    await documentTitle('Tomás');
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Cambiar Casa de mamá' }));
    const dialog = screen.getByRole('dialog', { name: 'Cambiar el domicilio' });
    expect(within(dialog).getByLabelText('Dirección')).toHaveValue('Av. Brasil 3000');
    await user.clear(within(dialog).getByLabelText('Nombre corto'));
    await user.type(within(dialog).getByLabelText('Nombre corto'), 'Casa');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to('PATCH /addresses/50')[0]!.body).toEqual({ shortName: 'Casa' });

    await user.click(screen.getByRole('button', { name: 'Cambiar Casa de mamá' }));
    await user.type(screen.getByLabelText('Dirección'), ' apto 2');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to('PATCH /addresses/50')[1]!.body).toEqual({
      shortName: 'Casa de mamá',
      location: { addressLine: 'Av. Brasil 3000 apto 2', lat: -34.9, lng: -56.14 },
    });
  });

  it('[E-13] an address needs its place and its short name', async () => {
    const { api, user } = open({ passengers: [{ ...tomas, documentNumber: '51234567' }] });
    await documentTitle('Tomás');
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Agregar un domicilio' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(within(dialog).getByText('Elegí el lugar en el mapa.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Dirección')).toBeInvalid();
    expect(within(dialog).getByLabelText('Nombre corto')).toBeInvalid();
    expect(api.to('POST /families/100/addresses')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('[E-05] [UX-07] removes an address after asking, and explains why one in use cannot go', async () => {
    const { api, state, user } = open({
      passengers: [ready],
      addresses: [mum, dad],
      handlers: {
        'DELETE /addresses/50': apiError(409, 'ADDRESS_IN_USE', 'Ese domicilio está en uso.'),
        'DELETE /addresses/51': () => {
          state.addresses = [mum];
          return { status: 204 };
        },
      },
    });
    await documentTitle('Tomás');
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Quitar Casa de mamá' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText('Ese domicilio está en uso.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await user.click(screen.getByRole('button', { name: 'Quitar Casa de papá' }));
    const dialog = screen.getByRole('dialog', { name: '¿Quitar Casa de papá?' });
    expect(api.to('DELETE /addresses/51')).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    await waitFor(() => expect(screen.queryByText('Casa de papá')).not.toBeInTheDocument());
    expect(screen.getByText('Casa de mamá')).toBeInTheDocument();
  });

  it('[UX-09] what cannot be loaded can be retried', async () => {
    const failure = apiError(500, 'INTERNAL', 'Probá de nuevo en un rato.');
    const { api, user } = open({
      passengers: [ready],
      addresses: [mum],
      handlers: { 'GET /families/100': failure, 'GET /passengers/5/weekly-plan': failure },
    });
    const retry = async () => user.click(await screen.findByRole('button', { name: 'Probar de nuevo' }));
    await screen.findByText('Probá de nuevo en un rato.');
    api.handlers['GET /families/100'] = {
      body: { id: '100', name: 'Familia López', passengers: [], addresses: [mum] },
    };
    await retry();
    await documentTitle('Tomás');
    await next(user);
    await addressesTitle();
    await next(user);
    await screen.findByText('Probá de nuevo en un rato.');
    api.handlers['GET /passengers/5/weekly-plan'] = { body: { entries: [] } };
    await retry();
    expect(await planTitle('Tomás')).toBeInTheDocument();
  });

  it('[E-16] a deactivated passenger cannot be loaded', async () => {
    open({ passengers: [{ ...ready, status: 'INACTIVE', deactivatedAt: '2026-12-18T15:00:00.000Z' }] });
    expect(await screen.findByText('Está dado de baja. Reactivalo para cargar sus datos.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Documento')).not.toBeInTheDocument();
  });
});
