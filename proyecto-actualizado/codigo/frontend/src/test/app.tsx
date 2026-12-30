import type {
  Address,
  Destination,
  Invitation,
  InvitationLinkResponse,
  MeResponse,
  MyCompany,
  Passenger,
  PassengerDetail,
  Route,
  RouteDetail,
  Vehicle,
} from '@micros/shared';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { App } from '../App';
import { setTokens } from '../api/tokens';

/** Un pedido que hizo la web. */
export type Call = { method: string; path: string; query: Record<string, string>; body: unknown; token?: string };
type Reply = { status?: number; body?: unknown };
type Handler = Reply | ((call: Call) => Reply | Promise<Reply>);

/**
 * La API de mentira, en el borde de la red: todo lo demás (sesión, pantallas, mapa) es lo real.
 * Cada clave es `MÉTODO /ruta`. Un pedido que el test no preparó lo hace fallar.
 */
export function fakeApi(handlers: Record<string, Handler>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      query: Object.fromEntries(url.searchParams),
      body: init.body ? JSON.parse(init.body as string) : undefined,
      token: headers.get('Authorization')?.replace('Bearer ', ''),
    };
    calls.push(call);
    const handler = handlers[`${call.method} ${call.path}`];
    if (!handler) throw new Error(`Unexpected request: ${call.method} ${call.path}`);
    const { status = 200, body } = typeof handler === 'function' ? await handler(call) : handler;
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  return {
    handlers,
    calls,
    /** Los pedidos a una ruta, en orden. */
    to: (route: string) => calls.filter((call) => `${call.method} ${call.path}` === route),
  };
}

export const apiError = (status: number, code: string, message: string, fields?: Record<string, string>): Reply => ({
  status,
  body: { error: { code, message, fields } },
});

/** Tokens como los de la API: la empresa activa viaja adentro (A-04). `n` los distingue. */
export function tokensFor(companyId: string | null, n = 1, userId = '7') {
  const payload = btoa(JSON.stringify({ sub: userId, cid: companyId, n })).replace(/=+$/, '');
  return { accessToken: `head.${payload}.sign`, refreshToken: `refresh-${n}`, accessTokenExpiresIn: 900 };
}

export const company = (id: string, name: string, extra: Partial<MyCompany> = {}): MyCompany => ({
  id,
  name,
  status: 'ACTIVE',
  roles: ['ADMIN'],
  timeZone: 'America/Montevideo',
  ...extra,
});

export const companyDetail = (id: string, name: string) => ({
  id,
  name,
  country: 'UY',
  timeZone: 'America/Montevideo',
  taxId: null,
  contactName: 'Laura Gómez',
  contactPhone: '+598 99 000 002',
  contactEmail: 'laura@ejemplo.local',
  status: 'ACTIVE',
  trialEndsOn: null,
  billingDay: 10,
  createdAt: '2026-12-01T12:00:00.000Z',
});

export const me = (companies: MyCompany[], extra: Partial<MeResponse> = {}): MeResponse => ({
  id: '7',
  email: 'laura@ejemplo.local',
  firstName: 'Laura',
  lastName: 'Gómez',
  phone: '+598 99 000 002',
  isSystemAdmin: false,
  hasPassword: true,
  activeCompanyId: companies[0]?.id ?? null,
  companies,
  ...extra,
});

export const vehicle = (id: string, licensePlate: string, extra: Partial<Vehicle> = {}): Vehicle => ({
  id,
  licensePlate,
  seats: 12,
  regularDriver: null,
  active: true,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

export const destination = (id: string, name: string, extra: Partial<Destination> = {}): Destination => ({
  id,
  name,
  addressLine: 'Av. Italia 3000, Montevideo',
  lat: -34.88,
  lng: -56.13,
  active: true,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

/** Esperando a la familia, salvo que se diga otra cosa. */
export const passenger = (
  id: string,
  firstName: string,
  lastName: string,
  extra: Partial<Passenger> = {},
): Passenger => ({
  id,
  familyId: '100',
  firstName,
  lastName,
  status: 'WAITING_FOR_FAMILY',
  destination: { id: '8', name: 'Colegio Sur' },
  ridesOutbound: true,
  ridesReturn: true,
  documentNumber: null,
  deactivatedAt: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

/** La ficha, sin domicilios, familia ni invitaciones, salvo los que se pasen. */
export const passengerDetail = (data: Passenger, extra: Partial<PassengerDetail> = {}): PassengerDetail => ({
  ...data,
  addresses: [],
  familyMembers: [],
  invitations: [],
  ...extra,
});

export const address = (id: string, shortName: string, extra: Partial<Address> = {}): Address => ({
  id,
  familyId: '100',
  shortName,
  addressLine: 'Av. Brasil 3000',
  lat: -34.9,
  lng: -56.14,
  status: 'ACCEPTED',
  pendingChange: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

/** Una invitación de Laura Gómez como responsable, pendiente. */
export const invitation = (id: string, extra: Partial<Invitation> = {}): Invitation => ({
  id,
  role: 'GUARDIAN',
  name: 'Laura Gómez',
  mobilePhone: '+598 99 123 456',
  email: null,
  passenger: { id: '5', firstName: 'Tomás', lastName: 'López' },
  invitedBy: { id: '7', firstName: 'Laura', lastName: 'Gómez' },
  status: 'PENDING',
  expiresAt: '2026-12-25T15:00:00.000Z',
  usedAt: null,
  canceledAt: null,
  createdAt: '2026-12-18T15:00:00.000Z',
  ...extra,
});

export const invitationLink = (sent: Invitation): InvitationLinkResponse => ({
  invitation: sent,
  link: 'https://micros.test/invitation?token=abc',
  whatsappText: `Hola, ${sent.name}.\nhttps://micros.test/invitation?token=abc`,
});

export const driver = (userId: string, firstName: string, lastName: string) => ({
  id: `m${userId}`,
  userId,
  firstName,
  lastName,
  email: null,
  phone: '+598 99 000 003',
  role: 'DRIVER',
  status: 'ACTIVE',
  deactivatedAt: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  routes: [],
});

/** Una ida activa de lunes a viernes a las 7:00, con SBA 1234 (12 lugares) y Juan Pérez. */
export const route = (id: string, name: string, extra: Partial<Route> = {}): Route => ({
  id,
  name,
  direction: 'OUTBOUND',
  weekdays: [1, 2, 3, 4, 5],
  departureTime: '07:00',
  status: 'ACTIVE',
  wizardStep: null,
  pairedRouteId: null,
  vehicle: { id: '3', licensePlate: 'SBA 1234', seats: 12 },
  driver: { id: '9', firstName: 'Juan', lastName: 'Pérez' },
  destinations: [{ id: '8', name: 'Colegio Sur' }],
  passengerCount: 0,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...extra,
});

/** El recorrido completo: sin paradas, salvo las que se pasen, y con el Colegio Sur a las 7:40. */
export const routeDetail = (data: Route, extra: Partial<RouteDetail> = {}): RouteDetail => ({
  ...data,
  destinations: data.destinations.map(({ id, name }) => ({
    id,
    name,
    addressLine: 'Av. Italia 3000',
    lat: -34.88,
    lng: -56.13,
    entryTime: '08:00',
    departureTime: '13:00',
    estimatedTime: '07:40',
  })),
  stops: [],
  withoutStop: [],
  occupancy: { peak: 0, seats: data.vehicle?.seats ?? null, overCapacity: false },
  ...extra,
});

/** Una parada con quienes suben ahí. */
export const stop = (id: string, name: string, time: string, passengers: string[] = []) => ({
  id,
  name,
  addressLine: `${name} 1234`,
  lat: -34.9 + Number(id) / 1000,
  lng: -56.15,
  manual: false,
  estimatedTime: time,
  passengers: passengers.map((firstName, index) => ({ id: `${id}${index}`, firstName, lastName: 'López' })),
});

export const list = (data: unknown[], total = data.length): Reply => ({ body: { data, total } });

/** Abre la web en una dirección, con sesión si se pasan tokens. */
export function openApp(path: string, tokens: ReturnType<typeof tokensFor> | null = null) {
  setTokens(tokens);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return userEvent.setup();
}
