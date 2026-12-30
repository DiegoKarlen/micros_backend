import { z } from 'zod';

/** Un parámetro configurable (P-09): su valor actual y el de por defecto, en su unidad. */
export const parameterSchema = z
  .object({
    key: z.string(),
    description: z.string(),
    unit: z.enum(['seconds', 'minutes', 'meters', 'days']),
    value: z.number().int(),
    defaultValue: z.number().int(),
    min: z.number().int(),
    max: z.number().int(),
    /** Quién lo cambió por última vez y cuándo; null si nunca se cambió. */
    updatedAt: z.string().nullable(),
    updatedBy: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }).nullable(),
  })
  .meta({ id: 'Parameter' });

/** Todos los de la tabla del doc 5, en su orden. */
export const parameterListSchema = z.object({ data: z.array(parameterSchema) }).meta({ id: 'ParameterList' });

/** El valor nuevo: un número entero; el rango de cada uno lo revisa el servidor. */
export const updateParameterRequestSchema = z
  .object({ value: z.number({ error: 'Poné un número entero.' }).int() })
  .meta({ id: 'UpdateParameterRequest' });

export type Parameter = z.infer<typeof parameterSchema>;
export type ParameterList = z.infer<typeof parameterListSchema>;
export type UpdateParameterRequest = z.infer<typeof updateParameterRequestSchema>;
