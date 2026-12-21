import { describe, expect, it } from 'vitest';
import { startTripRequestSchema, tripPassengerStatusSchema, tripStatusSchema } from './trips';

describe('trip schemas (V-02, V-03, RN-42)', () => {
  it('[V-02] [V-03] starting a trip needs the route and the id the phone made for it', () => {
    const clientId = 'b3c1f0aa-0d4e-4a8e-9f00-000000000001';
    expect(startTripRequestSchema.parse({ routeId: '12', clientId })).toEqual({ routeId: '12', clientId });
    const missing = startTripRequestSchema.safeParse({ routeId: '0', clientId: 'otra cosa' });
    expect(missing.error?.issues.map((issue) => [issue.path.join('.'), issue.message])).toEqual([
      ['routeId', 'El id no es válido.'],
      ['clientId', 'Falta el identificador del viaje en el celular.'],
    ]);
  });

  it('[RN-41] [RN-42] [RN-45] the states of a trip and of each passenger in it', () => {
    expect(tripStatusSchema.options).toEqual(['IN_PROGRESS', 'FINISHED', 'CANCELED', 'AUTO_CLOSED']);
    expect(tripPassengerStatusSchema.options).toEqual(['PENDING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'NOT_RIDING']);
  });
});
