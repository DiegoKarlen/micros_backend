import { z } from 'zod';
import { idSchema } from './companies';
import { dayFilterSchema } from './change-log';
import { pageSchema, pageSizeSchema } from './members';
import { routeDirectionSchema } from './routes';

/** IN_PROGRESS hasta terminar (V-09), cancelar (V-10) o que se cierre solo al otro día (RN-45). */
export const tripStatusSchema = z.enum(['IN_PROGRESS', 'FINISHED', 'CANCELED', 'AUTO_CLOSED']);
/** Dónde está cada pasajero en el viaje (RN-42). NOT_RIDING: tiene una ausencia ese día (RN-41). */
export const tripPassengerStatusSchema = z.enum(['PENDING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'NOT_RIDING']);

const personSchema = z.object({ id: z.string(), firstName: z.string(), lastName: z.string() });

/** POST /trips (V-02). `clientId` lo arma el celular: si el pedido llega dos veces, el viaje es uno solo (V-03, V-13). */
export const startTripRequestSchema = z
  .object({
    routeId: idSchema,
    clientId: z.uuid({ error: 'Falta el identificador del viaje en el celular.' }),
  })
  .meta({ id: 'StartTripRequest' });

/** GET /trips/today (V-01, V-11): los recorridos de hoy del conductor, por hora de salida. */
export const todayTripsSchema = z
  .object({
    date: z.iso.date().describe('Hoy, en la zona horaria de la empresa'),
    data: z.array(
      z.object({
        route: z.object({
          id: z.string(),
          name: z.string(),
          direction: routeDirectionSchema,
          departureTime: z.string().describe('HH:MM'),
        }),
        passengers: z.number().int().describe('Los que van hoy, sin contar a los que no viajan'),
        notRiding: z.number().int().describe('Los que tienen una ausencia hoy (V-11)'),
        tripId: z.string().nullable().describe('El viaje en curso: «Seguir viaje». Nulo: «Iniciar viaje»'),
      }),
    ),
  })
  .meta({ id: 'TodayTrips' });

/** GET /trips/:id (V-04): la foto del viaje que se tomó al iniciar (RN-41), con el estado de cada pasajero. */
export const tripSchema = z
  .object({
    id: z.string(),
    route: z.object({ id: z.string(), name: z.string() }),
    direction: routeDirectionSchema,
    date: z.iso.date(),
    status: tripStatusSchema,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    cancellationReason: z.string().nullable().describe('Si se canceló, el motivo (V-10)'),
    vehicle: z.object({ id: z.string(), licensePlate: z.string(), seats: z.number().int() }),
    driver: personSchema,
    stops: z
      .array(
        z.object({
          id: z.string(),
          type: z.enum(['ADDRESS', 'DESTINATION']),
          name: z.string(),
          addressLine: z.string(),
          lat: z.number(),
          lng: z.number(),
          estimatedTime: z.string().nullable().describe('HH:MM'),
          arrivedAt: z.iso.datetime().nullable().describe('«Llegué a [destino]» (V-08)'),
          departedAt: z.iso.datetime().nullable().describe('«Salí de [destino]» (V-18)'),
        }),
      )
      .describe('En el orden del viaje'),
    passengers: z.array(
      z.object({
        id: z.string().describe('El pasajero en este viaje: es el que llevan las marcas'),
        passenger: personSchema,
        homeStopId: z.string(),
        destinationStopId: z.string(),
        status: tripPassengerStatusSchema,
      }),
    ),
  })
  .meta({ id: 'Trip' });

export type TripStatus = z.infer<typeof tripStatusSchema>;
export type TripPassengerStatus = z.infer<typeof tripPassengerStatusSchema>;
export type StartTripRequest = z.infer<typeof startTripRequestSchema>;
export type TodayTrips = z.infer<typeof todayTripsSchema>;
export type Trip = z.infer<typeof tripSchema>;

/** Lo que marca el conductor por pasajero (RN-42). «Bajó» en la ida es con «Llegué a [destino]» (RN-47). */
export const markStatusSchema = z.enum(['BOARDED', 'NO_SHOW', 'DROPPED_OFF'], {
  error: 'Elegí Subió, No está o Bajó.',
});

/** POST /trips/:id/marks (V-05, V-06, V-07, V-13): las marcas, también las que esperaban en la cola sin señal. */
export const tripMarksRequestSchema = z
  .object({
    marks: z
      .array(
        z.object({
          tripPassengerId: idSchema,
          status: markStatusSchema,
          clientId: z.uuid({ error: 'Falta el identificador de la marca en el celular.' }),
          capturedAt: z.iso.datetime({ error: 'Falta cuándo se marcó.' }).describe('Cuándo terminó la barra de espera'),
          correctsMarkId: idSchema.optional().describe('La marca que corrige (V-06)'),
        }),
      )
      .min(1, 'Mandá al menos una marca.')
      .max(500, 'Mandá hasta 500 marcas por vez.'),
  })
  .meta({ id: 'TripMarksRequest' });

/** «Llegué a» y «Salí de» (V-08, V-18). `capturedAt`: cuándo terminó la barra, si venía de la cola sin señal. */
export const tripStopActionRequestSchema = z
  .object({ capturedAt: z.iso.datetime({ error: 'La hora no es válida.' }).optional() })
  .meta({ id: 'TripStopActionRequest' });

/** POST /trips/:id/cancel (V-10). */
export const cancelTripRequestSchema = z
  .object({
    reason: z
      .string({ error: 'El motivo tiene que ser un texto.' })
      .trim()
      .max(255, 'El motivo puede tener hasta 255 letras.')
      .optional()
      .describe('Opcional'),
  })
  .meta({ id: 'CancelTripRequest' });

/** Lo que devuelve un lote de marcas: el viaje como quedó y las que no se aplicaron, con el motivo. */
export const tripMarksResultSchema = z
  .object({
    trip: tripSchema,
    rejected: z
      .array(z.object({ clientId: z.string(), code: z.string(), message: z.string() }))
      .describe('No se guardaron: la app no las vuelve a mandar y le muestra el motivo al conductor'),
  })
  .meta({ id: 'TripMarksResult' });

/** GET /trips/:id/pending (V-09, RN-44): lo que quedó sin marcar, para la confirmación de terminar. */
export const tripPendingSchema = z
  .object({
    passengers: z
      .array(
        z.object({
          id: z.string().describe('El pasajero en el viaje'),
          passenger: personSchema,
          stop: z.object({ id: z.string(), name: z.string() }).describe('Dónde falta marcarlo'),
          missing: z.enum(['BOARDING', 'DROP_OFF']).describe('BOARDING: Subió o No está. DROP_OFF: Bajó'),
        }),
      )
      .describe('En el orden del viaje'),
    destinations: z
      .array(z.object({ id: z.string(), name: z.string() }))
      .describe('Sin «Llegué a» (ida) o sin «Salí de» (vuelta)'),
  })
  .meta({ id: 'TripPending' });

export type MarkStatus = z.infer<typeof markStatusSchema>;
export type TripMarksRequest = z.infer<typeof tripMarksRequestSchema>;
export type TripStopActionRequest = z.infer<typeof tripStopActionRequestSchema>;
export type CancelTripRequest = z.infer<typeof cancelTripRequestSchema>;
export type TripMarksResult = z.infer<typeof tripMarksResultSchema>;
export type TripPending = z.infer<typeof tripPendingSchema>;

const latSchema = z
  .number({ error: 'La latitud tiene que ser un número.' })
  .min(-90, 'La latitud va de -90 a 90.')
  .max(90, 'La latitud va de -90 a 90.');
const lngSchema = z
  .number({ error: 'La longitud tiene que ser un número.' })
  .min(-180, 'La longitud va de -180 a 180.')
  .max(180, 'La longitud va de -180 a 180.');

/**
 * POST /trips/:id/locations: un lote de puntos del GPS (V-12). Sin señal, el celular los guarda y
 * los manda después, en orden (V-13). Un punto con un `capturedAt` ya guardado no se guarda de nuevo.
 */
export const tripLocationsRequestSchema = z
  .object({
    points: z
      .array(
        z.object({
          lat: latSchema,
          lng: lngSchema,
          accuracyM: z
            .number()
            .min(0, 'La precisión no puede ser negativa.')
            .optional()
            .describe('Precisión en metros'),
          speed: z
            .number()
            .min(0, 'La velocidad no puede ser negativa.')
            .max(999, 'La velocidad no es válida.')
            .optional()
            .describe('Velocidad en km/h'),
          heading: z
            .number()
            .min(0, 'El rumbo va de 0 a 360.')
            .max(360, 'El rumbo va de 0 a 360.')
            .optional()
            .describe('Rumbo en grados'),
          capturedAt: z.iso.datetime({ error: 'Falta cuándo se tomó el punto.' }),
        }),
        { error: 'Mandá los puntos en una lista.' },
      )
      .min(1, 'Mandá al menos un punto.')
      .max(500, 'Mandá hasta 500 puntos por vez.'),
  })
  .meta({ id: 'TripLocationsRequest' });

/** Cuántos puntos del lote quedaron guardados: los repetidos o los de después de terminar no cuentan. */
export const tripLocationsResultSchema = z.object({ saved: z.number().int() }).meta({ id: 'TripLocationsResult' });

/** GET /trips/:id/locations: el camino recorrido, en orden, con kilómetros y duración (H-01). */
export const tripPathSchema = z
  .object({
    points: z.array(z.object({ lat: z.number(), lng: z.number(), capturedAt: z.iso.datetime() })),
    distanceKm: z.number().describe('Kilómetros recorridos, con un decimal'),
    durationMinutes: z.number().int().describe('Desde que empezó hasta que terminó (o hasta ahora, si sigue)'),
  })
  .meta({ id: 'TripPath' });

export type TripLocationsRequest = z.infer<typeof tripLocationsRequestSchema>;
export type TripLocationsResult = z.infer<typeof tripLocationsResultSchema>;
export type TripPath = z.infer<typeof tripPathSchema>;

/**
 * GET /trips: el historial (V-16, H-07). Fechas del viaje (en la zona de la empresa), las dos incluidas.
 * El conductor ve solo los suyos: para él, `driverId` no cambia nada.
 */
const tripFilters = {
  from: dayFilterSchema('Revisá la fecha desde: tiene que ser AAAA-MM-DD.').optional(),
  to: dayFilterSchema('Revisá la fecha hasta: tiene que ser AAAA-MM-DD.').optional(),
  routeId: idSchema.optional(),
  destinationId: idSchema.optional(),
  driverId: idSchema.optional(),
};
const fromBeforeTo = (query: { from?: string; to?: string }) => !query.from || !query.to || query.from <= query.to;
const toAfterFrom = { path: ['to'], message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.' };

export const listTripsQuerySchema = z
  .object({ ...tripFilters, page: pageSchema, pageSize: pageSizeSchema })
  .refine(fromBeforeTo, toAfterFrom)
  .meta({ id: 'ListTripsQuery' });

/** GET /trips/export (H-07): los mismos filtros del historial, sin páginas: baja todo lo filtrado. */
export const exportTripsQuerySchema = z
  .object(tripFilters)
  .refine(fromBeforeTo, toAfterFrom)
  .meta({ id: 'ExportTripsQuery' });

/** Un viaje del historial: cuándo, quién y cuántos pasajeros quedaron en cada estado. */
export const tripSummarySchema = z
  .object({
    id: z.string(),
    route: z.object({ id: z.string(), name: z.string() }),
    direction: routeDirectionSchema,
    date: z.string().describe('AAAA-MM-DD, en la zona de la empresa'),
    status: tripStatusSchema,
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
    driver: personSchema.describe('Aunque ya no esté en la empresa (RN-73)'),
    vehicle: z.object({ id: z.string(), licensePlate: z.string() }),
    passengers: z
      .object({
        boarded: z.number().int().describe('Subieron (también los que ya bajaron)'),
        noShow: z.number().int().describe('No estaban'),
        notRiding: z.number().int().describe('No viajaban (ausencia)'),
        unmarked: z.number().int().describe('Quedaron sin marcar'),
      })
      .describe('Cuántos quedaron en cada estado'),
  })
  .meta({ id: 'TripSummary' });

/** El historial, del más nuevo al más viejo, paginado. */
export const tripListSchema = z
  .object({ data: z.array(tripSummarySchema), total: z.number().int() })
  .meta({ id: 'TripList' });

export type ListTripsQuery = z.infer<typeof listTripsQuerySchema>;
export type ExportTripsQuery = z.infer<typeof exportTripsQuerySchema>;
export type TripSummary = z.infer<typeof tripSummarySchema>;
export type TripList = z.infer<typeof tripListSchema>;

/** La última posición del vehículo, del GPS del conductor (V-12). */
export const tripPositionSchema = z
  .object({
    lat: z.number(),
    lng: z.number(),
    speed: z.number().nullable().describe('km/h'),
    heading: z.number().int().nullable().describe('Grados'),
    capturedAt: z.iso.datetime(),
  })
  .meta({ id: 'TripPosition' });

/** GET /trips/in-progress: la flota en vivo de la empresa (E-10), cada viaje con su progreso y su posición. */
export const fleetSchema = z
  .object({
    data: z.array(
      tripSummarySchema.extend({
        position: tripPositionSchema.nullable().describe('null: todavía no llegó ningún punto del GPS'),
      }),
    ),
  })
  .meta({ id: 'Fleet' });

/** GET /admin/trips-in-progress: los viajes en curso de todas las empresas, con su empresa (P-13). */
export const adminFleetSchema = z
  .object({
    data: z.array(
      tripSummarySchema.extend({
        company: z.object({ id: z.string(), name: z.string() }),
        position: tripPositionSchema.nullable().describe('null: todavía no llegó ningún punto del GPS'),
      }),
    ),
  })
  .meta({ id: 'AdminFleet' });

/** Filtro por empresa del mapa del administrador del sistema (P-13). */
export const adminFleetQuerySchema = z.object({ companyId: idSchema.optional() }).meta({ id: 'AdminFleetQuery' });

export type AdminFleet = z.infer<typeof adminFleetSchema>;
export type AdminFleetQuery = z.infer<typeof adminFleetQuerySchema>;
export type TripPosition = z.infer<typeof tripPositionSchema>;
export type Fleet = z.infer<typeof fleetSchema>;
