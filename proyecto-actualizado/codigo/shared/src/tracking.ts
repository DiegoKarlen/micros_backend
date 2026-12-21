import { z } from 'zod';
import { tripPassengerStatusSchema, tripPositionSchema, tripStatusSchema } from './trips';
import { routeDirectionSchema } from './routes';

const placeFields = {
  name: z.string(),
  addressLine: z.string(),
  lat: z.number(),
  lng: z.number(),
  estimatedTime: z.string().nullable().describe('HH:MM'),
  passedAt: z.iso.datetime().nullable().describe('Cuándo pasó: la marca del pasajero o «Llegué a» / «Salí de»'),
};

/**
 * Un punto de la línea de tiempo de la familia (F-08). Solo su parada y su destino tienen nombre y
 * dirección; las paradas de otros pasajeros vienen agrupadas, sin datos (RN-26).
 */
export const trackingTimelineItemSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('START'), startedAt: z.iso.datetime() }),
  z.object({ type: z.literal('HOME'), ...placeFields }),
  z.object({ type: z.literal('DESTINATION'), ...placeFields }),
  z.object({
    type: z.literal('OTHER_STOPS'),
    count: z.number().int().describe('Paradas de otros pasajeros seguidas'),
    passed: z.number().int().describe('Cuántas de ellas ya pasó'),
  }),
]);

/** GET /tracking/passengers/:passengerId: lo que ve la familia de su hijo hoy (F-04 a F-10, RN-26, RN-50). */
export const trackingSchema = z
  .object({
    passenger: z.object({ id: z.string(), firstName: z.string() }),
    date: z.string().describe('Hoy, AAAA-MM-DD, en la zona de la empresa'),
    phrase: z.string().describe('Lo que pasa, en una frase para mostrar en grande (F-04)'),
    trip: z
      .object({
        id: z.string(),
        direction: routeDirectionSchema,
        status: tripStatusSchema,
        passengerStatus: tripPassengerStatusSchema,
        inWindow: z.boolean().describe('Dentro de la ventana de seguimiento (RN-50): solo ahí viene la posición'),
        driver: z.object({ firstName: z.string(), lastName: z.string(), phone: z.string() }),
        vehicle: z.object({ licensePlate: z.string() }),
        position: tripPositionSchema.nullable().describe('null fuera de la ventana o sin puntos del GPS todavía'),
        remaining: z
          .object({
            meters: z.number().int(),
            minutes: z.number().int(),
            to: z.enum(['HOME', 'DESTINATION']).describe('Hasta su parada o hasta su destino'),
          })
          .nullable()
          .describe(
            'Cuánto falta por las calles, en el orden del recorrido y con las paradas que faltan antes (F-07). null fuera de la ventana o sin posición',
          ),
        timeline: z.array(trackingTimelineItemSchema),
      })
      .nullable()
      .describe('El viaje de hoy en el que va (el en curso, o si no el último); null si todavía no hubo'),
  })
  .meta({ id: 'Tracking' });

export type TrackingTimelineItem = z.infer<typeof trackingTimelineItemSchema>;
export type Tracking = z.infer<typeof trackingSchema>;
