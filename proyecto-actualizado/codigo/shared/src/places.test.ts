import { describe, expect, it } from 'vitest';
import { searchPlacesQuerySchema } from './places';

const messagesOf = (
  schema: {
    safeParse(input: unknown): { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  input: unknown,
) => {
  const result = schema.safeParse(input);
  if (result.success) return 'accepted';
  return Object.fromEntries(result.error!.issues.map((issue) => [issue.path.join('.') || '(body)', issue.message]));
};

describe('lugares (D-17)', () => {
  it('[D-17] a place search has at least 3 letters, and lat and lng together', () => {
    expect(searchPlacesQuerySchema.parse({ search: ' abc ' })).toEqual({ search: 'abc' });
    expect(searchPlacesQuerySchema.parse({ search: 'club', lat: '-34.9', lng: '-56.1' })).toEqual({
      search: 'club',
      lat: -34.9,
      lng: -56.1,
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: ' ab ' })).toEqual({
      search: 'Escribí al menos 3 letras del nombre o la dirección.',
    });
    expect(messagesOf(searchPlacesQuerySchema, {})).toEqual({ search: 'Escribí el nombre o la dirección del lugar.' });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'x'.repeat(121) })).toEqual({
      search: 'Buscá con hasta 120 letras.',
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'club', lat: '1' })).toEqual({
      lng: 'Mandá lat y lng juntos.',
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'club', lng: '1' })).toEqual({
      lng: 'Mandá lat y lng juntos.',
    });
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '90', lng: '180' }).success).toBe(true);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '-90', lng: '-180' }).success).toBe(true);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '90.1', lng: '0' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '-90.1', lng: '0' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '0', lng: '180.1' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '0', lng: '-180.1' }).success).toBe(false);
  });
});
