import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as shared from './index';

/**
 * El contrato de la API: lo que la web y la app reciben y mandan. Cada esquema con `.meta({ id })`
 * sale como componente en el OpenAPI, con sus campos, tipos, límites y descripciones.
 * El JSON Schema de todos queda en contract.snapshot.json: cualquier cambio del contrato aparece
 * en el diff del PR y se revisa (por ejemplo, un campo que se pierde o un límite que cambia).
 * Si el cambio es a propósito: pnpm --filter @micros/shared test -u
 */
describe('API contract', () => {
  const schemas = Object.entries(shared as Record<string, unknown>)
    .filter((entry): entry is [string, z.ZodType] => entry[1] instanceof z.ZodType)
    .sort(([a], [b]) => a.localeCompare(b));

  it('every shared schema keeps its JSON Schema (fields, types, limits, descriptions)', async () => {
    const contract = Object.fromEntries(
      schemas.map(([name, schema]) => [name, z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })]),
    );
    await expect(JSON.stringify(contract, null, 2) + '\n').toMatchFileSnapshot('./contract.snapshot.json');
  });

  it('every component of the OpenAPI has a stable, unique id', () => {
    const ids = schemas.map(([, schema]) => z.globalRegistry.get(schema)?.id).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(
      [
        'Absence',
        'AbsenceList',
        'AddressByDate',
        'AddressByDateList',
        'Attendance',
        'AttendanceQuery',
        'AcceptInvitationRequest',
        'ActiveCompanyRequest',
        'Address',
        'AddressChange',
        'AddressChangeList',
        'AddressList',
        'FamilyFee',
        'FamilyFeeItem',
        'FeeFamiliesQuery',
        'FeeFamiliesResponse',
        'FeePayment',
        'FeeSettings',
        'RealtimeError',
        'TripChangeEvent',
        'TripLocationEvent',
        'TrackingLocationEvent',
        'TrackingStatusEvent',
        'AdminCompany',
        'AdminCompanyList',
        'AdminCompanyListQuery',
        'UpdateCompanyStatusRequest',
        'ClosePriceTierRequest',
        'CreatePriceTierRequest',
        'PriceTier',
        'PriceTierList',
        'Message',
        'MessageDetail',
        'MessageList',
        'MessageListQuery',
        'ReplyMessageRequest',
        'SendMessageRequest',
        'CreateQuickMessageRequest',
        'QuickMessage',
        'QuickMessageList',
        'UpdateQuickMessageRequest',
        'AdminFleet',
        'AdminFleetQuery',
        'AdminMembershipListQuery',
        'MembershipMonth',
        'MembershipMonthList',
        'MembershipPlan',
        'RecordMembershipPaymentRequest',
        'NotificationNewEvent',
        'NotificationWithdrawnEvent',
        'Parameter',
        'PushDelivery',
        'PushDeliveryList',
        'PushDeliveryListQuery',
        'ParameterList',
        'UpdateParameterRequest',
        'AdminTermsList',
        'CurrentTerms',
        'PublishTermsRequest',
        'TermsAcceptanceList',
        'TermsVersion',
        'Notification',
        'NotificationList',
        'NotificationListQuery',
        'NotificationPreferences',
        'UnreadCount',
        'RegisterDeviceRequest',
        'UpdateNotificationPreferencesRequest',
        'RecordFeePaymentRequest',
        'UpdateFamilyFeeRequest',
        'UpdateFeeSettingsRequest',
        'AssignPassengersRequest',
        'AuthTokens',
        'CancelTripRequest',
        'ChangeLogEntry',
        'ChangeLogList',
        'ChangePasswordRequest',
        'Company',
        'CompanySessionResponse',
        'CreateAbsenceRequest',
        'CreateAbsenceResponse',
        'CreateAddressByDateRequest',
        'CreateAddressByDateResponse',
        'CreateAddressRequest',
        'CreateDestinationRequest',
        'CreateInvitationRequest',
        'CreatePassengerRequest',
        'CreatePassengerResponse',
        'CreateRouteRequest',
        'CreateStopRequest',
        'CreateVehicleRequest',
        'DeleteAccountRequest',
        'Destination',
        'DestinationList',
        'ErrorResponse',
        'Family',
        'FamilyMember',
        'FamilyMemberList',
        'ExportTripsQuery',
        'Fleet',
        'ForgotPasswordRequest',
        'HealthResponse',
        'Invitation',
        'InvitationLinkResponse',
        'InvitationList',
        'InvitationPreview',
        'ListAddressChangesQuery',
        'ListChangeLogQuery',
        'ListDestinationsQuery',
        'ListInvitationsQuery',
        'ListMembersQuery',
        'ListPassengersQuery',
        'ListRoutesQuery',
        'ListTripsQuery',
        'ListVehiclesQuery',
        'LoginRequest',
        'Me',
        'Member',
        'MemberDetail',
        'MemberList',
        'Passenger',
        'PassengerDetail',
        'PassengerList',
        'Place',
        'PlaceList',
        'RefreshRequest',
        'RegisterCompanyRequest',
        'RegisterRequest',
        'ResetPasswordRequest',
        'Route',
        'RouteAssignmentList',
        'RouteDay',
        'RouteDayQuery',
        'RouteDetail',
        'RouteList',
        'SearchPlacesQuery',
        'SessionResponse',
        'SetDocumentRequest',
        'SetRouteDestinationsRequest',
        'SetStopOrderRequest',
        'SetWeeklyPlanRequest',
        'StartTripRequest',
        'TodayTrips',
        'Tracking',
        'Trip',
        'TripList',
        'TripLocationsRequest',
        'TripLocationsResult',
        'TripMarksRequest',
        'TripMarksResult',
        'TripPath',
        'TripPending',
        'TripPosition',
        'TripStopActionRequest',
        'TripSummary',
        'UpdateAbsenceRequest',
        'UpdateAddressRequest',
        'UpdateAssignmentRequest',
        'UpdateCompanyRequest',
        'UpdateDestinationRequest',
        'UpdateMeRequest',
        'UpdateMemberRequest',
        'UpdatePassengerRequest',
        'UpdateRouteRequest',
        'UpdateStopRequest',
        'UpdateVehicleRequest',
        'Vehicle',
        'VehicleList',
        'WeeklyPlan',
      ].sort(),
    );
  });
});

/** Lo que el usuario ve cuando un dato está mal: un mensaje simple que dice qué corregir (UX-09). */
const messageOf = (schema: z.ZodType, input: unknown) => {
  const result = schema.safeParse(input);
  if (result.success) return 'accepted';
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.') || '(body)', issue.message]));
};

const user = {
  firstName: 'Ana',
  lastName: 'Pérez',
  phone: '+598 99 123 456',
  email: 'ana@test.local',
  password: 'clave-segura',
};
const company = {
  name: 'Transportes Sur',
  country: 'UY',
  timeZone: 'America/Montevideo',
  contactName: 'Laura',
  contactPhone: '099 555 444',
  contactEmail: 'laura@sur.uy',
};
const invitation = { role: 'DRIVER', name: 'Juan', mobilePhone: '099 123 456' };
const token = 'a'.repeat(43);

describe('[UX-09] error messages', () => {
  it('[A-05] registration and login', () => {
    const { registerRequestSchema: register, loginRequestSchema: login } = shared;
    expect(messageOf(register, {})).toEqual({
      firstName: 'Escribí tu nombre.',
      lastName: 'Escribí tu apellido.',
      phone: 'Escribí tu celular.',
      email: 'Escribí tu email.',
      password: 'Escribí una contraseña.',
    });
    expect(messageOf(register, { ...user, firstName: '  ', lastName: 'a'.repeat(81) })).toEqual({
      firstName: 'Escribí tu nombre.',
      lastName: 'El apellido es demasiado largo.',
    });
    expect(messageOf(register, { ...user, firstName: 'a'.repeat(81) })).toEqual({
      firstName: 'El nombre es demasiado largo.',
    });
    expect(messageOf(register, { ...user, firstName: 'a'.repeat(80) })).toBe('accepted');
    expect(messageOf(register, { ...user, email: 'no-es-email' })).toEqual({
      email: 'Revisá el email: no parece válido.',
    });
    expect(messageOf(register, { ...user, email: `${'a'.repeat(185)}@x.com` })).toEqual({
      email: 'El email es demasiado largo.',
    });
    expect(messageOf(register, { ...user, password: '1234567' })).toEqual({
      password: 'La contraseña tiene que tener al menos 8 caracteres.',
    });
    expect(messageOf(register, { ...user, password: '12345678' })).toBe('accepted');
    expect(messageOf(register, { ...user, password: 'a'.repeat(201) })).toEqual({
      password: 'La contraseña es demasiado larga.',
    });
    expect(messageOf(register, { ...user, password: 'a'.repeat(200) })).toBe('accepted');
    expect(messageOf(register, { ...user, invitationToken: 'corto' })).toEqual({
      invitationToken: 'El link de la invitación no es válido.',
    });
    expect(messageOf(register, { ...user, invitationToken: 'a'.repeat(201) })).toEqual({
      invitationToken: 'El link de la invitación no es válido.',
    });
    expect(messageOf(register, { ...user, invitationToken: 'a'.repeat(20) })).toBe('accepted');
    expect(messageOf(login, { email: 'ana@test.local' })).toEqual({ password: 'Escribí tu contraseña.' });
    expect(messageOf(login, { email: 'ana@test.local', password: '' })).toEqual({ password: 'Escribí tu contraseña.' });
    expect(messageOf(login, { email: 'ana@test.local', password: 'a'.repeat(201) })).not.toBe('accepted');
    expect(messageOf(login, { email: 'ana@test.local', password: 'a'.repeat(200) })).toBe('accepted');
  });

  it('[RN-74] a phone has 6 to 30 digits, spaces, dashes or parentheses, and the country +', () => {
    const phone = shared.phoneSchema;
    for (const valid of ['099123', '+598 (99) 123-456', '1'.repeat(30), ' 099 123 456 ']) {
      expect(phone.safeParse(valid).success, valid).toBe(true);
    }
    for (const invalid of ['09912', '1'.repeat(31), 'x099123', '099123x', '++598 99 123', '598+99123']) {
      expect(messageOf(phone, invalid), invalid).toEqual({
        '(body)': 'Revisá el celular: solo números, espacios y el + del país.',
      });
    }
  });

  it('[A-06] [A-08] tokens and password recovery', () => {
    const { refreshRequestSchema: refresh, resetPasswordRequestSchema: reset } = shared;
    expect(refresh.safeParse({ refreshToken: '' }).success).toBe(false);
    expect(refresh.safeParse({ refreshToken: 'a'.repeat(201) }).success).toBe(false);
    expect(refresh.safeParse({ refreshToken: 'a'.repeat(200) }).success).toBe(true);
    expect(refresh.safeParse({ refreshToken: 'a' }).success).toBe(true);
    expect(reset.safeParse({ token: '', password: user.password }).success).toBe(false);
    expect(reset.safeParse({ token: 'a'.repeat(201), password: user.password }).success).toBe(false);
    expect(reset.safeParse({ token: 'a'.repeat(200), password: user.password }).success).toBe(true);
    expect(reset.safeParse({ token: 'a', password: user.password }).success).toBe(true);
  });

  it('[A-09] [A-10] my account', () => {
    const { updateMeRequestSchema: update, changePasswordRequestSchema: change } = shared;
    expect(messageOf(update, {})).toEqual({ '(body)': 'Mandá al menos un dato para cambiar.' });
    expect(messageOf(update, { firstName: undefined })).toEqual({ '(body)': 'Mandá al menos un dato para cambiar.' });
    expect(messageOf(update, { firstName: ' ' })).toEqual({ firstName: 'Escribí tu nombre.' });
    expect(messageOf(update, { lastName: 'a'.repeat(81) })).toEqual({ lastName: 'El apellido es demasiado largo.' });
    expect(update.parse({ firstName: ' Ana ', lastName: 'a'.repeat(80) })).toEqual({
      firstName: 'Ana',
      lastName: 'a'.repeat(80),
    });
    expect(change.safeParse({ currentPassword: 'a'.repeat(201), newPassword: user.password }).success).toBe(false);
    expect(change.parse({ currentPassword: 'a'.repeat(200), newPassword: user.password })).toMatchObject({
      currentPassword: 'a'.repeat(200),
    });
    expect(shared.deleteAccountRequestSchema.safeParse({ password: 'a'.repeat(201) }).success).toBe(false);
    expect(shared.deleteAccountRequestSchema.parse({ password: 'a'.repeat(200) })).toEqual({
      password: 'a'.repeat(200),
    });
  });

  it('[P-01] [E-01] [RNF-19] registering and editing a company', () => {
    const { registerCompanyRequestSchema: register, updateCompanyRequestSchema: update } = shared;
    expect(messageOf(register, {})).toEqual({
      name: 'Escribí el nombre de la empresa.',
      country: 'Elegí el país.',
      timeZone: 'Elegí la zona horaria.',
      contactName: 'Escribí el nombre del contacto de la empresa.',
      contactPhone: 'Escribí el teléfono del contacto.',
      contactEmail: 'Escribí el email del contacto.',
    });
    expect(
      messageOf(register, {
        ...company,
        name: 'a'.repeat(121),
        country: 'URY',
        timeZone: 'Mars/Olympus',
        contactName: 'a'.repeat(121),
        contactPhone: 'abc',
        contactEmail: 'x',
      }),
    ).toEqual({
      name: 'El nombre es demasiado largo.',
      country: 'Elegí el país de la lista.',
      timeZone: 'Elegí la zona horaria de la lista.',
      contactName: 'El nombre del contacto es demasiado largo.',
      contactPhone: 'Revisá el teléfono: solo números, espacios y el + del país.',
      contactEmail: 'Revisá el email del contacto: no parece válido.',
    });
    expect(messageOf(register, { ...company, name: ' ', contactName: '' })).toEqual({
      name: 'Escribí el nombre de la empresa.',
      contactName: 'Escribí el nombre del contacto de la empresa.',
    });
    expect(messageOf(register, { ...company, timeZone: 'America/' + 'a'.repeat(50) })).toEqual({
      timeZone: 'Elegí la zona horaria de la lista.',
    });
    // Cada problema de la zona horaria (largo y que no existe) dice lo mismo.
    const tooLong = shared.timeZoneSchema.safeParse('America/' + 'a'.repeat(50));
    expect(tooLong.error!.issues.map((issue) => issue.message)).toEqual([
      'Elegí la zona horaria de la lista.',
      'Elegí la zona horaria de la lista.',
    ]);
    expect(messageOf(register, { ...company, contactEmail: `${'a'.repeat(185)}@x.com` })).toEqual({
      contactEmail: 'El email del contacto es demasiado largo.',
    });
    for (const contactPhone of ['x099123', '099123x', '09912', '1'.repeat(31), '++59899123']) {
      expect(messageOf(register, { ...company, contactPhone }), contactPhone).toEqual({
        contactPhone: 'Revisá el teléfono: solo números, espacios y el + del país.',
      });
    }
    for (const country of ['U', 'U1', 'xUY', 'UYx']) {
      expect(messageOf(register, { ...company, country }), country).toEqual({ country: 'Elegí el país de la lista.' });
    }
    expect(
      register.parse({
        ...company,
        name: 'a'.repeat(120),
        contactName: ' Laura ',
        contactPhone: ' +598 (99) 555-444 ',
        contactEmail: ' Laura@Sur.UY ',
        country: ' uy ',
        timeZone: ' America/Montevideo ',
      }),
    ).toEqual({
      ...company,
      name: 'a'.repeat(120),
      contactName: 'Laura',
      contactPhone: '+598 (99) 555-444',
      contactEmail: 'laura@sur.uy',
    });
    expect(messageOf(update, {})).toEqual({ '(body)': 'Mandá al menos un dato para cambiar.' });
    expect(messageOf(update, { name: undefined })).toEqual({ '(body)': 'Mandá al menos un dato para cambiar.' });
    for (const field of Object.keys(company) as (keyof typeof company)[]) {
      expect(update.parse({ [field]: company[field] }), field).toEqual({ [field]: company[field] });
    }
  });

  it('[A-04] [RN-08] ids are positive whole numbers, as text', () => {
    const { idSchema: id } = shared;
    for (const valid of ['1', '9', '10', '9'.repeat(19)]) expect(id.safeParse(valid).success, valid).toBe(true);
    for (const invalid of ['0', '01', '-1', '1.5', 'x1', '1x', '9'.repeat(20), ' 1']) {
      expect(messageOf(id, invalid), invalid).toEqual({ '(body)': 'El id no es válido.' });
    }
    expect(messageOf(id, undefined)).toEqual({ '(body)': 'Falta el id.' });
  });

  it('[E-02] [E-08] lists and changes of members', () => {
    const { listMembersQuerySchema: list, updateMemberRequestSchema: update } = shared;
    expect(messageOf(list, { page: 'x' })).toEqual({ page: 'La página tiene que ser un número.' });
    expect(messageOf(list, { pageSize: 'x' })).toEqual({ pageSize: 'El tamaño de página tiene que ser un número.' });
    expect(messageOf(list, { pageSize: '101' })).toEqual({ pageSize: 'Pedí como mucho 100 por página.' });
    expect(list.parse({ pageSize: '100', page: '1' })).toEqual({ pageSize: 100, page: 1 });
    for (const bad of [{ page: '0' }, { pageSize: '0' }, { page: '1.5' }, { pageSize: '2.5' }]) {
      expect(list.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(list.parse({ status: 'INACTIVE' })).toMatchObject({ status: 'INACTIVE' });
    expect(messageOf(update, {})).toEqual({ '(body)': 'Mandá el rol o el estado para cambiar.' });
    expect(update.parse({ role: 'ADMIN' })).toEqual({ role: 'ADMIN' });
    expect(update.parse({ status: 'ACTIVE' })).toEqual({ status: 'ACTIVE' });
  });

  it('[A-01] [F-15] [RN-03] invitations', () => {
    const { createInvitationRequestSchema: create } = shared;
    expect(messageOf(create, { role: 'DRIVER' })).toEqual({
      name: 'Escribí el nombre de la persona que invitás.',
      mobilePhone: 'Escribí tu celular.',
    });
    expect(messageOf(create, { ...invitation, name: ' ' })).toEqual({
      name: 'Escribí el nombre de la persona que invitás.',
    });
    expect(messageOf(create, { ...invitation, name: 'a'.repeat(121) })).toEqual({
      name: 'El nombre es demasiado largo.',
    });
    expect(create.parse({ ...invitation, name: 'a'.repeat(120) })).toMatchObject({ name: 'a'.repeat(120) });
    for (const role of ['GUARDIAN', 'AUTHORIZED']) {
      expect(create.safeParse({ ...invitation, role }).error!.issues, role).toEqual([
        expect.objectContaining({
          code: 'custom',
          path: ['passengerId'],
          message: 'Elegí el pasajero de la familia.',
        }),
      ]);
      expect(create.parse({ ...invitation, role, passengerId: '3' })).toMatchObject({ role, passengerId: '3' });
    }
    for (const role of ['ADMIN', 'DRIVER']) {
      expect(create.safeParse({ ...invitation, role, passengerId: '3' }).error!.issues, role).toEqual([
        expect.objectContaining({
          code: 'custom',
          path: ['passengerId'],
          message: 'Solo se elige un pasajero al invitar a un responsable o a un autorizado.',
        }),
      ]);
    }
    expect(messageOf(shared.invitationTokenSchema, undefined)).toEqual({
      '(body)': 'Falta el link de la invitación.',
    });
    expect(messageOf(shared.invitationTokenSchema, 'a'.repeat(19))).toEqual({
      '(body)': 'El link de la invitación no es válido.',
    });
    expect(messageOf(shared.invitationTokenSchema, 'a'.repeat(201))).toEqual({
      '(body)': 'El link de la invitación no es válido.',
    });
    expect(shared.acceptInvitationRequestSchema.parse({ token })).toEqual({ token });
  });

  it('[E-09] change log filters', () => {
    const query = shared.listChangeLogQuerySchema;
    expect(query.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(query.parse({ entity: ' company_member ', entityId: '7', from: '2026-12-01', to: '2026-12-01' })).toEqual({
      entity: 'company_member',
      entityId: '7',
      from: '2026-12-01',
      to: '2026-12-01',
      page: 1,
      pageSize: 50,
    });
    expect(query.safeParse({ entityId: '7' }).error!.issues).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['entity'],
        message: 'Para ver un dato puntual, elegí también su tipo.',
      }),
    ]);
    expect(query.safeParse({ from: '2026-12-02', to: '2026-12-01' }).error!.issues).toEqual([
      expect.objectContaining({
        code: 'custom',
        path: ['to'],
        message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
      }),
    ]);
    // Con una sola de las dos fechas no hay rango que revisar.
    expect(messageOf(query, { from: '2026-12-02' })).toBe('accepted');
    expect(messageOf(query, { to: '2026-12-01' })).toBe('accepted');
    expect(messageOf(query, { entity: 'a'.repeat(41) })).toEqual({ entity: 'Elegí qué tipo de dato querés ver.' });
    expect(messageOf(query, { entity: 'a'.repeat(40) })).toBe('accepted');
    expect(messageOf(query, { entity: 'x', entityId: '1'.repeat(20) })).toEqual({ entityId: 'El id no es válido.' });
    expect(query.parse({ passengerId: '1'.repeat(19) })).toMatchObject({ passengerId: '1'.repeat(19) });
    for (const passengerId of ['1'.repeat(20), '-1', '1.5', '', 'a']) {
      expect(messageOf(query, { passengerId }), passengerId).toEqual({ passengerId: 'El pasajero no es válido.' });
    }
    expect(messageOf(query, { from: '2026-12-02', to: '2026-12-01' })).toEqual({
      to: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    });
    for (const day of ['2026-02-29', '2026-13-01', '26-12-01', '2026-12-1', ' 2026-12-01']) {
      expect(messageOf(query, { from: day }), day).toEqual({
        from: 'Revisá la fecha desde: tiene que ser AAAA-MM-DD.',
      });
      expect(messageOf(query, { to: day }), day).toEqual({ to: 'Revisá la fecha hasta: tiene que ser AAAA-MM-DD.' });
    }
    expect(messageOf(query, { from: 5 })).toEqual({ from: 'Revisá la fecha desde: tiene que ser AAAA-MM-DD.' });
    expect(messageOf(query, { from: '2028-02-29' })).toBe('accepted');
  });
});

describe('responses keep every field, with their types', () => {
  const at = '2026-12-16T12:00:00.000Z';
  const person = { id: '1', firstName: 'Ana', lastName: 'Pérez' };
  const tokens = { accessToken: 'a', refreshToken: 'r', accessTokenExpiresIn: 900 };
  const me = {
    id: '1',
    email: 'ana@test.local',
    firstName: 'Ana',
    lastName: 'Pérez',
    phone: '099',
    isSystemAdmin: false,
    hasPassword: true,
    activeCompanyId: null,
    companies: [
      { id: '2', name: 'Sur', status: 'SUSPENDED', roles: ['DRIVER', 'AUTHORIZED'], timeZone: 'America/Montevideo' },
    ],
  };
  const companyDto = {
    id: '2',
    name: 'Sur',
    country: 'UY',
    timeZone: 'America/Montevideo',
    taxId: null,
    contactName: 'Laura',
    contactPhone: '099',
    contactEmail: 'l@sur.uy',
    status: 'TRIAL',
    trialEndsOn: '2027-01-15',
    billingDay: 16,
    createdAt: at,
  };
  const member = {
    id: '3',
    userId: '1',
    firstName: 'Ana',
    lastName: 'Pérez',
    email: null,
    phone: '099',
    role: 'DRIVER',
    status: 'INACTIVE',
    deactivatedAt: at,
    createdAt: at,
  };
  const invitationDto = {
    id: '4',
    role: 'AUTHORIZED',
    name: 'Abuela',
    mobilePhone: '099',
    email: null,
    passenger: person,
    invitedBy: person,
    status: 'CANCELED',
    expiresAt: at,
    usedAt: null,
    canceledAt: at,
    createdAt: at,
  };

  const examples: [string, z.ZodType, unknown][] = [
    ['AuthTokens', shared.authTokensSchema, tokens],
    ['SessionResponse', shared.sessionResponseSchema, { tokens, me }],
    ['Company', shared.companySchema, companyDto],
    ['CompanySessionResponse', shared.companySessionResponseSchema, { tokens, me, company: companyDto }],
    ['Member', shared.memberSchema, member],
    [
      'MemberDetail',
      shared.memberDetailSchema,
      {
        ...member,
        routes: [
          { id: '5', name: 'Ida', direction: 'OUTBOUND', status: 'DRAFT' },
          { id: '6', name: 'Vuelta', direction: 'RETURN', status: 'INACTIVE' },
        ],
      },
    ],
    [
      'MemberList',
      shared.memberListSchema,
      {
        data: [
          { ...member, routes: [{ id: '5', name: 'Ida', direction: 'OUTBOUND', status: 'ACTIVE' }] },
          { ...member, id: '4', role: 'ADMIN', routes: [] },
        ],
        total: 2,
      },
    ],
    ['Invitation', shared.invitationSchema, invitationDto],
    ['InvitationList', shared.invitationListSchema, { data: [invitationDto], total: 1, validDays: 7 }],
    [
      'InvitationLinkResponse',
      shared.invitationLinkResponseSchema,
      { invitation: invitationDto, link: 'https://micros.app/invitation?token=x', whatsappText: 'Hola' },
    ],
    [
      'InvitationPreview',
      shared.invitationPreviewSchema,
      {
        company: { name: 'Sur', status: 'INACTIVE' },
        role: 'GUARDIAN',
        name: 'Marta',
        invitedBy: { firstName: 'Ana', lastName: 'Pérez' },
        passenger: { firstName: 'Tomás', lastName: 'Pérez' },
        status: 'EXPIRED',
        expiresAt: at,
      },
    ],
    [
      'VehicleList',
      shared.vehicleListSchema,
      {
        data: [
          {
            id: '3',
            licensePlate: 'SAA 1234',
            seats: 15,
            regularDriver: { id: '1', firstName: 'Juan', lastName: 'Gómez' },
            active: true,
            createdAt: at,
          },
          { id: '4', licensePlate: 'SBB 1', seats: 9, regularDriver: null, active: false, createdAt: at },
        ],
        total: 2,
      },
    ],
    [
      'DestinationList',
      shared.destinationListSchema,
      {
        data: [
          {
            id: '5',
            name: 'Colegio Alemán',
            addressLine: 'Av. Ricaldoni 2421',
            lat: -34.884123,
            lng: -56.1635,
            active: true,
            createdAt: at,
          },
        ],
        total: 1,
      },
    ],
    [
      'PlaceList',
      shared.placeListSchema,
      { data: [{ name: 'Club Biguá', addressLine: 'Av. Brasil 2800, Montevideo', lat: -34.9, lng: -56.15 }] },
    ],
    ['HealthResponse', shared.healthResponseSchema, { status: 'degraded', database: 'down' }],
    [
      'ChangeLogList',
      shared.changeLogListSchema,
      {
        data: [
          {
            id: '9',
            createdAt: at,
            author: 'Ana Pérez',
            user: { id: '1', firstName: 'Ana', lastName: 'Pérez', isSystemAdmin: false },
            entity: 'company_member',
            entityId: '4',
            passengerId: '7',
            passengerName: 'Valentina Silva',
            familyName: null,
            memberName: 'Juan Gómez',
            action: 'DEACTIVATE',
            before: { status: 'ACTIVE' },
            after: { status: 'INACTIVE', unassignedRouteIds: ['5'] },
          },
          {
            id: '8',
            createdAt: at,
            author: 'Admin MICROS',
            user: { id: '2', firstName: 'Admin', lastName: 'MICROS', isSystemAdmin: true },
            entity: 'company',
            entityId: '3',
            passengerId: null,
            passengerName: null,
            familyName: null,
            memberName: null,
            action: 'ENTER',
            before: null,
            after: { asSystemAdmin: true },
          },
          {
            id: '7',
            createdAt: at,
            author: 'Sistema',
            user: null,
            entity: 'fee_payment',
            entityId: '3',
            passengerId: null,
            passengerName: null,
            familyName: 'Familia Silva',
            memberName: null,
            action: 'UPDATE',
            before: { status: 'TRIAL' },
            after: { status: 'ACTIVE' },
          },
        ],
        total: 3,
      },
    ],
    [
      'ErrorResponse',
      shared.errorResponseSchema,
      { error: { code: 'VALIDATION_ERROR', message: 'Revisá', fields: { email: 'x' }, requestId: 'r' } },
    ],
  ];

  it.each(examples)('%s', (_name, schema, example) => {
    expect(schema.parse(example)).toEqual(example);
  });

  it('every value of each enum is accepted', () => {
    for (const status of ['TRIAL', 'ACTIVE', 'SUSPENDED', 'INACTIVE']) {
      expect(shared.companyStatusSchema.parse(status)).toBe(status);
      expect(shared.companySchema.parse({ ...companyDto, status }).status).toBe(status);
      expect(shared.meResponseSchema.parse({ ...me, companies: [{ ...me.companies[0], status }] })).toBeTruthy();
    }
    for (const action of ['CREATE', 'UPDATE', 'DEACTIVATE', 'CORRECTION', 'PAYMENT', 'UNDO', 'ENTER']) {
      expect(shared.changeLogActionSchema.parse(action)).toBe(action);
    }
    expect(() => shared.changeLogActionSchema.parse('DELETE')).toThrow();
    for (const status of ['PENDING', 'ACCEPTED', 'EXPIRED', 'CANCELED']) {
      expect(shared.invitationSchema.parse({ ...invitationDto, status }).status).toBe(status);
    }
    expect(shared.healthResponseSchema.parse({ status: 'ok', database: 'up' })).toEqual({
      status: 'ok',
      database: 'up',
    });
    expect(shared.companySchema.safeParse({ ...companyDto, trialEndsOn: '2027-1-15' }).success).toBe(false);
    for (const trialEndsOn of ['x2027-01-15', '2027-01-15x', '20270-01-15', '2027-01-150', 'aaaa-bb-cc']) {
      expect(shared.companySchema.safeParse({ ...companyDto, trialEndsOn }).success, trialEndsOn).toBe(false);
    }
  });
});
