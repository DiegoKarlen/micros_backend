import { z } from 'zod';

/**
 * Forma de todos los errores de la API (doc 8, UX-09).
 * `message` está listo para mostrar al usuario, en español y en lenguaje simple.
 * `fields` explica qué revisar en cada campo de un formulario.
 * `requestId` viene en los errores del servidor (5xx), para buscar el detalle en el log.
 */
export const errorResponseSchema = z
  .object({
    error: z.object({
      code: z.string().describe('Código estable, en inglés y mayúsculas (VALIDATION_ERROR, NOT_FOUND…)'),
      message: z.string(),
      fields: z.record(z.string(), z.string()).optional(),
      requestId: z.string().optional(),
    }),
  })
  .meta({ id: 'ErrorResponse' });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
