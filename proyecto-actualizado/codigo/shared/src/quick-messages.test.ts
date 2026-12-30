import { describe, expect, it } from 'vitest';
import { createQuickMessageRequestSchema, updateQuickMessageRequestSchema } from './quick-messages';

const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message);

describe('quick messages (N-12)', () => {
  it('[N-12] the phrase is trimmed and has 1 to 200 letters', () => {
    expect(createQuickMessageRequestSchema.parse({ text: '  Hola ' })).toEqual({ text: 'Hola' });
    expect(createQuickMessageRequestSchema.parse({ text: 'a'.repeat(200) }).text).toHaveLength(200);
    expect(issues(createQuickMessageRequestSchema.safeParse({ text: ' ' }))).toEqual(['Escribí la frase.']);
    expect(issues(createQuickMessageRequestSchema.safeParse({}))).toEqual(['Escribí la frase.']);
    expect(issues(createQuickMessageRequestSchema.safeParse({ text: 'a'.repeat(201) }))).toEqual([
      'La frase puede tener hasta 200 letras.',
    ]);
  });

  it('[N-12] the place in the list goes from 1 to 999', () => {
    expect(updateQuickMessageRequestSchema.parse({})).toEqual({});
    expect(updateQuickMessageRequestSchema.parse({ sortOrder: 1, text: ' Chau ' })).toEqual({
      sortOrder: 1,
      text: 'Chau',
    });
    expect(updateQuickMessageRequestSchema.parse({ sortOrder: 999 })).toEqual({ sortOrder: 999 });
    for (const sortOrder of [0, 1000, 2.5, '3']) {
      expect(issues(updateQuickMessageRequestSchema.safeParse({ sortOrder }))).toEqual(['Elegí un lugar de la lista.']);
    }
  });
});
