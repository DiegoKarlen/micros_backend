import { z } from 'zod';

/** Términos, política de privacidad y consentimiento de la familia (P-19, F-02, A-15). */
export const termsTypeSchema = z.enum(['TERMS', 'PRIVACY', 'CONSENT'], {
  error: 'Elegí términos, privacidad o consentimiento.',
});

/** Una versión publicada: el texto está en el link (D-55). */
export const termsVersionSchema = z
  .object({
    id: z.string(),
    type: termsTypeSchema,
    version: z.string(),
    url: z.string(),
    publishedAt: z.string(),
  })
  .meta({ id: 'TermsVersion' });

/**
 * Las versiones vigentes, la más nueva de cada tipo. `required`: si esta persona la tiene que aceptar
 * (términos y privacidad, todos; el consentimiento, solo la familia, D-55). `accepted`: si ya la
 * aceptó; null sin sesión.
 */
export const currentTermsSchema = z
  .object({
    data: z.array(termsVersionSchema.extend({ required: z.boolean(), accepted: z.boolean().nullable() })),
  })
  .meta({ id: 'CurrentTerms' });

export const publishTermsRequestSchema = z
  .object({
    type: termsTypeSchema,
    version: z
      .string({ error: 'Escribí la versión, por ejemplo 1.0.' })
      .trim()
      .min(1)
      .max(20, 'La versión puede tener hasta 20 letras.'),
    url: z
      .url({ error: 'Poné el link al texto publicado, empezando con https://.' })
      .max(255, 'El link puede tener hasta 255 letras.'),
  })
  .meta({ id: 'PublishTermsRequest' });

/** Las versiones publicadas, de la más nueva a la más vieja, con quién la publicó y cuántos la aceptaron. */
export const adminTermsListSchema = z
  .object({
    data: z.array(
      termsVersionSchema.extend({
        publishedBy: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
        acceptances: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'AdminTermsList' });

/** Quién aceptó una versión y cuándo, del más nuevo al más viejo (P-19). */
export const termsAcceptanceListSchema = z
  .object({
    data: z.array(
      z.object({
        user: z.object({ id: z.string(), firstName: z.string(), lastName: z.string(), email: z.string().nullable() }),
        acceptedAt: z.string(),
      }),
    ),
  })
  .meta({ id: 'TermsAcceptanceList' });

export type TermsType = z.infer<typeof termsTypeSchema>;
export type TermsVersion = z.infer<typeof termsVersionSchema>;
export type CurrentTerms = z.infer<typeof currentTermsSchema>;
export type PublishTermsRequest = z.infer<typeof publishTermsRequestSchema>;
export type AdminTermsList = z.infer<typeof adminTermsListSchema>;
export type TermsAcceptanceList = z.infer<typeof termsAcceptanceListSchema>;
