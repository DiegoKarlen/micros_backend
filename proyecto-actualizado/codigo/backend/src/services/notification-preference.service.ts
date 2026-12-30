import {
  NOTIFICATION_TYPES,
  type NotificationPreferences,
  type UpdateNotificationPreferencesRequest,
} from '@micros/shared';
import type { NotificationPreferenceRepository } from '../repositories/notification-preference.repository';

/** NotificationPreferenceService (doc 8, módulo 2): qué avisos quiere cada persona (F-13, RN-51, RN-53). */
export interface NotificationPreferenceService {
  /** Cada tipo, prendido o apagado (sin elegir, prendido), y los minutos de «llegando» (5 por defecto). */
  get(userId: bigint): Promise<NotificationPreferences>;
  /** Cambia solo lo que viene. */
  update(userId: bigint, input: UpdateNotificationPreferencesRequest): Promise<NotificationPreferences>;
}

export function createNotificationPreferenceService(deps: {
  notificationPreferences: NotificationPreferenceRepository;
}): NotificationPreferenceService {
  const { notificationPreferences } = deps;

  async function get(userId: bigint): Promise<NotificationPreferences> {
    const { arrivingNoticeMinutes, disabled } = await notificationPreferences.find(userId);
    const off = new Set(disabled);
    return {
      arrivingNoticeMinutes,
      types: Object.fromEntries(
        NOTIFICATION_TYPES.map((type) => [type, !off.has(type)]),
      ) as NotificationPreferences['types'],
    };
  }

  return {
    get,
    async update(userId, { arrivingNoticeMinutes, types }) {
      await notificationPreferences.save(userId, { arrivingNoticeMinutes, types: types ?? {} });
      return get(userId);
    },
  };
}
