import { act, screen, waitFor, within } from '@testing-library/react';
import { setTokens } from '../../api/tokens';
import { apiError, company, companyDetail, fakeApi, me, openApp, tokensFor } from '../../test/app';

const sol = companyDetail('1', 'Transporte Sol');
const open = (handlers: Parameters<typeof fakeApi>[0] = {}) => {
  const api = fakeApi({
    'GET /me': { body: me([company('1', 'Transporte Sol')]) },
    'GET /companies/current': { body: sol },
    ...handlers,
  });
  return { api, user: openApp('/company', tokensFor('1')) };
};
const options = (label = 'Zona horaria') =>
  within(screen.getByLabelText(label))
    .getAllByRole('option')
    .map((option) => option.textContent);
const BRAZIL = [
  'Araguaina',
  'Bahia',
  'Belem',
  'Boa Vista',
  'Campo Grande',
  'Cuiaba',
  'Eirunepe',
  'Fortaleza',
  'Maceio',
  'Manaus',
  'Noronha',
  'Porto Velho',
  'Recife',
  'Rio Branco',
  'Santarem',
  'Sao Paulo',
];

describe('company data', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('[E-01] shows name, contact, country and time zone, and is in the menu', async () => {
    open();
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Transporte Sol');
    expect(screen.getByRole('heading', { level: 1, name: 'Tu empresa' })).toBeInTheDocument();
    expect(screen.getByLabelText('Contacto')).toHaveValue('Laura Gómez');
    expect(screen.getByLabelText('Teléfono')).toHaveValue('+598 99 000 002');
    expect(screen.getByLabelText('Email')).toHaveValue('laura@ejemplo.local');
    expect(screen.getByLabelText('País')).toHaveDisplayValue('Uruguay');
    expect(screen.getByLabelText('Zona horaria')).toHaveDisplayValue('Montevideo');
    expect(screen.getByLabelText('Zona horaria')).toHaveAccessibleDescription(
      'Cambiar la zona horaria cambia desde ese momento qué es “hoy” y los horarios.',
    );
    expect(screen.getByRole('link', { name: 'Datos de la empresa' })).toHaveAttribute('aria-current', 'page');
  });

  it('[E-01] saves only what changed, and the menu shows the new name', async () => {
    let name = 'Transporte Sol';
    const { api, user } = open({
      'GET /me': () => ({ body: me([company('1', name)]) }),
      'PATCH /companies/current': () => {
        name = 'Transporte Sol y Luna';
        return { body: { ...sol, name, contactEmail: 'nuevo@ejemplo.local' } };
      },
    });
    const save = await screen.findByRole('button', { name: 'Guardar' });
    await user.type(screen.getByLabelText('Nombre'), ' y Luna ');
    await user.clear(screen.getByLabelText('Email'));
    await user.type(screen.getByLabelText('Email'), 'Nuevo@Ejemplo.local');
    await user.click(save);

    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current').map((call) => call.body)).toEqual([
      { name: 'Transporte Sol y Luna', contactEmail: 'nuevo@ejemplo.local' },
    ]);
    // Queda lo que guardó la API, en el formulario y en el menú.
    expect(screen.getByLabelText('Nombre')).toHaveValue('Transporte Sol y Luna');
    expect(screen.getByLabelText('Email')).toHaveValue('nuevo@ejemplo.local');
    expect(await screen.findByText('Transporte Sol y Luna')).toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('[E-01] has nothing to save until something really changes', async () => {
    const { api, user } = open();
    const save = await screen.findByRole('button', { name: 'Guardar' });
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Contacto'), ' ');
    expect(save).toBeDisabled();
    await user.type(screen.getByLabelText('Contacto'), 'P');
    expect(save).toBeEnabled();
    await user.type(screen.getByLabelText('Contacto'), '{Backspace}{Enter}');
    expect(save).toBeDisabled();
    expect(api.to('PATCH /companies/current')).toEqual([]);
  });

  it('[E-01] offers the time zones of the country, once each, and saves the chosen one', async () => {
    const brazil = { ...sol, country: 'BR', timeZone: 'America/Sao_Paulo' };
    const { api, user } = open({
      'GET /companies/current': { body: brazil },
      'PATCH /companies/current': { body: { ...brazil, timeZone: 'America/Manaus' } },
    });
    expect(await screen.findByLabelText('País')).toHaveDisplayValue('Brasil');
    expect(options()).toEqual(BRAZIL);
    await user.selectOptions(screen.getByLabelText('Zona horaria'), 'Manaus');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current')[0]!.body).toEqual({ timeZone: 'America/Manaus' });
    expect(screen.getByLabelText('Zona horaria')).toHaveValue('America/Manaus');
  });

  it('[E-01] with a single time zone in the country, that is the only option', async () => {
    open();
    await screen.findByLabelText('Zona horaria');
    expect(options()).toEqual(['Montevideo']);
  });

  it('[E-01] keeps the saved time zone, by its saved name, even when it is not one of the country', async () => {
    const { api } = open({
      'GET /companies/current': { body: { ...sol, country: 'AR', timeZone: 'America/Argentina/Buenos_Aires' } },
    });
    expect(await screen.findByLabelText('Zona horaria')).toHaveValue('America/Argentina/Buenos_Aires');
    expect(options().filter((city) => city === 'Buenos Aires')).toEqual(['Buenos Aires']);

    api.handlers['GET /companies/current'] = { body: { ...sol, timeZone: 'Europe/Madrid' } };
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(options()).toEqual(['Madrid', 'Montevideo']));
  });

  it('[E-01] lists the countries by their name in Spanish', async () => {
    open();
    await screen.findByLabelText('País');
    expect(options('País').slice(0, 3)).toEqual(['Afganistán', 'Albania', 'Alemania']);
    expect(options('País')).toEqual(expect.arrayContaining(['Argentina', 'Brasil', 'España', 'Uruguay']));
  });

  it('[E-01] [D-49] a new country with several time zones lets the person choose, and sends both', async () => {
    const argentina = { ...sol, country: 'AR', timeZone: 'America/Cordoba' };
    const { api, user } = open({ 'PATCH /companies/current': { body: argentina } });
    await user.selectOptions(await screen.findByLabelText('País'), 'Argentina');
    expect(screen.getByLabelText('Zona horaria')).toHaveDisplayValue('Elegí la zona horaria');
    expect(options()).toEqual([
      'Elegí la zona horaria',
      'Buenos Aires',
      'Catamarca',
      'Cordoba',
      'Jujuy',
      'La Rioja',
      'Mendoza',
      'Rio Gallegos',
      'Salta',
      'San Juan',
      'San Luis',
      'Tucuman',
      'Ushuaia',
    ]);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(screen.getByLabelText('Zona horaria')).toHaveAccessibleDescription(
      'Elegí la zona horaria de la lista. Cambiar la zona horaria cambia desde ese momento qué es “hoy” y los horarios.',
    );
    expect(api.to('PATCH /companies/current')).toEqual([]);

    await user.selectOptions(screen.getByLabelText('Zona horaria'), 'Cordoba');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current').map((call) => call.body)).toEqual([
      { country: 'AR', timeZone: 'America/Cordoba' },
    ]);
    expect(screen.getByLabelText('País')).toHaveDisplayValue('Argentina');
    expect(screen.getByLabelText('Zona horaria')).toHaveDisplayValue('Cordoba');
  });

  it('[E-01] [D-49] a new country with a single time zone fills it in', async () => {
    const brazil = { ...sol, country: 'BR', timeZone: 'America/Sao_Paulo' };
    const { api, user } = open({
      'GET /companies/current': { body: brazil },
      'PATCH /companies/current': { body: sol },
    });
    await user.selectOptions(await screen.findByLabelText('País'), 'Uruguay');
    expect(screen.getByLabelText('Zona horaria')).toHaveDisplayValue('Montevideo');
    expect(options()).toEqual(['Montevideo']);
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current')[0]!.body).toEqual({ country: 'UY', timeZone: 'America/Montevideo' });
  });

  it('[E-01] [D-49] going back to the saved country brings back its time zone, with nothing to save', async () => {
    const { api, user } = open();
    const country = await screen.findByLabelText('País');
    await user.selectOptions(country, 'Brasil');
    expect(options()).toEqual(['Elegí la zona horaria', ...BRAZIL]);
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
    await user.selectOptions(country, 'Uruguay');
    expect(screen.getByLabelText('Zona horaria')).toHaveDisplayValue('Montevideo');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    expect(api.to('PATCH /companies/current')).toEqual([]);
  });

  it('[E-01] [D-49] a saved country that is not in the list is shown by its code, and a new one sends the zone too', async () => {
    const { api, user } = open({
      'GET /companies/current': { body: { ...sol, country: 'XX' } },
      'PATCH /companies/current': { body: sol },
    });
    expect(await screen.findByLabelText('País')).toHaveDisplayValue('XX');
    expect(options('País')[0]).toBe('XX');
    expect(options()).toEqual(['Montevideo']);
    // La zona no cambia, pero va igual: la API la revisa contra el país nuevo.
    await user.selectOptions(screen.getByLabelText('País'), 'Uruguay');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current')[0]!.body).toEqual({ country: 'UY', timeZone: 'America/Montevideo' });
  });

  it('[UX-09] shows on the time zone that it is not of the country, when the API says so', async () => {
    const { user } = open({
      'PATCH /companies/current': apiError(400, 'VALIDATION_ERROR', 'Revisá los datos.', {
        timeZone: 'Elegí una zona horaria de ese país.',
      }),
    });
    await user.selectOptions(await screen.findByLabelText('País'), 'Brasil');
    await user.selectOptions(screen.getByLabelText('Zona horaria'), 'Recife');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisá los datos.');
    expect(screen.getByLabelText('Zona horaria')).toHaveAccessibleDescription(
      'Elegí una zona horaria de ese país. Cambiar la zona horaria cambia desde ese momento qué es “hoy” y los horarios.',
    );
    expect(screen.getByLabelText('País')).toHaveDisplayValue('Brasil');
  });

  it('[E-01] [UX-09] says what to fix in each field and focuses the first one', async () => {
    const { api, user } = open();
    const name = await screen.findByLabelText('Nombre');
    await user.clear(name);
    await user.clear(screen.getByLabelText('Contacto'));
    await user.clear(screen.getByLabelText('Teléfono'));
    await user.type(screen.getByLabelText('Teléfono'), '12');
    await user.type(screen.getByLabelText('Email'), '@');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(name).toHaveAccessibleDescription('Escribí el nombre de la empresa.');
    expect(screen.getByLabelText('Contacto')).toHaveAccessibleDescription(
      'Escribí el nombre del contacto de la empresa.',
    );
    expect(screen.getByLabelText('Teléfono')).toHaveAccessibleDescription(
      'Revisá el teléfono: solo números, espacios y el + del país.',
    );
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'Revisá el email del contacto: no parece válido.',
    );
    await waitFor(() => expect(name).toHaveFocus());
    expect(api.to('PATCH /companies/current')).toEqual([]);
  });

  it('[UX-09] explains an error of the API in the form, without losing what was typed', async () => {
    const { user } = open({
      'PATCH /companies/current': apiError(400, 'VALIDATION_ERROR', 'Revisá los datos.', {
        contactPhone: 'Ese teléfono no existe.',
      }),
    });
    const phone = await screen.findByLabelText('Teléfono');
    await user.clear(phone);
    await user.type(phone, '099 111 222{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisá los datos.');
    expect(phone).toHaveAccessibleDescription('Ese teléfono no existe.');
    expect(phone).toHaveValue('099 111 222');
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('[UX-09] data that does not load can be asked again', async () => {
    const { api, user } = open({
      'GET /companies/current': apiError(500, 'INTERNAL', 'Algo falló. Probá de nuevo.'),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Algo falló. Probá de nuevo.');
    api.handlers['GET /companies/current'] = { body: sol };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByLabelText('Nombre')).toHaveValue('Transporte Sol');
  });

  it('[A-04] when the active company changes, asks for the other one and drops what was typed', async () => {
    const { api, user } = open({
      'GET /me': { body: me([company('1', 'Transporte Sol'), company('2', 'Transporte Luna')]) },
      'GET /companies/current': ({ token }) => ({
        body: token === tokensFor('2', 2).accessToken ? companyDetail('2', 'Transporte Luna') : sol,
      }),
    });
    await user.type(await screen.findByLabelText('Nombre'), ' editado');
    act(() => setTokens(tokensFor('2', 2)));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Transporte Luna'));
    expect(api.to('GET /companies/current')).toHaveLength(2);
  });

  it('[UX-04] is filled in and saved with the keyboard only', async () => {
    const { api, user } = open({ 'PATCH /companies/current': { body: { ...sol, contactName: 'Ana' } } });
    const name = await screen.findByLabelText('Nombre');
    act(() => name.focus());
    await user.tab();
    expect(screen.getByLabelText('Contacto')).toHaveFocus();
    await user.keyboard('Ana');
    for (const label of ['Teléfono', 'Email', 'País', 'Zona horaria']) {
      await user.tab();
      expect(screen.getByLabelText(label)).toHaveFocus();
    }
    await user.tab();
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Guardaste los datos de la empresa')).toBeInTheDocument();
    expect(api.to('PATCH /companies/current')[0]!.body).toEqual({ contactName: 'Ana' });
  });
});
