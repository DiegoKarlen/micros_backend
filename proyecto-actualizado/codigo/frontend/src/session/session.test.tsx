import { act, screen, waitFor, within } from '@testing-library/react';
import { getTokens, setTokens } from '../api/tokens';
import { apiError, company, companyDetail, fakeApi, list, me, openApp, tokensFor, vehicle } from '../test/app';

const acme = company('1', 'Transporte Sol');
const luna = company('2', 'Transporte Luna');
const expired = apiError(401, 'TOKEN_EXPIRED', 'Venció');

describe('login', () => {
  const fill = async (user: ReturnType<typeof openApp>, email: string, password: string) => {
    if (email) await user.type(await screen.findByLabelText('Email'), email);
    if (password) await user.type(screen.getByLabelText('Contraseña'), password);
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
  };

  it('[A-05] signs in and goes to the page the person wanted', async () => {
    const api = fakeApi({
      'POST /auth/login': { body: { tokens: tokensFor('1'), me: me([acme]) } },
      'GET /destinations': list([]),
    });
    const user = openApp('/destinations');
    await fill(user, 'Laura@Ejemplo.local', 'secreta123');

    expect(await screen.findByRole('heading', { level: 1, name: 'Destinos' })).toBeInTheDocument();
    expect(screen.getByText('Transporte Sol')).toBeInTheDocument();
    expect(api.to('POST /auth/login')[0]).toMatchObject({
      body: { email: 'laura@ejemplo.local', password: 'secreta123' },
      token: undefined,
    });
    expect(getTokens()).toEqual(tokensFor('1'));
  });

  it('[A-05] [UX-09] says what to fix before sending, and focuses the first field', async () => {
    const api = fakeApi({});
    const user = openApp('/login');
    await fill(user, 'laura', '');

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAccessibleDescription('Revisá el email: no parece válido.');
    expect(screen.getByLabelText('Contraseña')).toHaveAccessibleDescription('Escribí tu contraseña.');
    await waitFor(() => expect(email).toHaveFocus());
    expect(api.calls).toEqual([]);
  });

  it.each([
    ['A-05', 401, 'INVALID_CREDENTIALS', 'El email o la contraseña no son correctos.'],
    ['A-07', 429, 'LOGIN_BLOCKED', 'Probaste muchas veces. Esperá 15 minutos.'],
  ])('[%s] shows the message of the API and stays in the form (%i)', async (_code, status, code, message) => {
    fakeApi({ 'POST /auth/login': apiError(status, code, message) });
    const user = openApp('/login');
    await fill(user, 'laura@ejemplo.local', 'equivocada');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('Email')).toHaveValue('laura@ejemplo.local');
    expect(getTokens()).toBeNull();
  });

  it('[UX-09] explains a connection failure and an answer that is not from the API', async () => {
    const api = fakeApi({
      'POST /auth/login': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const user = openApp('/login');
    await fill(user, 'laura@ejemplo.local', 'secreta123');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos conectarnos. Revisá tu conexión a internet y probá de nuevo.',
    );

    api.handlers['POST /auth/login'] = { status: 502, body: 'Bad gateway' };
    await user.click(screen.getByRole('button', { name: 'Ingresar' }));
    expect(await screen.findByText('Algo falló de nuestro lado. Probá de nuevo en unos minutos.')).toBeInTheDocument();
  });

  it('[UX-03] shows the password on request', async () => {
    fakeApi({});
    const user = openApp('/login');
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'password');
    await user.click(screen.getByLabelText('Mostrar la contraseña'));
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('type', 'text');
  });
});

describe('active company', () => {
  it('[A-04] with several companies and none chosen, asks, and then opens the wanted page', async () => {
    const api = fakeApi({
      'GET /me': { body: me([acme, luna, company('3', 'Transporte Viejo', { status: 'SUSPENDED' })]) },
      'POST /auth/active-company': {
        body: { tokens: tokensFor('2', 2), me: me([acme, luna]), company: companyDetail('2', 'Transporte Luna') },
      },
      'GET /vehicles': list([vehicle('5', 'SBA 1234')]),
    });
    const user = openApp('/', tokensFor(null));

    expect(await screen.findByRole('heading', { name: '¿Con cuál seguís?' })).toBeInTheDocument();
    const old = screen.getByRole('button', { name: /Transporte Viejo/ });
    expect(old).toBeDisabled();
    expect(old).toHaveTextContent('No disponible por ahora');

    await user.click(screen.getByRole('button', { name: /Transporte Luna/ }));
    expect(await screen.findByText('SBA 1234')).toBeInTheDocument();
    expect(screen.getByText('Transporte Luna')).toBeInTheDocument();
    expect(api.to('POST /auth/active-company')[0]!.body).toEqual({ companyId: '2' });
    expect(api.to('GET /vehicles')[0]!.token).toBe(tokensFor('2', 2).accessToken);
  });

  it('[A-04] [RN-08] changing the company shows only the data of the new one', async () => {
    const api = fakeApi({
      'GET /me': { body: me([acme, luna]) },
      'GET /vehicles': ({ token }) =>
        list([token === tokensFor('1').accessToken ? vehicle('5', 'SOL 1111') : vehicle('6', 'LUN 2222')]),
      'POST /auth/active-company': {
        body: { tokens: tokensFor('2', 2), me: me([acme, luna]), company: companyDetail('2', 'Transporte Luna') },
      },
    });
    const user = openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByText('SOL 1111')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Cambiar de empresa' }));
    expect(screen.getByRole('button', { name: /Transporte Sol/ })).toHaveAttribute('aria-current', 'true');
    await user.click(screen.getByRole('button', { name: /Transporte Luna/ }));

    expect(await screen.findByText('LUN 2222')).toBeInTheDocument();
    expect(screen.queryByText('SOL 1111')).not.toBeInTheDocument();
    expect(api.to('POST /auth/active-company')).toHaveLength(1);
  });

  it('[A-04] choosing the current company goes back without asking the API', async () => {
    const api = fakeApi({ 'GET /me': { body: me([acme, luna]) }, 'GET /vehicles': list([vehicle('5', 'SOL 1111')]) });
    const user = openApp('/choose-company', tokensFor('1'));
    await user.click(await screen.findByRole('button', { name: /Transporte Sol/ }));
    expect(await screen.findByText('SOL 1111')).toBeInTheDocument();
    expect(api.to('POST /auth/active-company')).toEqual([]);
  });

  it('[A-04] [UX-09] a company that stopped being available is explained in place', async () => {
    fakeApi({
      'GET /me': { body: me([acme, luna]) },
      'POST /auth/active-company': apiError(404, 'COMPANY_UNAVAILABLE', 'Esa empresa no está disponible.'),
    });
    const user = openApp('/', tokensFor(null));
    await user.click(await screen.findByRole('button', { name: /Transporte Luna/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esa empresa no está disponible.');
    expect(screen.getByRole('button', { name: /Transporte Sol/ })).toBeEnabled();
  });

  it('[A-04] uses the company of the token, not the last one chosen on another device', async () => {
    fakeApi({ 'GET /me': { body: me([acme, luna], { activeCompanyId: '2' }) }, 'GET /vehicles': list([]) });
    openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByText('Transporte Sol')).toBeInTheDocument();
  });
});

describe('who can use the web', () => {
  it.each([
    [
      'a driver',
      me([company('1', 'Transporte Sol', { roles: ['DRIVER'] })]),
      '1',
      'Los conductores y las familias usan la app del celular. Si tendrías que administrar Transporte Sol, pedile a otro administrador que te sume.',
    ],
    [
      'someone without a company',
      me([]),
      null,
      'Tu cuenta todavía no está en ninguna empresa. Si te invitaron, abrí el link que te mandaron.',
    ],
    [
      'the system administrator',
      me([], { isSystemAdmin: true }),
      null,
      'Las pantallas para administrar el sistema todavía no están listas.',
    ],
  ])('[RNF-01] [A-11] tells %s where to go', async (_who, mine, companyId, text) => {
    const api = fakeApi({ 'GET /me': { body: mine } });
    openApp('/vehicles', tokensFor(companyId));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salir' })).toBeInTheDocument();
    expect(api.to('GET /vehicles')).toEqual([]);
  });

  it('[UX-09] an unknown address offers the way back', async () => {
    fakeApi({});
    openApp('/nada');
    expect(screen.getByRole('heading', { name: 'No encontramos esta página' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir al inicio' })).toHaveAttribute('href', '/');
  });
});

describe('session', () => {
  it('[A-06] renews an expired session once for all the requests and repeats them', async () => {
    const fresh = tokensFor('1', 2);
    const guarded =
      (reply: ReturnType<typeof list>) =>
      ({ token }: { token?: string }) =>
        token === fresh.accessToken ? reply : expired;
    const api = fakeApi({
      'GET /me': { body: me([acme]) },
      'POST /auth/refresh': { body: fresh },
      'GET /vehicles': guarded(list([vehicle('5', 'SBA 1234')])),
      'GET /members': guarded(list([])),
    });
    const user = openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByText('SBA 1234')).toBeInTheDocument();
    expect(api.to('POST /auth/refresh')).toMatchObject([{ body: { refreshToken: 'refresh-1' }, token: undefined }]);
    expect(getTokens()).toEqual(fresh);

    await user.click(screen.getByRole('button', { name: 'Agregar camioneta' }));
    expect(api.to('POST /auth/refresh')).toHaveLength(1);
  });

  it('[A-06] requests that expire together share one renewal', async () => {
    const fresh = tokensFor('1', 2);
    const { request } = await import('../api/client');
    const reply = ({ token }: { token?: string }) => (token === fresh.accessToken ? { status: 204 } : expired);
    const api = fakeApi({ 'POST /auth/refresh': { body: fresh }, 'GET /a': reply, 'GET /b': reply });
    setTokens(tokensFor('1'));
    await Promise.all([request('GET', '/a'), request('GET', '/b')]);
    expect(api.to('POST /auth/refresh')).toHaveLength(1);
    expect(api.to('GET /b').map((call) => call.token)).toEqual([tokensFor('1').accessToken, fresh.accessToken]);
  });

  it('[A-06] uses the session another tab already renewed', async () => {
    const fresh = tokensFor('1', 2);
    const api = fakeApi({
      'GET /me': { body: me([acme]) },
      'GET /vehicles': ({ token }) => {
        if (token === fresh.accessToken) return list([vehicle('5', 'SBA 1234')]);
        localStorage.setItem('micros.session', JSON.stringify(fresh));
        return expired;
      },
    });
    openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByText('SBA 1234')).toBeInTheDocument();
    expect(api.to('POST /auth/refresh')).toEqual([]);
  });

  it('[A-06] a session that cannot be renewed goes back to the login', async () => {
    fakeApi({
      'GET /me': expired,
      'POST /auth/refresh': apiError(401, 'TOKEN_REUSED', 'Entrá de nuevo.'),
    });
    openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(getTokens()).toBeNull();
  });

  it('[A-06] a session closed elsewhere goes back to the login without renewing', async () => {
    const api = fakeApi({ 'GET /me': apiError(401, 'UNAUTHENTICATED', 'Entrá de nuevo.') });
    openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(api.to('POST /auth/refresh')).toEqual([]);
    expect(getTokens()).toBeNull();
  });

  it('[A-06] [UX-09] without connection keeps the session and lets the person try again', async () => {
    const api = fakeApi({
      'GET /me': expired,
      'POST /auth/refresh': () => {
        throw new TypeError('Failed to fetch');
      },
      'GET /vehicles': list([vehicle('5', 'SBA 1234')]),
    });
    const user = openApp('/vehicles', tokensFor('1'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos conectarnos.');
    expect(getTokens()).toEqual(tokensFor('1'));

    api.handlers['GET /me'] = { body: me([acme]) };
    await user.click(screen.getByRole('button', { name: 'Probar de nuevo' }));
    expect(await screen.findByText('SBA 1234')).toBeInTheDocument();
  });

  it('[A-04] [RN-08] never repeats in another company a change that was made for the first one', async () => {
    const other = tokensFor('2', 2);
    const { request } = await import('../api/client');
    const api = fakeApi({ 'POST /auth/refresh': { body: other }, 'POST /vehicles': expired });
    setTokens(tokensFor('1'));
    await expect(request('POST', '/vehicles', { body: {} })).rejects.toMatchObject({
      code: 'COMPANY_CHANGED',
      message:
        'Cambiaste de empresa en otro dispositivo, así que no guardamos esto. Fijate en qué empresa estás y probá de nuevo.',
    });
    expect(api.to('POST /vehicles')).toHaveLength(1);
  });

  it('[A-06] logs out after confirming, even if the API does not answer', async () => {
    const api = fakeApi({
      'GET /me': { body: me([acme]) },
      'GET /vehicles': list([]),
      'POST /auth/logout': { status: 500 },
    });
    const user = openApp('/vehicles', tokensFor('1'));
    await user.click(await screen.findByRole('button', { name: 'Salir' }));
    const dialog = screen.getByRole('dialog', { name: '¿Querés salir?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(getTokens()).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Salir' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Salir' }));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(api.to('POST /auth/logout')[0]!.token).toBe(tokensFor('1').accessToken);
    expect(getTokens()).toBeNull();
  });

  it('[A-06] logging out in another tab closes this one too', async () => {
    fakeApi({ 'GET /me': { body: me([acme]) }, 'GET /vehicles': list([vehicle('5', 'SBA 1234')]) });
    openApp('/vehicles', tokensFor('1'));
    await screen.findByText('SBA 1234');
    localStorage.clear();
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'micros.session' })));
    expect(await screen.findByRole('heading', { name: 'Ingresar' })).toBeInTheDocument();
    expect(screen.queryByText('SBA 1234')).not.toBeInTheDocument();
  });

  it('[A-06] ignores a saved session that is broken', () => {
    fakeApi({});
    localStorage.setItem('micros.session', '{oops');
    expect(getTokens()).toBeNull();
    localStorage.setItem('micros.session', '{"accessToken":1}');
    expect(getTokens()).toBeNull();
  });
});

describe('recover the password', () => {
  it('[A-08] asks for the link and answers the same whether or not the account exists', async () => {
    const api = fakeApi({ 'POST /auth/forgot-password': { status: 204 } });
    const user = openApp('/login');
    await user.click(screen.getByRole('link', { name: 'Me olvidé la contraseña' }));
    await user.type(screen.getByLabelText('Email'), 'ana@ejemplo.local');
    await user.click(screen.getByRole('button', { name: 'Mandame el link' }));
    expect(await screen.findByRole('heading', { name: 'Revisá tu email' })).toBeInTheDocument();
    expect(screen.getByText(/^Si ana@ejemplo.local tiene una cuenta, te llega un link/)).toBeInTheDocument();
    expect(api.calls).toMatchObject([{ path: '/auth/forgot-password', body: { email: 'ana@ejemplo.local' } }]);
  });

  it('[A-08] saves the new password with the token of the link and closes the session here', async () => {
    const api = fakeApi({ 'POST /auth/reset-password': { status: 204 } });
    const user = openApp('/reset-password?token=abc', tokensFor('1'));
    await user.type(screen.getByLabelText('Contraseña nueva'), 'corta');
    await user.click(screen.getByRole('button', { name: 'Guardar la contraseña' }));
    expect(screen.getByLabelText('Contraseña nueva')).toHaveAccessibleDescription(
      'La contraseña tiene que tener al menos 8 caracteres.',
    );

    await user.type(screen.getByLabelText('Contraseña nueva'), '-y-larga');
    await user.click(screen.getByRole('button', { name: 'Guardar la contraseña' }));
    expect(await screen.findByRole('heading', { name: 'Listo, ya la cambiaste' })).toBeInTheDocument();
    expect(api.to('POST /auth/reset-password').map((call) => call.body)).toEqual([
      { token: 'abc', password: 'corta-y-larga' },
    ]);
    expect(getTokens()).toBeNull();
  });

  it('[A-08] [UX-09] an expired or incomplete link offers another one', async () => {
    fakeApi({ 'POST /auth/reset-password': apiError(400, 'RESET_LINK_INVALID', 'El link venció o ya se usó.') });
    const user = openApp('/reset-password?token=abc');
    await user.type(screen.getByLabelText('Contraseña nueva'), 'secreta123');
    await user.click(screen.getByRole('button', { name: 'Guardar la contraseña' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El link venció o ya se usó.');
    expect(screen.getByRole('link', { name: 'Pedir otro link' })).toHaveAttribute('href', '/forgot-password');
  });

  it('[A-08] a link without its token says so', () => {
    fakeApi({});
    openApp('/reset-password');
    expect(screen.getByRole('alert')).toHaveTextContent('A este link le falta una parte.');
    expect(screen.queryByLabelText('Contraseña nueva')).not.toBeInTheDocument();
  });
});
