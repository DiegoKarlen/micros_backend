import { companyWorld } from './companies';

/**
 * Una empresa con un destino y una familia: Tomás (esperando a la familia), su mamá como
 * responsable y su abuela como autorizada, todos con sesión. Las llamadas son de a quien se le pasa.
 */
export async function familyWorld() {
  const world = companyWorld();
  const { memory, company } = world;
  const admin = await world.userWith(['ADMIN']);
  const school = memory.addDestination(company.id, 'Colegio Sur');
  const family = memory.addFamilyGroup(company.id);
  const tomas = memory.addPassenger(company.id, { familyId: family.id, destinationId: school.id });
  // Su primera empresa se elige al ingresar, así que el vínculo tiene que estar antes: se crea con
  // un pasajero propio que después no se usa.
  const mother = await world.userWith(['GUARDIAN']);
  const grandmother = await world.userWith(['AUTHORIZED']);
  for (const link of memory.familyRoles) link.active = false;
  memory.addFamily(mother.userId, tomas.id, 'GUARDIAN');
  memory.addFamily(grandmother.userId, tomas.id, 'AUTHORIZED');

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Un pedido con la sesión de esa persona. */
  const as = (user: { token: string }) => {
    const send = (method: Method) => (path: string, body?: object) =>
      world.api()[method](`/api/v1${path}`).set(world.bearer(user.token)).send(body);
    return {
      get: send('get'),
      post: send('post'),
      put: send('put'),
      patch: send('patch'),
      delete: send('delete'),
    };
  };

  /** Las filas del registro de cambios desde la última vez que se llamó. */
  let seen = memory.changeLog.length;
  const newLog = () => {
    const rows = memory.changeLog.slice(seen);
    seen = memory.changeLog.length;
    return rows.map(({ id: _id, createdAt: _createdAt, ...row }) => row);
  };
  const nameOf = (userId: bigint) => {
    const { firstName, lastName, phone } = memory.users.find((user) => user.id === userId)!;
    return { firstName, lastName, phone };
  };

  return { ...world, admin, school, family, tomas, mother, grandmother, as, newLog, nameOf };
}

export type FamilyWorld = Awaited<ReturnType<typeof familyWorld>>;
