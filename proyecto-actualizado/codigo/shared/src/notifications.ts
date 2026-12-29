import { z } from 'zod';

/** Dónde está instalada la app (A-12). */
export const devicePlatformSchema = z.enum(['ANDROID', 'IOS', 'WEB'], { error: 'Elegí el tipo de dispositivo.' });

/** POST /me/devices: el token de push de este celular, para esta sesión (A-12). */
export const registerDeviceRequestSchema = z
  .object({
    pushToken: z
      .string({ error: 'Falta el token de push.' })
      .trim()
      .min(1, 'Falta el token de push.')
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

const arrivingMinutesSchema = z
  .number({ error: 'Elegí de 1 a 30 minutos.' })
  .int('Elegí de 1 a 30 minutos.')
  .min(1, 'Elegí de 1 a 30 minutos.')
  .max(30, 'Elegí de 1 a 30 minutos.');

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

export type DevicePlatform = z.infer<typeof devicePlatformSchema>;
export type RegisterDeviceRequest = z.infer<typeof registerDeviceRequestSchema>;
export type NotificationType = z.infer<typeof notificationTypeSchema>;
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;
export type UpdateNotificationPreferencesRequest = z.infer<typeof updateNotificationPreferencesRequestSchema>;
