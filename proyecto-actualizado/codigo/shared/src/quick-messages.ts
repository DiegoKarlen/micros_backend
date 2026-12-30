import { z } from 'zod';

const textSchema = z
  .string({ error: 'Escribí la frase.' })
  .trim()
  .min(1, 'Escribí la frase.')
  .max(200, 'La frase puede tener hasta 200 letras.');

/** Una frase lista para mandar desde el viaje (N-12, V-19). Las generales vienen con el sistema. */
export const quickMessageSchema = z
  .object({
    id: z.string(),
    text: z.string(),
    /** Frase del sistema: la empresa no la cambia. */
    general: z.boolean(),
    sortOrder: z.number().int(),
  })
  .meta({ id: 'QuickMessage' });

/** Las generales primero y después las de la empresa, cada grupo en su orden. */
export const quickMessageListSchema = z.object({ data: z.array(quickMessageSchema) }).meta({ id: 'QuickMessageList' });

export const createQuickMessageRequestSchema = z.object({ text: textSchema }).meta({ id: 'CreateQuickMessageRequest' });

/** Cambia el texto, el lugar en la lista o los dos. */
export const updateQuickMessageRequestSchema = z
  .object({
    text: textSchema.optional(),
    sortOrder: z.number({ error: 'Elegí un lugar de la lista.' }).int().min(1).max(999).optional(),
  })
  .meta({ id: 'UpdateQuickMessageRequest' });

export type QuickMessage = z.infer<typeof quickMessageSchema>;
export type QuickMessageList = z.infer<typeof quickMessageListSchema>;
export type CreateQuickMessageRequest = z.infer<typeof createQuickMessageRequestSchema>;
export type UpdateQuickMessageRequest = z.infer<typeof updateQuickMessageRequestSchema>;
