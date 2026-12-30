import { describe, expect, it } from 'vitest';
import { publishTermsRequestSchema } from './terms';

const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message);

describe('terms (P-19, D-55)', () => {
  it('[P-19] a version is its type, a version of 1 to 20 letters and a link of up to 255', () => {
    const url = `https://micros.test/${'x'.repeat(235)}`;
    expect(url).toHaveLength(255);
    for (const type of ['TERMS', 'PRIVACY', 'CONSENT'] as const) {
      expect(publishTermsRequestSchema.parse({ type, version: ' 1.0 ', url })).toEqual({ type, version: '1.0', url });
    }
    expect(publishTermsRequestSchema.parse({ type: 'TERMS', version: 'v'.repeat(20), url }).version).toHaveLength(20);
    expect(issues(publishTermsRequestSchema.safeParse({}))).toEqual([
      'Elegí términos, privacidad o consentimiento.',
      'Escribí la versión, por ejemplo 1.0.',
      'Poné el link al texto publicado, empezando con https://.',
    ]);
    expect(issues(publishTermsRequestSchema.safeParse({ type: 'OTHER', version: '  ', url: `${url}x` }))).toEqual([
      'Elegí términos, privacidad o consentimiento.',
      'Escribí la versión, por ejemplo 1.0.',
      'El link puede tener hasta 255 letras.',
    ]);
    expect(
      issues(publishTermsRequestSchema.safeParse({ type: 'TERMS', version: 'v'.repeat(21), url: 'no es un link' })),
    ).toEqual(['La versión puede tener hasta 20 letras.', 'Poné el link al texto publicado, empezando con https://.']);
  });
});
