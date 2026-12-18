import type { RouteDetail } from '@micros/shared';
import { companyWorld } from './companies';

/** La escuela está al este; las casas, sobre la misma calle, cada vez más cerca: A, B y C. */
export const SCHOOL = { lat: -34.9, lng: -56.1 };
export const HOMES = { A: -56.2, B: -56.17, C: -56.14 } as const;
export type Home = keyof typeof HOMES;

/**
 * Una empresa con su administrador, un conductor, un vehículo de 2 lugares, una escuela y un club.
 * Cada tramo tarda 5 minutos (MemoryRouteDistances).
 */
export async function routeWorld() {
  const world = companyWorld();
  const { memory, company, api, bearer } = world;
  const admin = await world.userWith(['ADMIN']);
  const driver = await world.userWith(['DRIVER']);
  const vehicle = memory.addVehicle(company.id, driver.userId, { seats: 2 });
  const school = Object.assign(memory.addDestination(company.id, 'Escuela'), SCHOOL);
  const club = Object.assign(memory.addDestination(company.id, 'Club'), { lat: -34.9, lng: -56.08 });

  const as = (user: { token: string }) => {
    const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => {
      const client = api();
      return client[method](`/api/v1${path}`).set(bearer(user.token)).send(body);
    };
    return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') };
  };
  const client = as(admin);

  /** Un pasajero Listo para asignar, que va a la escuela desde esa casa. */
  function child(firstName: string, home: Home, data: Parameters<typeof memory.addPassenger>[1] = {}) {
    const passenger = memory.addPassenger(company.id, {
      firstName,
      status: 'READY',
      destinationId: school.id,
      ...data,
    });
    const address = memory.addAddress(passenger.familyId, {
      shortName: `Casa ${home}`,
      addressLine: `Calle ${home}`,
      lat: -34.9,
      lng: HOMES[home],
    });
    return { ...passenger, address };
  }

  /** Crea un borrador por la API; por defecto, solo de ida y con la escuela. */
  async function draft(body: object = { roundTrip: false }, destinations = [school]): Promise<RouteDetail> {
    const created = (await client.post('/routes', body)).body;
    if (destinations.length === 0) return created;
    const list = destinations.map((one) => ({ destinationId: one.id.toString() }));
    return (await client.put(`/routes/${created.id}/destinations`, { destinations: list })).body;
  }
  const assign = (routeId: string, ids: bigint[], dates: object = {}) =>
    client.post(`/routes/${routeId}/passengers`, { passengerIds: ids.map(String), ...dates });
  const get = async (routeId: string): Promise<RouteDetail> => (await client.get(`/routes/${routeId}`)).body;

  return { ...world, admin, driver, vehicle, school, club, as, client, child, draft, assign, get };
}

export const names = (people: { firstName: string }[]) => people.map((one) => one.firstName);

/** Las paradas, en orden, como «Casa A 07:00 Tomás+Ana». */
export const stopsOf = (route: RouteDetail) =>
  route.stops.map((stop) => `${stop.name} ${stop.estimatedTime} ${names(stop.passengers).join('+')}`);
