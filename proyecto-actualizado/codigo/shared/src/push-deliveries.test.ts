import { describe, expect, it } from 'vitest';
import { pushDeliveryListQuerySchema } from './notifications';

describe('push deliveries (N-14)', () => {
  it('[N-14] filters by status and pages, 50 by default', () => {
    expect(pushDeliveryListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
    for (const status of ['SENT', 'ACCEPTED', 'FAILED'] as const) {
      expect(pushDeliveryListQuerySchema.parse({ status, page: '2', pageSize: '10' })).toEqual({
        status,
        page: 2,
        pageSize: 10,
      });
    }
    const result = pushDeliveryListQuerySchema.safeParse({ status: 'failed' });
    expect(result.error?.issues.map((issue) => issue.message)).toEqual(['Elegí mandado, aceptado o fallido.']);
  });
});
