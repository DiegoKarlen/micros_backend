import { describe, expect, it } from 'vitest';
import { ACTIONS, can, PERMISSIONS, ROLES, type Action, type Role } from '../src/lib/permissions';
import { routeDocs } from '../src/routes';
import { DEFAULT_FEE_SETTINGS } from '../src/services/fee.service';
import { companyWorld } from './helpers/companies';

/**
 * Cada endpoint con su acción y quién lo puede usar según la columna «Quién» del doc 8.
 * Si se suma una acción a la matriz, tiene que aparecer acá (RNF-18).
 */
const ENDPOINTS: {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  action: Action;
  doc8: Role[];
  body?: object;
  /** El cuerpo de cada rol, cuando cambia según quién pide (por ejemplo, a quién manda un mensaje). */
  bodyFor?: Partial<Record<Role, object>>;
  /** El service lo rechaza aunque la matriz lo deje, por una regla propia. */
  refusedFor?: Role;
}[] = [
  // Antes de member.driveMyself, que le suma el rol de conductor al administrador.
  { method: 'get', path: '/trips/today', action: 'trip.today', doc8: ['DRIVER'] },
  {
    method: 'post',
    path: '/trips',
    action: 'trip.start',
    doc8: ['DRIVER'],
    body: { routeId: ':route', clientId: '0b5c7f4e-8d1a-4c2b-9e3f-1a2b3c4d5e6f' },
  },
  { method: 'get', path: '/trips/:trip', action: 'trip.read', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'get', path: '/trips', action: 'trip.list', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'get', path: '/trips/export', action: 'trip.export', doc8: ['ADMIN'] },
  { method: 'get', path: '/trips/in-progress', action: 'trip.fleet', doc8: ['ADMIN'] },
  {
    method: 'post',
    path: '/trips/:trip/marks',
    action: 'trip.mark',
    doc8: ['DRIVER'],
    body: {
      marks: [
        {
          tripPassengerId: '1',
          status: 'BOARDED',
          clientId: '0b5c7f4e-8d1a-4c2b-9e3f-1a2b3c4d5e70',
          capturedAt: '2026-12-16T12:00:00.000Z',
        },
      ],
    },
  },
  { method: 'post', path: '/trips/:trip/stops/:tripStop/arrive', action: 'trip.arrive', doc8: ['DRIVER'] },
  { method: 'post', path: '/trips/:backTrip/stops/:backStop/depart', action: 'trip.depart', doc8: ['DRIVER'] },
  { method: 'get', path: '/trips/:trip/pending', action: 'trip.pending', doc8: ['DRIVER'] },
  { method: 'post', path: '/trips/:trip/finish', action: 'trip.finish', doc8: ['ADMIN', 'DRIVER'] },
  {
    method: 'post',
    path: '/trips/:trip/cancel',
    action: 'trip.cancel',
    doc8: ['ADMIN', 'DRIVER'],
    body: { reason: 'Lluvia' },
  },
  {
    method: 'post',
    path: '/trips/:trip/locations',
    action: 'trip.locate',
    doc8: ['DRIVER'],
    body: { points: [{ lat: -34.9, lng: -56.16, capturedAt: '2026-12-16T12:00:00.000Z' }] },
  },
  { method: 'get', path: '/trips/:trip/locations', action: 'trip.path', doc8: ['ADMIN'] },
  { method: 'get', path: '/companies/current', action: 'company.read', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'patch', path: '/companies/current', action: 'company.update', doc8: ['ADMIN'], body: { name: 'Sur' } },
  { method: 'get', path: '/fees/settings', action: 'fee.settings.read', doc8: ['ADMIN'] },
  { method: 'get', path: '/quick-messages', action: 'quickMessage.list', doc8: ['ADMIN', 'DRIVER'] },
  {
    method: 'post',
    path: '/quick-messages',
    action: 'quickMessage.create',
    doc8: ['ADMIN'],
    body: { text: 'Hoy salimos antes' },
  },
  {
    method: 'patch',
    path: '/quick-messages/:quickMessage',
    action: 'quickMessage.update',
    doc8: ['ADMIN'],
    body: { text: 'Salimos antes' },
  },
  { method: 'delete', path: '/quick-messages/:quickMessage', action: 'quickMessage.deactivate', doc8: ['ADMIN'] },
  { method: 'get', path: '/messages', action: 'message.list', doc8: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'] },
  {
    method: 'post',
    path: '/messages',
    action: 'message.send',
    doc8: ['ADMIN', 'DRIVER', 'GUARDIAN'],
    body: { scope: 'ALL', text: 'Mañana no hay viaje' },
    bodyFor: {
      DRIVER: { scope: 'ROUTE', routeId: ':ownRoute', text: 'Hay mucho tránsito' },
      GUARDIAN: { scope: 'COMPANY', passengerId: ':passenger', text: 'Hoy lo busco yo' },
    },
  },
  {
    method: 'get',
    path: '/messages/:message',
    action: 'message.read',
    doc8: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'],
  },
  {
    method: 'post',
    path: '/messages/:message/reply',
    action: 'message.reply',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { text: 'Gracias' },
  },
  {
    method: 'post',
    path: '/messages/:message/read',
    action: 'message.markRead',
    doc8: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'],
  },
  {
    method: 'put',
    path: '/fees/settings',
    action: 'fee.settings.update',
    doc8: ['ADMIN'],
    body: {
      enabled: true,
      dueDay: 10,
      reminderDaysBefore: 3,
      remindOnDueDay: true,
      repeatEveryDays: 3,
      reminderTime: '09:00',
      reminderText: 'Vence la cuota.',
      // Lo que necesitan los endpoints de pagos que vienen después.
      driverPermission: 'VIEW_AND_RECORD',
    },
  },
  { method: 'get', path: '/fees/families', action: 'fee.family.list', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'get', path: '/fees/families/export', action: 'fee.family.export', doc8: ['ADMIN'] },
  { method: 'get', path: '/fees/families/:family', action: 'fee.family.read', doc8: ['ADMIN', 'DRIVER', 'GUARDIAN'] },
  {
    method: 'patch',
    path: '/fees/families/:family',
    action: 'fee.family.update',
    doc8: ['ADMIN'],
    body: { dueDay: 5 },
  },
  { method: 'post', path: '/fees/families/:family/payments', action: 'fee.payment.create', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'delete', path: '/fees/payments/:payment', action: 'fee.payment.undo', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'get', path: '/members', action: 'member.list', doc8: ['ADMIN'] },
  { method: 'get', path: '/members/:member', action: 'member.read', doc8: ['ADMIN'] },
  {
    method: 'patch',
    path: '/members/:member',
    action: 'member.update',
    doc8: ['ADMIN'],
    body: { status: 'ACTIVE' },
  },
  { method: 'delete', path: '/members/:member', action: 'member.deactivate', doc8: ['ADMIN'] },
  // El administrador del sistema que entró no se suma como conductor de la empresa (member.service).
  {
    method: 'post',
    path: '/members/drive-myself',
    action: 'member.driveMyself',
    doc8: ['ADMIN'],
    refusedFor: 'SYSTEM_ADMIN',
  },
  { method: 'get', path: '/admin/companies', action: 'admin.company.list', doc8: ['SYSTEM_ADMIN'] },
  { method: 'get', path: '/admin/companies/:company', action: 'admin.company.read', doc8: ['SYSTEM_ADMIN'] },
  {
    method: 'patch',
    path: '/admin/companies/:company/status',
    action: 'admin.company.setStatus',
    doc8: ['SYSTEM_ADMIN'],
    body: { status: 'ACTIVE' },
  },
  { method: 'post', path: '/admin/companies/:company/enter', action: 'admin.company.enter', doc8: ['SYSTEM_ADMIN'] },
  { method: 'get', path: '/admin/price-tiers', action: 'admin.priceTier.list', doc8: ['SYSTEM_ADMIN'] },
  {
    method: 'post',
    path: '/admin/price-tiers',
    action: 'admin.priceTier.create',
    doc8: ['SYSTEM_ADMIN'],
    body: { minPassengers: 500, maxPassengers: 999, priceUsd: '100', validFrom: '2027-01-01' },
  },
  {
    method: 'post',
    path: '/admin/price-tiers/:tier/close',
    action: 'admin.priceTier.close',
    doc8: ['SYSTEM_ADMIN'],
    body: { validTo: '2027-12-31' },
  },
  { method: 'get', path: '/admin/trips-in-progress', action: 'admin.trip.fleet', doc8: ['SYSTEM_ADMIN'] },
  { method: 'get', path: '/admin/memberships', action: 'admin.membership.list', doc8: ['SYSTEM_ADMIN'] },
  {
    method: 'post',
    path: '/admin/memberships/:month/payments',
    action: 'admin.membership.pay',
    doc8: ['SYSTEM_ADMIN'],
  },
  { method: 'get', path: '/membership/months', action: 'membership.months', doc8: ['ADMIN'] },
  { method: 'get', path: '/membership/plan', action: 'membership.plan', doc8: ['ADMIN'] },
  { method: 'get', path: '/admin/parameters', action: 'admin.parameter.list', doc8: ['SYSTEM_ADMIN'] },
  { method: 'get', path: '/admin/push-deliveries', action: 'admin.push.list', doc8: ['SYSTEM_ADMIN'] },
  {
    method: 'put',
    path: '/admin/parameters/:parameter',
    action: 'admin.parameter.update',
    doc8: ['SYSTEM_ADMIN'],
    body: { value: 6 },
  },
  { method: 'get', path: '/admin/terms', action: 'admin.terms.list', doc8: ['SYSTEM_ADMIN'] },
  {
    method: 'post',
    path: '/admin/terms',
    action: 'admin.terms.publish',
    doc8: ['SYSTEM_ADMIN'],
    body: { type: 'TERMS', version: '9.9', url: 'https://micros.test/terminos' },
  },
  { method: 'get', path: '/admin/terms/:terms/acceptances', action: 'admin.terms.acceptances', doc8: ['SYSTEM_ADMIN'] },
  // El responsable invita solo a otro responsable o a un autorizado de su hijo (RN-03): el pasajero es el suyo.
  {
    method: 'post',
    path: '/invitations',
    action: 'invitation.create',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { role: 'AUTHORIZED', name: 'Abuela', mobilePhone: '099 123 456', passengerId: ':passenger' },
  },
  { method: 'get', path: '/invitations', action: 'invitation.list', doc8: ['ADMIN'] },
  // Cada pedido usa una invitación nueva, mandada por el responsable: el responsable maneja solo las suyas.
  { method: 'post', path: '/invitations/:invitation/resend', action: 'invitation.resend', doc8: ['ADMIN', 'GUARDIAN'] },
  { method: 'delete', path: '/invitations/:invitation', action: 'invitation.cancel', doc8: ['ADMIN'] },
  { method: 'get', path: '/vehicles', action: 'vehicle.list', doc8: ['ADMIN'] },
  {
    method: 'post',
    path: '/vehicles',
    action: 'vehicle.create',
    doc8: ['ADMIN'],
    body: { licensePlate: ':plate', seats: 15 },
  },
  { method: 'get', path: '/vehicles/:vehicle', action: 'vehicle.read', doc8: ['ADMIN'] },
  { method: 'patch', path: '/vehicles/:vehicle', action: 'vehicle.update', doc8: ['ADMIN'], body: { seats: 12 } },
  { method: 'post', path: '/vehicles/:vehicle/deactivate', action: 'vehicle.deactivate', doc8: ['ADMIN'] },
  { method: 'post', path: '/vehicles/:vehicle/activate', action: 'vehicle.activate', doc8: ['ADMIN'] },
  { method: 'get', path: '/destinations', action: 'destination.list', doc8: ['ADMIN'] },
  {
    method: 'post',
    path: '/destinations',
    action: 'destination.create',
    doc8: ['ADMIN'],
    body: { name: 'Colegio', addressLine: 'Calle 1', lat: -34.9, lng: -56.16 },
  },
  {
    method: 'patch',
    path: '/destinations/:destination',
    action: 'destination.update',
    doc8: ['ADMIN'],
    body: { name: 'Club' },
  },
  { method: 'post', path: '/destinations/:destination/deactivate', action: 'destination.deactivate', doc8: ['ADMIN'] },
  { method: 'post', path: '/destinations/:destination/activate', action: 'destination.activate', doc8: ['ADMIN'] },
  // Cada pedido usa un pasajero nuevo, con un domicilio y un cambio pendiente: suyo si es de la familia.
  { method: 'get', path: '/passengers', action: 'passenger.list', doc8: ['ADMIN', 'GUARDIAN', 'AUTHORIZED'] },
  {
    method: 'post',
    path: '/passengers',
    action: 'passenger.create',
    doc8: ['ADMIN'],
    body: {
      firstName: 'Ana',
      lastName: 'Sosa',
      destinationId: ':destination',
      guardian: { name: 'Eva', mobilePhone: '099 123 456' },
    },
  },
  { method: 'get', path: '/passengers/:kid', action: 'passenger.read', doc8: ['ADMIN', 'GUARDIAN', 'AUTHORIZED'] },
  { method: 'get', path: '/tracking/passengers/:kid', action: 'tracking.read', doc8: ['GUARDIAN', 'AUTHORIZED'] },
  {
    method: 'patch',
    path: '/passengers/:kid',
    action: 'passenger.update',
    doc8: ['ADMIN'],
    body: { firstName: 'Ana' },
  },
  { method: 'delete', path: '/passengers/:kid', action: 'passenger.deactivate', doc8: ['ADMIN'] },
  { method: 'post', path: '/passengers/:kid/activate', action: 'passenger.activate', doc8: ['ADMIN'] },
  {
    method: 'put',
    path: '/passengers/:kid/document',
    action: 'passenger.setDocument',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { documentNumber: ':plate' },
  },
  {
    method: 'get',
    path: '/passengers/:kid/family-members',
    action: 'passenger.listFamilyMembers',
    doc8: ['ADMIN', 'GUARDIAN'],
  },
  {
    method: 'delete',
    path: '/passengers/:kid/family-members/:relative',
    action: 'passenger.removeFamilyMember',
    doc8: ['ADMIN', 'GUARDIAN'],
  },
  {
    method: 'get',
    path: '/passengers/:kid/weekly-plan',
    action: 'passenger.readWeeklyPlan',
    doc8: ['ADMIN', 'GUARDIAN'],
  },
  {
    method: 'put',
    path: '/passengers/:kid/weekly-plan',
    action: 'passenger.setWeeklyPlan',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { entries: [{ weekday: 1, direction: 'OUTBOUND', addressId: ':address' }] },
  },
  {
    method: 'get',
    path: '/passengers/:kid/addresses-by-date',
    action: 'addressByDate.list',
    doc8: ['ADMIN', 'GUARDIAN', 'DRIVER'],
  },
  {
    method: 'post',
    path: '/passengers/:kid/addresses-by-date',
    action: 'addressByDate.create',
    doc8: ['GUARDIAN'],
    body: { startDate: '2026-12-17', direction: 'BOTH', addressId: ':address' },
  },
  {
    method: 'delete',
    path: '/passengers/:kid/addresses-by-date/:dateChange',
    action: 'addressByDate.cancel',
    doc8: ['GUARDIAN'],
  },
  {
    method: 'get',
    path: '/passengers/:kid/attendance?from=2026-12-01&to=2026-12-31',
    action: 'passenger.attendance',
    doc8: ['ADMIN'],
  },
  {
    method: 'get',
    path: '/passengers/:kid/absences',
    action: 'absence.list',
    doc8: ['ADMIN', 'GUARDIAN', 'AUTHORIZED', 'DRIVER'],
  },
  {
    method: 'post',
    path: '/passengers/:kid/absences',
    action: 'absence.create',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { startDate: '2026-12-16', direction: 'BOTH' },
  },
  {
    method: 'patch',
    path: '/passengers/:kid/absences/:absence',
    action: 'absence.update',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { endDate: '2026-12-17' },
  },
  {
    method: 'delete',
    path: '/passengers/:kid/absences/:absence',
    action: 'absence.cancel',
    doc8: ['ADMIN', 'GUARDIAN'],
  },
  { method: 'get', path: '/families/:family', action: 'family.read', doc8: ['ADMIN', 'GUARDIAN'] },
  {
    method: 'post',
    path: '/families/:family/confirm-details',
    action: 'family.confirmDetails',
    doc8: ['ADMIN', 'GUARDIAN'],
  },
  { method: 'get', path: '/families/:family/addresses', action: 'address.list', doc8: ['ADMIN', 'GUARDIAN'] },
  {
    method: 'post',
    path: '/families/:family/addresses',
    action: 'address.create',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { shortName: 'Abuela', addressLine: 'Calle 2', lat: -34.9, lng: -56.1 },
  },
  {
    method: 'patch',
    path: '/addresses/:address',
    action: 'address.update',
    doc8: ['ADMIN', 'GUARDIAN'],
    body: { shortName: 'Casa de mamá' },
  },
  { method: 'delete', path: '/addresses/:address', action: 'address.deactivate', doc8: ['ADMIN', 'GUARDIAN'] },
  { method: 'get', path: '/addresses/pending-changes', action: 'address.listPendingChanges', doc8: ['ADMIN'] },
  {
    method: 'post',
    path: '/addresses/pending-changes/:change/accept',
    action: 'address.acceptChange',
    doc8: ['ADMIN'],
  },
  {
    method: 'post',
    path: '/addresses/pending-changes/:change/reject',
    action: 'address.rejectChange',
    doc8: ['ADMIN'],
  },
  // Cada pedido usa un recorrido nuevo, con un pasajero y dos paradas; el conductor que pide es quien lo maneja.
  { method: 'get', path: '/routes', action: 'route.list', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'post', path: '/routes', action: 'route.create', doc8: ['ADMIN'], body: { name: 'Escuela' } },
  { method: 'get', path: '/routes/:route', action: 'route.read', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'get', path: '/routes/:route/day?date=2026-12-16', action: 'route.readDay', doc8: ['ADMIN', 'DRIVER'] },
  { method: 'patch', path: '/routes/:route', action: 'route.update', doc8: ['ADMIN'], body: { name: 'Escuela' } },
  {
    method: 'put',
    path: '/routes/:route/destinations',
    action: 'route.setDestinations',
    doc8: ['ADMIN'],
    body: { destinations: [{ destinationId: ':destination' }] },
  },
  { method: 'get', path: '/routes/:route/passengers', action: 'route.listPassengers', doc8: ['ADMIN'] },
  {
    method: 'post',
    path: '/routes/:route/passengers',
    action: 'route.assignPassengers',
    doc8: ['ADMIN'],
    body: { passengerIds: [':free'] },
  },
  {
    method: 'patch',
    path: '/routes/:route/passengers/:rider',
    action: 'route.updateAssignment',
    doc8: ['ADMIN'],
    body: { endDate: '2027-01-31' },
  },
  { method: 'delete', path: '/routes/:route/passengers/:rider', action: 'route.removePassenger', doc8: ['ADMIN'] },
  {
    method: 'put',
    path: '/routes/:route/stops/order',
    action: 'route.setStopOrder',
    doc8: ['ADMIN'],
    body: { stopIds: [':homeStop', ':emptyStop'] },
  },
  {
    method: 'post',
    path: '/routes/:route/stops',
    action: 'route.createStop',
    doc8: ['ADMIN'],
    body: { name: 'Plaza', addressLine: 'Calle 3', lat: -34.91, lng: -56.17 },
  },
  {
    method: 'patch',
    path: '/routes/:route/stops/:emptyStop',
    action: 'route.updateStop',
    doc8: ['ADMIN'],
    body: { name: 'Plaza' },
  },
  { method: 'delete', path: '/routes/:route/stops/:emptyStop', action: 'route.removeStop', doc8: ['ADMIN'] },
  { method: 'post', path: '/routes/:draft/confirm', action: 'route.confirm', doc8: ['ADMIN'] },
  { method: 'post', path: '/routes/:route/activate', action: 'route.activate', doc8: ['ADMIN'] },
  { method: 'post', path: '/routes/:route/deactivate', action: 'route.deactivate', doc8: ['ADMIN'] },
  { method: 'delete', path: '/routes/:route', action: 'route.delete', doc8: ['ADMIN'] },
  { method: 'get', path: '/places?search=colegio', action: 'place.search', doc8: ['ADMIN', 'GUARDIAN'] },
  { method: 'get', path: '/change-log', action: 'changeLog.list', doc8: ['ADMIN'] },
  {
    method: 'get',
    path: '/notifications',
    action: 'notification.list',
    doc8: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'],
  },
  {
    method: 'post',
    path: '/notifications/read-all',
    action: 'notification.markRead',
    doc8: ['ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED'],
  },
];

describe('matriz de permisos (A-11)', () => {
  it('[A-11] the matrix says the same as the «Quién» column of doc 8, for every action', () => {
    expect(ENDPOINTS.map((endpoint) => endpoint.action).sort()).toEqual([...ACTIONS].sort());
    for (const endpoint of ENDPOINTS) {
      // El administrador del sistema que entra a una empresa la usa como su administrador (P-12).
      const expected = new Set(endpoint.doc8);
      if (PERMISSIONS[endpoint.action].scope === 'company') expected.delete('SYSTEM_ADMIN');
      expect(new Set(PERMISSIONS[endpoint.action].roles), endpoint.action).toEqual(expected);
    }
  });

  // Hace muchos pedidos (scrypt en cada login, o todos los roles contra todos los endpoints): con la
  // máquina cargada (CI, mutation testing) pasa los 5 s por defecto.
  it('[A-02] [A-11] every role against every endpoint: the server validates role and active company', async () => {
    const world = companyWorld();
    const { api, bearer, memberId } = world;
    // Un conductor de la empresa al que apuntan los endpoints /members/:id (otro, para no tocar al que pide).
    const target = await world.userWith(['DRIVER']);
    const guardian = await world.userWith(['GUARDIAN']);
    const authorized = await world.userWith(['AUTHORIZED']);
    const tokens: Record<Role, string> = {
      SYSTEM_ADMIN: (await world.systemAdmin()).token,
      ADMIN: (await world.userWith(['ADMIN'])).token,
      DRIVER: (await world.userWith(['DRIVER'])).token,
      GUARDIAN: guardian.token,
      AUTHORIZED: authorized.token,
    };
    const users = { GUARDIAN: guardian.userId, AUTHORIZED: authorized.userId };
    // Un autorizado más, al que se puede quitar (F-14).
    const relative = await world.userWith(['AUTHORIZED']);
    // El hijo del responsable, y una invitación nueva suya para cada pedido.
    const passengerId = world.memory.familyRoles.find((f) => f.userId === guardian.userId)!.passengerId.toString();
    const freshInvitation = async () => {
      const created = await api()
        .post('/api/v1/invitations')
        .set(bearer(guardian.token))
        .send({ role: 'GUARDIAN', name: 'Papá', mobilePhone: '099 222 333', passengerId });
      return created.body.invitation.id as string;
    };

    const vehicle = world.memory.addVehicle(world.company.id, null);
    const destination = await world.memory.repositories.destinations.create(
      { companyId: world.company.id },
      { name: 'Colegio', addressLine: 'Calle 1', lat: -34.9, lng: -56.16 },
      new Date(),
    );
    let plates = 0;
    const { memory } = world;
    /** Un pasajero nuevo de una familia con documento, domicilio y un cambio pendiente; `userId` es su familia. */
    const freshChild = async (role: Role) => {
      // Activo desde antes, para que su familia deba la cuota (C-04).
      const passenger = memory.addPassenger(world.company.id, {
        documentNumber: `D${++plates}`,
        activatedAt: new Date('2026-11-01T12:00:00Z'),
      });
      if (role === 'GUARDIAN' || role === 'AUTHORIZED') memory.addFamily(users[role], passenger.id, role);
      memory.addFamily(relative.userId, passenger.id, 'AUTHORIZED');
      const address = memory.addAddress(passenger.familyId);
      const scope = { companyId: world.company.id };
      const point = { addressLine: 'Calle 9', lat: -34.8, lng: -56.2 };
      await memory.repositories.addresses.requestChange(scope, address.id, point, guardian.userId, new Date());
      const change = memory.addressChanges.at(-1)!;
      // El conductor ve las ausencias de los chicos de sus recorridos.
      const ownRoute = memory.addRoute(world.company.id, driverId, 'Ida');
      memory.assign(passenger.id, null, ownRoute.id);
      const absence = { id: BigInt(9000 + plates), passengerId: passenger.id, direction: 'BOTH' as const };
      memory.absences.push({ ...absence, from: '2026-12-17', to: '2026-12-18' });
      const dateChange = BigInt(9500 + plates);
      memory.addressesByDate.push({
        id: dateChange,
        passengerId: passenger.id,
        // Otro domicilio: el de `:address` se tiene que poder borrar.
        addressId: memory.addAddress(passenger.familyId, { shortName: 'Abuela' }).id,
        date: '2026-12-18',
        direction: 'OUTBOUND',
        canceled: false,
      });
      // Un pago que registró el conductor: lo puede deshacer (C-04).
      const payment = await memory.repositories.fees.createPayment(scope, {
        familyId: passenger.familyId,
        month: '2026-11',
        paidOn: '2026-11-05',
        note: null,
        recordedBy: driverId,
        createdAt: new Date(),
      });
      return {
        ':payment': payment.id,
        ':kid': passenger.id,
        ':absence': absence.id,
        ':dateChange': dateChange,
        ':family': passenger.familyId,
        ':address': address.id,
        ':change': change.id,
        ':relative': relative.userId,
        ':ownRoute': ownRoute.id,
      };
    };

    /** Una franja abierta para cerrar (las cantidades de 500 a 999 quedan libres para crear otra). */
    let tiers = 0;
    const freshTier = async () => {
      const min = 1000 * ++tiers;
      const tier = await memory.repositories.priceTiers.create({
        minPassengers: min,
        maxPassengers: min + 9,
        priceUsd: '10.00',
        validFrom: '2027-01-01',
      });
      return { ':tier': (tier as { id: bigint }).id };
    };

    /** Un mes sin pagar de la empresa, para pagarlo (P-18). */
    let months = 0;
    const freshMonth = async () => {
      const startsOn = `2030-${String(++months).padStart(2, '0')}-01`;
      const tier = (await freshTier())[':tier'];
      await memory.repositories.membership.createPeriod(
        { companyId: world.company.id },
        { startsOn, endsOn: startsOn, dueOn: startsOn, priceTierId: tier, peakPassengers: 0, amountUsd: '10.00' },
      );
      return memory.periods.at(-1)!.id;
    };

    const driverId = BigInt((await api().get('/api/v1/me').set(bearer(tokens.DRIVER))).body.id);
    // Mensualidades prendidas, y el conductor ve y registra pagos (C-01, C-12).
    await memory.repositories.fees.saveSettings(
      { companyId: world.company.id },
      {
        enabled: true,
        enabledOn: '2026-01-01',
        settings: { ...DEFAULT_FEE_SETTINGS, driverPermission: 'VIEW_AND_RECORD' },
      },
    );
    /** Un recorrido y un borrador completos, con su conductor. */
    const freshRoute = () => {
      const rider = () => {
        const passenger = memory.addPassenger(world.company.id, { status: 'READY', destinationId: destination.id });
        return { passenger, address: memory.addAddress(passenger.familyId) };
      };
      const build = (status: 'ACTIVE' | 'DRAFT') => {
        const { passenger, address } = rider();
        const route = memory.addRoute(world.company.id, driverId, 'Ida', {
          status,
          vehicleId: vehicle.id,
          destinations: [{ destinationId: destination.id, entryTime: null, departureTime: null, minutes: 0 }],
        });
        memory.assign(passenger.id, null, route.id);
        const home = memory.addStop(route.id, address);
        home.passengers = [{ passengerId: passenger.id, addressId: address.id }];
        return { route, passenger, home };
      };
      const { route, passenger, home } = build('ACTIVE');
      return {
        ':route': route.id,
        ':draft': build('DRAFT').route.id,
        ':rider': passenger.id,
        ':free': rider().passenger.id,
        ':homeStop': home.id,
        ':emptyStop': memory.addStop(route.id, { lat: -34.92, lng: -56.18 }).id,
      };
    };

    /** Un viaje de ida y uno de vuelta en curso del conductor, cada uno con un destino. */
    const freshTrip = async () => {
      const trip = async (direction: 'OUTBOUND' | 'RETURN') => {
        const route = memory.addRoute(world.company.id, driverId, 'Ida', { vehicleId: vehicle.id, direction });
        const created = (await memory.repositories.trips.create(
          { companyId: world.company.id },
          {
            routeId: route.id,
            date: '2026-12-16',
            direction,
            driverId,
            vehicleId: vehicle.id,
            clientId: crypto.randomUUID(),
            startedAt: new Date(),
            stops: [
              {
                type: 'DESTINATION',
                stopId: null,
                destinationId: destination.id,
                name: 'Colegio',
                addressLine: 'Calle 1',
                lat: -34.9,
                lng: -56.16,
                estimatedTime: null,
              },
            ],
            passengers: [],
          },
        )) as bigint;
        const saved = await memory.repositories.trips.findById({ companyId: world.company.id }, created);
        return { id: created, stopId: saved!.stops[0]!.id };
      };
      const [outbound, back] = [await trip('OUTBOUND'), await trip('RETURN')];
      return { ':tripStop': outbound.stopId, ':trip': outbound.id, ':backStop': back.stopId, ':backTrip': back.id };
    };

    const results: string[] = [];
    for (const endpoint of ENDPOINTS) {
      for (const role of ROLES) {
        const child = Object.entries({
          ...(await freshChild(role)),
          ...((endpoint.path.startsWith('/routes') || endpoint.path.startsWith('/trips')) && freshRoute()),
          ...(endpoint.path.includes('/trips/:') && (await freshTrip())),
          ...(endpoint.path.startsWith('/admin/price-tiers') && (await freshTier())),
          ...(endpoint.path.includes(':month') && { ':month': await freshMonth() }),
          ...(endpoint.path.includes(':terms') && {
            ':terms': (
              await memory.repositories.terms.create({
                type: 'TERMS',
                version: '1.0',
                url: 'https://micros.test/terminos',
                publishedAt: new Date(),
                publishedBy: driverId,
              })
            ).id,
          }),
          ...(endpoint.path.includes(':quickMessage') && {
            ':quickMessage': (await memory.repositories.quickMessages.create({ companyId: world.company.id }, 'Frase'))
              .id,
          }),
          ...(endpoint.path.includes(':message') && {
            // Uno que les llegó a todos los roles.
            ':message': (
              await memory.repositories.messages.create(
                { companyId: world.company.id },
                {
                  authorId: target.userId,
                  scope: 'ALL',
                  routeId: null,
                  destinationId: null,
                  passengerId: null,
                  replyToId: null,
                  text: 'Mañana no hay viaje',
                  recipientIds: await Promise.all(
                    ROLES.map(async (one) => BigInt((await api().get('/api/v1/me').set(bearer(tokens[one]))).body.id)),
                  ),
                  createdAt: new Date(),
                },
              )
            ).id,
          }),
        });
        const fill = (text: string) => child.reduce((done, [key, id]) => done.replace(key, id.toString()), text);
        const path = fill(endpoint.path)
          .replace(':member', memberId(target.userId, 'DRIVER').toString())
          .replace(':company', world.company.id.toString())
          .replace(':vehicle', vehicle.id.toString())
          .replace(':destination', destination.id.toString())
          .replace(':parameter', 'gps_interval_seconds')
          .replace(':invitation', endpoint.path.includes(':invitation') ? await freshInvitation() : '');
        const body = JSON.parse(
          fill(JSON.stringify(endpoint.bodyFor?.[role] ?? endpoint.body ?? {}))
            .replace(':passenger', passengerId)
            .replace(':destination', destination.id.toString())
            // Una matrícula nueva en cada alta.
            .replace(':plate', `SBA ${1000 + plates++}`),
        );
        const client = api();
        const response = await client[endpoint.method](`/api/v1${path}`).set(bearer(tokens[role])).send(body);
        // El administrador del sistema que entró a la empresa cuenta como su administrador.
        const roles: Role[] = role === 'SYSTEM_ADMIN' ? ['SYSTEM_ADMIN', 'ADMIN'] : [role];
        const allowed = can(roles, endpoint.action) && endpoint.refusedFor !== role;
        const ok = allowed ? response.status < 400 : response.status === 403;
        if (!ok)
          results.push(`${role} ${endpoint.method} ${path}: ${response.status} ${JSON.stringify(response.body)}`);
        if (!allowed) expect(response.body.error.code).toBe('FORBIDDEN');
      }
    }
    expect(results).toEqual([]);
  }, 20_000);

  it('[A-11] the matrix is checked with every role', () => {
    expect(ROLES).toEqual(['SYSTEM_ADMIN', 'ADMIN', 'DRIVER', 'GUARDIAN', 'AUTHORIZED']);
  });

  it('[A-11] [RN-08] everything but the system administration happens inside the active company', () => {
    for (const action of ACTIONS) {
      expect(PERMISSIONS[action].scope, action).toBe(action.startsWith('admin.') ? 'platform' : 'company');
    }
  });

  it('every endpoint of the matrix is in the API documentation, with the lock', () => {
    for (const endpoint of ENDPOINTS) {
      const path = endpoint.path
        .split('?')[0]!
        .replace(/:relative/, '{userId}')
        .replace(/:absence/, '{absenceId}')
        .replace(/:dateChange/, '{changeId}')
        .replace(/:payment/, '{paymentId}')
        .replace(/:parameter/, '{key}')
        .replace(/\/fees\/families\/:family/, '/fees/families/{familyId}')
        .replace(/:rider/, '{passengerId}')
        .replace(/:emptyStop/, '{stopId}')
        .replace(/:tripStop|:backStop/, '{tripStopId}')
        .replace(/:\w+/, '{id}');
      expect(
        routeDocs.find((doc) => doc.path === path && doc.method === endpoint.method),
        path,
      ).toMatchObject({
        auth: true,
      });
    }
  });

  it('[A-11] without a session, every endpoint asks to log in', async () => {
    const { api } = companyWorld();
    for (const endpoint of ENDPOINTS) {
      const path = endpoint.path.replace(/:\w+/g, '1');
      const client = api();
      const response = await client[endpoint.method](`/api/v1${path}`).send(endpoint.body ?? {});
      expect(response.status, path).toBe(401);
    }
  });

  it('[A-11] a company action without an active company asks to choose one', async () => {
    const world = companyWorld();
    // Sin ninguna empresa todavía: no hay empresa activa en el token.
    const { token } = await world.userWith([]);
    const response = await world.api().get('/api/v1/companies/current').set(world.bearer(token));
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('COMPANY_REQUIRED');
  });
});
