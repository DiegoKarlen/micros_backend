import { describe, expect, it } from 'vitest';
import {
  cancelTripRequestSchema,
  markStatusSchema,
  startTripRequestSchema,
  tripMarksRequestSchema,
  tripPassengerStatusSchema,
  tripStatusSchema,
  tripStopActionRequestSchema,
} from './trips';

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

  it('[V-05] [V-06] [V-13] a batch of marks: one to 500, each with its passenger, status, phone id and time', () => {
    const mark = {
      tripPassengerId: '7',
      status: 'NO_SHOW',
      clientId: 'b3c1f0aa-0d4e-4a8e-9f00-000000000001',
      capturedAt: '2026-12-16T12:00:00.000Z',
    };
    expect(tripMarksRequestSchema.parse({ marks: [mark] })).toEqual({ marks: [mark] });
    expect(tripMarksRequestSchema.parse({ marks: [{ ...mark, correctsMarkId: '3' }] }).marks[0]!.correctsMarkId).toBe(
      '3',
    );
    const issues = (value: unknown) =>
      tripMarksRequestSchema.safeParse(value).error?.issues.map((issue) => [issue.path.join('.'), issue.message]);
    expect(issues({ marks: [] })).toEqual([['marks', 'Mandá al menos una marca.']]);
    expect(issues({ marks: Array.from({ length: 500 }, () => mark) })).toBeUndefined();
    expect(issues({ marks: Array.from({ length: 501 }, () => mark) })).toEqual([
      ['marks', 'Mandá hasta 500 marcas por vez.'],
    ]);
    expect(issues({ marks: [{ tripPassengerId: '7', status: 'GONE', clientId: 'x', capturedAt: 'ayer' }] })).toEqual([
      ['marks.0.status', 'Elegí Subió, No está o Bajó.'],
      ['marks.0.clientId', 'Falta el identificador de la marca en el celular.'],
      ['marks.0.capturedAt', 'Falta cuándo se marcó.'],
    ]);
    expect(markStatusSchema.options).toEqual(['BOARDED', 'NO_SHOW', 'DROPPED_OFF']);
  });

  it('[V-08] [V-10] «Llegué a» takes an optional time; cancel takes an optional reason up to 255 letters', () => {
    expect(tripStopActionRequestSchema.parse({})).toEqual({});
    expect(tripStopActionRequestSchema.safeParse({ capturedAt: 'ayer' }).error?.issues[0]!.message).toBe(
      'La hora no es válida.',
    );
    expect(cancelTripRequestSchema.parse({ reason: '  Lluvia ' })).toEqual({ reason: 'Lluvia' });
    expect(cancelTripRequestSchema.parse({ reason: 'x'.repeat(255) }).reason).toHaveLength(255);
    expect(cancelTripRequestSchema.safeParse({ reason: 'x'.repeat(256) }).error?.issues[0]!.message).toBe(
      'El motivo puede tener hasta 255 letras.',
    );
    expect(cancelTripRequestSchema.safeParse({ reason: 3 }).error?.issues[0]!.message).toBe(
      'El motivo tiene que ser un texto.',
    );
  });
});
