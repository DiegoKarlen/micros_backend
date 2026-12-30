import { z } from 'zod';
import { idSchema } from './companies';
import { pageSchema, pageSizeSchema } from './members';

/** Dónde está instalada la app (A-12). */
export const devicePlatformSchema = z.enum(['ANDROID', 'IOS', 'WEB'], { error: 'Elegí el tipo de dispositivo.' });

/** POST /me/devices: el token de push de este celular, para esta sesión (A-12). */
export const registerDeviceRequestSchema = z
  .object({
    pushToken: z
      .string({ error: 'Falta el token de push.' })
      .trim()
      .min(1)
      .max(255, 'El token de push puede tener hasta 255 letras.'),
    platform: devicePlatformSchema,
  })
  .meta({ id: 'RegisterDeviceRequest' });

/** Los tipos de aviso (doc 7, `notification.type`). Cada persona puede apagar cualquiera (RN-53). */
export const NOTIFICATION_TYPES = [
  'DEPARTED',
  'ARRIVING',
  'BOARDED',
  'NO_SHOW',
  'DROPPED_OFF',
  'ARRIVED_AT_DESTINATION',
  'LEFT_DESTINATION',
  'DELAYED',
  'ABSENCE',
  'CORRECTION',
  'ADDRESS',
  'FEE',
  'MEMBERSHIP',
  'MESSAGE',
  'OTHER',
] as const;

export const notificationTypeSchema = z.enum(NOTIFICATION_TYPES, { error: 'Elegí un tipo de aviso.' });

const arrivingMinutesSchema = z.number({ error: 'Elegí de 1 a 30 minutos.' }).int().min(1).max(30);

/** Mis preferencias de avisos (F-13): cada tipo prendido o apagado, y los minutos de «llegando» (RN-51). */
export const notificationPreferencesSchema = z
  .object({
    arrivingNoticeMinutes: arrivingMinutesSchema,
    types: z.record(notificationTypeSchema, z.boolean()),
  })
  .meta({ id: 'NotificationPreferences' });

/** PUT /me/notification-preferences: solo lo que cambia; lo que no viene queda como estaba. */
export const updateNotificationPreferencesRequestSchema = z
  .object({
    arrivingNoticeMinutes: arrivingMinutesSchema.optional(),
    types: z
      .partialRecord(notificationTypeSchema, z.boolean({ error: 'Elegí sí o no.' }), {
        error: 'Elegí un tipo de aviso.',
      })
      .optional(),
  })
  .meta({ id: 'UpdateNotificationPreferencesRequest' });

/** Un aviso de la bandeja (F-12, N-09). `data` dice qué pantalla abrir (el viaje, el mensaje). */
export const notificationSchema = z
  .object({
    id: z.string(),
    type: notificationTypeSchema,
    title: z.string(),
    body: z.string(),
    passengerId: z.string().nullable(),
    tripId: z.string().nullable(),
    messageId: z.string().nullable(),
    data: z.record(z.string(), z.unknown()).nullable(),
    readAt: z.iso.datetime().nullable(),
    /** Retirado por una corrección (N-16): la app lo muestra tachado. */
    withdrawnAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Notification' });

/** GET /notifications: de a `limit` (20 por defecto, hasta 50), los anteriores al aviso `before`. */
export const notificationListQuerySchema = z
  .object({
    before: idSchema.optional(),
    limit: z.coerce.number({ error: 'Elegí de 1 a 50 avisos.' }).int().min(1).max(50).default(20),
  })
  .meta({ id: 'NotificationListQuery' });

/** La bandeja, del más nuevo al más viejo; `nextBefore` pide la página siguiente, o null si no hay más. */
export const notificationListSchema = z
  .object({ data: z.array(notificationSchema), nextBefore: z.string().nullable() })
  .meta({ id: 'NotificationList' });

/** Los no leídos, para el número del ícono (F-12). Los retirados no cuentan. */
export const unreadCountSchema = z.object({ count: z.number().int() }).meta({ id: 'UnreadCount' });

export type DevicePlatform = z.infer<typeof devicePlatformSchema>;
export type RegisterDeviceRequest = z.infer<typeof registerDeviceRequestSchema>;
export type NotificationType = z.infer<typeof notificationTypeSchema>;
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export type UpdateNotificationPreferencesRequest = z.infer<typeof updateNotificationPreferencesRequestSchema>;
export type Notification = z.infer<typeof notificationSchema>;
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type NotificationList = z.infer<typeof notificationListSchema>;
export type UnreadCount = z.infer<typeof unreadCountSchema>;

/** Qué contestó el servicio de push: mandado, aceptado o fallido (N-14). */
export const pushDeliveryStatusSchema = z.enum(['SENT', 'ACCEPTED', 'FAILED'], {
  error: 'Elegí mandado, aceptado o fallido.',
});

/** Filtros de los envíos de push del administrador del sistema (N-14). */
export const pushDeliveryListQuerySchema = z
  .object({ status: pushDeliveryStatusSchema.optional(), page: pageSchema, pageSize: pageSizeSchema })
  .meta({ id: 'PushDeliveryListQuery' });

/** Un envío de push, sin el token del celular (N-14). */
export const pushDeliverySchema = z
  .object({
    id: z.string(),
    status: pushDeliveryStatusSchema,
    /** Lo que contestó el servicio; vacío si salió bien. */
    error: z.string(),
    createdAt: z.string(),
    platform: devicePlatformSchema,
    company: z.object({ id: z.string(), name: z.string() }),
    user: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
    notification: z.object({ id: z.string(), type: notificationTypeSchema, title: z.string() }),
  })
  .meta({ id: 'PushDelivery' });

export const pushDeliveryListSchema = z
  .object({ data: z.array(pushDeliverySchema), total: z.number().int() })
  .meta({ id: 'PushDeliveryList' });

export type PushDeliveryListQuery = z.infer<typeof pushDeliveryListQuerySchema>;
export type PushDelivery = z.infer<typeof pushDeliverySchema>;
export type PushDeliveryList = z.infer<typeof pushDeliveryListSchema>;
