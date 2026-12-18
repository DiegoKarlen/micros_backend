import { z } from 'zod';
import { idSchema } from './companies';
import { pageSchema, pageSizeSchema } from './members';

/** DRAFT: el borrador del asistente (R-04). Un recorrido se desactiva, no se borra si tuvo viajes (R-17). */
export const routeStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']);
export const routeDirectionSchema = z.enum(['OUTBOUND', 'RETURN'], { error: 'Elegí ida o vuelta.' });

const timeSchema = z
  .string({ error: 'Elegí la hora.' })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escribí la hora así: 07:30.');
const dateSchema = z.iso.date('Elegí una fecha.');
const weekdaySchema = z.number().int().min(1).max(7);
const weekdaysSchema = z
  .array(weekdaySchema, { error: 'Elegí al menos un día.' })
  .min(1, 'Elegí al menos un día.')
  .transform((days) => [...new Set(days)].sort())
  .describe('1 (lunes) a 7 (domingo)');
const nameSchema = z
  .string({ error: 'Escribí el nombre del recorrido.' })
  .trim()
  .min(1)
  .max(100, 'El nombre puede tener hasta 100 letras.');
const stopNameSchema = z
  .string({ error: 'Escribí el nombre de la parada.' })
  .trim()
  .min(1)
  .max(80, 'El nombre puede tener hasta 80 letras.');
const locationSchema = z.object({
  addressLine: z
    .string({ error: 'Escribí la dirección.' })
    .trim()
    .min(1)
    .max(255, 'La dirección puede tener hasta 255 letras.'),
  lat: z.number({ error: 'Elegí el lugar en el mapa.' }).min(-90).max(90),
  lng: z.number({ error: 'Elegí el lugar en el mapa.' }).min(-180).max(180),
});

const someField = (body: object) => Object.values(body).some((value) => value !== undefined);
const distinct = (values: string[]) => new Set(values).size === values.length;

/** GET /routes: por estado, destino, conductor y día, paginado (R-17). */
export const listRoutesQuerySchema = z
  .object({
    status: routeStatusSchema.optional(),
    destinationId: idSchema.optional(),
    driverId: idSchema.optional(),
    weekday: z.coerce.number().int().min(1).max(7).optional().describe('1 (lunes) a 7 (domingo)'),
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .meta({ id: 'ListRoutesQuery' });

/** POST /routes: un borrador; con roundTrip, la ida y la vuelta enlazadas (R-04, R-05). */
export const createRouteRequestSchema = z
  .object({
    name: nameSchema.default('Recorrido nuevo'),
    roundTrip: z.boolean().default(true).describe('Crea la ida y la vuelta'),
    direction: routeDirectionSchema.default('OUTBOUND').describe('Solo si no es ida y vuelta'),
  })
  .meta({ id: 'CreateRouteRequest' });

/** PATCH /routes/:id (R-06, R-07). */
export const updateRouteRequestSchema = z
  .object({
    name: nameSchema.optional(),
    weekdays: weekdaysSchema.optional(),
    departureTime: timeSchema.optional(),
    vehicleId: idSchema.nullable().optional(),
    driverId: idSchema.nullable().optional(),
    wizardStep: z.number().int().min(1).max(5).optional().describe('Por qué paso va el borrador'),
  })
  .refine(someField, { message: 'Mandá algún dato del recorrido para cambiar.' })
  .meta({ id: 'UpdateRouteRequest' });

/** PUT /routes/:id/destinations: la lista entera, en orden (R-12). */
export const setRouteDestinationsRequestSchema = z
  .object({
    destinations: z
      .array(
        z.object({
          destinationId: idSchema,
          entryTime: timeSchema.nullable().default(null),
          departureTime: timeSchema.nullable().default(null),
        }),
      )
      .min(1, 'Elegí al menos un destino.')
      .max(10, 'Un recorrido puede tener hasta 10 destinos.')
      .refine((list) => distinct(list.map((one) => one.destinationId)), { message: 'Hay un destino repetido.' }),
  })
  .meta({ id: 'SetRouteDestinationsRequest' });

const passengerIdsSchema = z
  .array(idSchema)
  .max(99, 'Elegí hasta 99 pasajeros por vez.')
  .transform((ids) => [...new Set(ids)]);

/** POST /routes/:id/passengers: con fechas opcionales (R-08). */
export const assignPassengersRequestSchema = z
  .object({
    passengerIds: passengerIdsSchema.refine((ids) => ids.length > 0, { message: 'Elegí al menos un pasajero.' }),
    startDate: dateSchema.nullable().default(null).describe('Nulo: desde hoy'),
    endDate: dateSchema.nullable().default(null).describe('Nulo: sin fin'),
  })
  .refine((body) => !body.startDate || !body.endDate || body.startDate <= body.endDate, {
    path: ['endDate'],
    message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
  })
  .meta({ id: 'AssignPassengersRequest' });

/** PATCH /routes/:id/passengers/:passengerId (R-08). */
export const updateAssignmentRequestSchema = z
  .object({ startDate: dateSchema.nullable().optional(), endDate: dateSchema.nullable().optional() })
  .refine(someField, { message: 'Mandá la fecha desde o la fecha hasta.' })
  .meta({ id: 'UpdateAssignmentRequest' });

/** PUT /routes/:id/stops/order: todas las paradas, en el orden nuevo (R-01). */
export const setStopOrderRequestSchema = z
  .object({ stopIds: z.array(idSchema).min(1, 'Mandá las paradas en el orden nuevo.') })
  .meta({ id: 'SetStopOrderRequest' });

/** POST /routes/:id/stops: una parada a mano, con quienes suben ahí (R-16). */
export const createStopRequestSchema = z
  .object({ name: stopNameSchema, ...locationSchema.shape, passengerIds: passengerIdsSchema.default([]) })
  .meta({ id: 'CreateStopRequest' });

/** PATCH /routes/:id/stops/:stopId (R-06, R-16). */
export const updateStopRequestSchema = z
  .object({
    name: stopNameSchema.optional(),
    location: locationSchema.optional().describe('Dirección y punto juntos. La parada queda fija ahí'),
    estimatedTime: timeSchema.optional(),
  })
  .refine(someField, { message: 'Mandá algún dato de la parada para cambiar.' })
  .meta({ id: 'UpdateStopRequest' });

/** GET /routes/:id/day?date=AAAA-MM-DD (R-15). */
export const routeDayQuerySchema = z.object({ date: dateSchema }).meta({ id: 'RouteDayQuery' });

const personSchema = z.object({ id: z.string(), firstName: z.string(), lastName: z.string() });
const pointShape = { name: z.string(), addressLine: z.string(), lat: z.number(), lng: z.number() };
const clockTimeSchema = z.string().describe('HH:MM, en la hora de la empresa');

/** Un recorrido en la lista (R-17). */
export const routeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    direction: routeDirectionSchema,
    weekdays: z.array(z.number().int()).describe('1 (lunes) a 7 (domingo)'),
    departureTime: clockTimeSchema,
    status: routeStatusSchema,
    wizardStep: z.number().int().nullable().describe('Por qué paso va el borrador'),
    pairedRouteId: z.string().nullable().describe('La vuelta de una ida y al revés (R-05)'),
    vehicle: z.object({ id: z.string(), licensePlate: z.string(), seats: z.number().int() }).nullable(),
    driver: personSchema.nullable(),
    destinations: z.array(z.object({ id: z.string(), name: z.string() })),
    passengerCount: z.number().int(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Route' });

export const routeListSchema = z
  .object({ data: z.array(routeSchema), total: z.number().int() })
  .meta({ id: 'RouteList' });

const occupancySchema = z.object({
  peak: z.number().int().describe('Cuántos van en el tramo más lleno'),
  seats: z.number().int().nullable().describe('Lugares del vehículo. Nulo si no tiene'),
  overCapacity: z.boolean().describe('Hay más pasajeros que lugares: se avisa, no se impide (RN-34)'),
});

/** El recorrido completo (R-01, R-03, R-06, R-10, R-12). */
export const routeDetailSchema = routeSchema
  .extend({
    destinations: z.array(
      z.object({
        id: z.string(),
        ...pointShape,
        entryTime: clockTimeSchema.nullable(),
        departureTime: clockTimeSchema.nullable(),
        estimatedTime: clockTimeSchema,
      }),
    ),
    stops: z
      .array(
        z.object({
          id: z.string(),
          ...pointShape,
          manual: z.boolean().describe('Fija: creada o movida por la empresa (R-16)'),
          estimatedTime: clockTimeSchema,
          passengers: z.array(personSchema),
        }),
      )
      .describe('En orden. En la ida van antes que los destinos; en la vuelta, después'),
    withoutStop: z
      .array(personSchema)
      .describe('Asignados que ningún día de este recorrido van a uno de sus destinos (R-13)'),
    occupancy: occupancySchema.describe('La del día con más pasajeros'),
  })
  .meta({ id: 'RouteDetail' });

/** Un pasajero asignado, con sus fechas (R-08). */
export const routeAssignmentListSchema = z
  .object({
    data: z.array(
      z.object({
        passenger: personSchema,
        startDate: z.iso.date().nullable(),
        endDate: z.iso.date().nullable(),
      }),
    ),
    total: z.number().int(),
  })
  .meta({ id: 'RouteAssignmentList' });

/** Cómo queda el recorrido un día (R-15): por dónde pasa, en orden, y cuántos van en cada tramo. */
export const routeDaySchema = z
  .object({
    date: z.iso.date(),
    operates: z.boolean().describe('Si ese día de la semana sale'),
    departureTime: clockTimeSchema,
    points: z.array(
      z.object({
        type: z.enum(['STOP', 'DESTINATION']),
        id: z.string().nullable().describe('Nulo si es una parada solo por ese día (RN-27)'),
        ...pointShape,
        estimatedTime: clockTimeSchema,
        passengers: z.array(personSchema.extend({ absent: z.boolean() })),
        onBoard: z.number().int().describe('Cuántos van en el tramo que sale de acá (R-10)'),
      }),
    ),
    occupancy: occupancySchema,
  })
  .meta({ id: 'RouteDay' });

export type RouteStatus = z.infer<typeof routeStatusSchema>;
export type RouteDirection = z.infer<typeof routeDirectionSchema>;
export type ListRoutesQuery = z.infer<typeof listRoutesQuerySchema>;
export type CreateRouteRequest = z.infer<typeof createRouteRequestSchema>;
export type UpdateRouteRequest = z.infer<typeof updateRouteRequestSchema>;
export type SetRouteDestinationsRequest = z.infer<typeof setRouteDestinationsRequestSchema>;
export type AssignPassengersRequest = z.infer<typeof assignPassengersRequestSchema>;
export type UpdateAssignmentRequest = z.infer<typeof updateAssignmentRequestSchema>;
export type SetStopOrderRequest = z.infer<typeof setStopOrderRequestSchema>;
export type CreateStopRequest = z.infer<typeof createStopRequestSchema>;
export type UpdateStopRequest = z.infer<typeof updateStopRequestSchema>;
export type Route = z.infer<typeof routeSchema>;
export type RouteList = z.infer<typeof routeListSchema>;
export type RouteDetail = z.infer<typeof routeDetailSchema>;
export type RouteAssignmentList = z.infer<typeof routeAssignmentListSchema>;
export type RouteDay = z.infer<typeof routeDaySchema>;
