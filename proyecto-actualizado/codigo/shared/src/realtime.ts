import { z } from 'zod';
import { notificationSchema } from './notifications';
import { tripStatusSchema } from './trips';

/**
 * Tiempo real (doc 8, «Tiempo real (Socket.IO)»). Una conexión por usuario, con el token de acceso en
 * `auth: { token }`. El servidor la suma solo a sus salas; el cliente no elige ninguna.
 */
export const realtimeEvents = {
  /** A la empresa (sala `company:{id}`, E-10). */
  tripStarted: 'trip:started',
  tripFinished: 'trip:finished',
  tripLocation: 'trip:location',
  /** A cada familiar (sala `user:{id}`), solo de sus hijos (RN-26, RN-50). */
  trackingLocation: 'tracking:location',
  trackingStatus: 'tracking:status',
  /** A cada persona (sala `user:{id}`): un aviso nuevo en su bandeja, o uno que se retiró (F-12, N-16). */
  notificationNew: 'notification:new',
  notificationWithdrawn: 'notification:withdrawn',
} as const;

/** Por qué el servidor no acepta o corta la conexión: los mismos códigos que la API. */
export const realtimeErrorSchema = z.object({ code: z.string(), message: z.string() }).meta({ id: 'RealtimeError' });

const positionShape = {
  lat: z.number(),
  lng: z.number(),
  speed: z.number().nullable(),
  heading: z.number().int().nullable(),
  capturedAt: z.iso.datetime(),
};

/** `trip:started` y `trip:finished`: la flota vuelve a pedir `GET /trips/in-progress` (E-10). */
export const tripChangeEventSchema = z
  .object({ tripId: z.string(), status: tripStatusSchema })
  .meta({ id: 'TripChangeEvent' });

/** `trip:location`: el último punto del GPS de un viaje en curso (E-10). */
export const tripLocationEventSchema = z
  .object({ tripId: z.string(), ...positionShape })
  .meta({ id: 'TripLocationEvent' });

/**
 * `tracking:location`: la posición del micro, solo a quien tiene un hijo en su ventana (F-05, RN-50).
 * `passengerIds` son sus hijos en ese viaje.
 */
export const trackingLocationEventSchema = z
  .object({ tripId: z.string(), passengerIds: z.array(z.string()), ...positionShape })
  .meta({ id: 'TrackingLocationEvent' });

/** `tracking:status`: cambió el viaje de sus hijos; la app vuelve a pedir `GET /tracking/passengers/:id` (F-04). */
export const trackingStatusEventSchema = z
  .object({ tripId: z.string(), passengerIds: z.array(z.string()) })
  .meta({ id: 'TrackingStatusEvent' });

/** `notification:new`: el aviso, igual que en `GET /notifications` (F-12). */
export const notificationNewEventSchema = notificationSchema.meta({ id: 'NotificationNewEvent' });

/** `notification:withdrawn`: avisos que salen de la bandeja, por ejemplo cuando se corrige una marca (N-16). */
export const notificationWithdrawnEventSchema = z
  .object({ ids: z.array(z.string()) })
  .meta({ id: 'NotificationWithdrawnEvent' });

export type NotificationNewEvent = z.infer<typeof notificationNewEventSchema>;
export type NotificationWithdrawnEvent = z.infer<typeof notificationWithdrawnEventSchema>;
export type RealtimeError = z.infer<typeof realtimeErrorSchema>;
export type TripChangeEvent = z.infer<typeof tripChangeEventSchema>;
export type TripLocationEvent = z.infer<typeof tripLocationEventSchema>;
export type TrackingLocationEvent = z.infer<typeof trackingLocationEventSchema>;
export type TrackingStatusEvent = z.infer<typeof trackingStatusEventSchema>;
