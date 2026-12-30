import { describe, expect, it } from 'vitest';
import {
  notificationNewEventSchema,
  notificationWithdrawnEventSchema,
  realtimeEvents,
  trackingStatusEventSchema,
  tripChangeEventSchema,
} from './realtime';

describe('tiempo real (doc 8, «Tiempo real»)', () => {
  it('[F-12] [N-16] [E-10] [F-04] the event names are the ones in doc 8', () => {
    expect(realtimeEvents).toEqual({
      tripStarted: 'trip:started',
      tripFinished: 'trip:finished',
      tripLocation: 'trip:location',
      trackingLocation: 'tracking:location',
      trackingStatus: 'tracking:status',
      notificationNew: 'notification:new',
      notificationWithdrawn: 'notification:withdrawn',
    });
  });

  it('[F-12] [N-16] a new notice is the notice of the inbox; a withdrawn one, its ids', () => {
    const notice = {
      id: '1',
      type: 'BOARDED',
      title: 'Tomás subió',
      body: 'Subió al micro.',
      passengerId: '7',
      tripId: '8',
      messageId: null,
      data: null,
      readAt: null,
      withdrawnAt: null,
      createdAt: '2026-12-16T12:01:00.000Z',
    };
    expect(notificationNewEventSchema.parse(notice)).toEqual(notice);
    expect(notificationWithdrawnEventSchema.parse({ ids: ['1', '2'] })).toEqual({ ids: ['1', '2'] });
    expect(notificationWithdrawnEventSchema.safeParse({ ids: [1] }).success).toBe(false);
    expect(tripChangeEventSchema.parse({ tripId: '1', status: 'IN_PROGRESS' })).toEqual({
      tripId: '1',
      status: 'IN_PROGRESS',
    });
    expect(trackingStatusEventSchema.parse({ tripId: '1', passengerIds: ['2'] })).toEqual({
      tripId: '1',
      passengerIds: ['2'],
    });
  });
});
