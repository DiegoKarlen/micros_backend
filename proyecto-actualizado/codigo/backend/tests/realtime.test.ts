import { describe, expect, it } from 'vitest';
import { createRealtime } from '../src/lib/realtime';

describe('Realtime (doc 8, «Tiempo real»)', () => {
  it('before the socket server starts, sending or cutting does nothing', () => {
    const realtime = createRealtime();
    expect(() => {
      realtime.toUsers([1n], 'tracking:status', {});
      realtime.toCompany(1n, 'trip:started', {});
      realtime.disconnectUser(1n);
    }).not.toThrow();
  });
});
