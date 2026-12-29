import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_TYPES,
  notificationListQuerySchema,
  notificationPreferencesSchema,
  notificationTypeSchema,
  registerDeviceRequestSchema,
  updateNotificationPreferencesRequestSchema,
} from './notifications';

const messagesOf = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message);

describe('dispositivos (A-12)', () => {
  it('[A-12] a trimmed push token of up to 255 letters and its platform', () => {
    expect(registerDeviceRequestSchema.parse({ pushToken: ' abc ', platform: 'IOS' })).toEqual({
      pushToken: 'abc',
      platform: 'IOS',
    });
    expect(messagesOf(registerDeviceRequestSchema.safeParse({}))).toEqual([
      'Falta el token de push.',
      'Elegí el tipo de dispositivo.',
    ]);
    expect(messagesOf(registerDeviceRequestSchema.safeParse({ pushToken: ' ', platform: 'WEB' }))).toEqual([
      'Falta el token de push.',
    ]);
    expect(
      messagesOf(registerDeviceRequestSchema.safeParse({ pushToken: 'x'.repeat(256), platform: 'ANDROID' })),
    ).toEqual(['El token de push puede tener hasta 255 letras.']);
  });
});

describe('preferencias de avisos (F-13)', () => {
  it('[F-13] [RN-51] every type with its state, and from 1 to 30 minutes for «arriving»', () => {
    const types = Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, true]));
    expect(notificationPreferencesSchema.parse({ arrivingNoticeMinutes: 5, types })).toEqual({
      arrivingNoticeMinutes: 5,
      types,
    });
    expect(notificationPreferencesSchema.safeParse({ arrivingNoticeMinutes: 5, types: { FEE: true } }).success).toBe(
      false,
    );
    expect(NOTIFICATION_TYPES).toHaveLength(15);
    expect(messagesOf(notificationTypeSchema.safeParse('SPAM'))).toEqual(['Elegí un tipo de aviso.']);
  });

  it('[F-13] changes only what comes, with a message for each mistake', () => {
    const update = updateNotificationPreferencesRequestSchema;
    expect(update.parse({})).toEqual({});
    expect(update.parse({ types: { FEE: false } })).toEqual({ types: { FEE: false } });
    const minutes = ['Elegí de 1 a 30 minutos.'];
    for (const arrivingNoticeMinutes of [0, 31, 1.5, 'cinco']) {
      expect(messagesOf(update.safeParse({ arrivingNoticeMinutes }))).toEqual(minutes);
    }
    expect(update.parse({ arrivingNoticeMinutes: 1 })).toEqual({ arrivingNoticeMinutes: 1 });
    expect(update.parse({ arrivingNoticeMinutes: 30 })).toEqual({ arrivingNoticeMinutes: 30 });
    expect(messagesOf(update.safeParse({ types: { FEE: 'no' } }))).toEqual(['Elegí sí o no.']);
    expect(messagesOf(update.safeParse({ types: { SPAM: true } }))).toEqual(['Elegí un tipo de aviso.']);
  });
});

describe('bandeja de avisos (F-12)', () => {
  it('[F-12] pages of 20 by default, from 1 to 50, before a notice', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(notificationListQuerySchema.parse({ limit: '50', before: '7' })).toEqual({ limit: 50, before: '7' });
    expect(notificationListQuerySchema.parse({ limit: '1' })).toEqual({ limit: 1 });
    for (const limit of ['0', '51', '2.5', 'muchos']) {
      expect(messagesOf(notificationListQuerySchema.safeParse({ limit }))).toEqual(['Elegí de 1 a 50 avisos.']);
    }
    expect(notificationListQuerySchema.safeParse({ before: 'abc' }).success).toBe(false);
  });
});
