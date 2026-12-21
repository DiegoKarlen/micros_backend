import { z } from 'zod';
import { idSchema } from './companies';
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
