import { z } from 'zod';

const dateSchema = z.iso.date('Elegí una fecha.');

/** Ida, vuelta o todo el día (F-11). */
export const absenceDirectionSchema = z.enum(['OUTBOUND', 'RETURN', 'BOTH']);

export const absenceMessages = {
  endBeforeStart: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
} as const;

/** POST /passengers/:id/absences: hoy, mañana o un rango (F-11, R-11, RN-46). */
export const createAbsenceRequestSchema = z
  .object({
    startDate: dateSchema,
    endDate: dateSchema.optional().describe('Sin fecha hasta: solo ese día'),
    direction: absenceDirectionSchema,
  })
  .refine((value) => value.endDate === undefined || value.endDate >= value.startDate, {
    path: ['endDate'],
    message: absenceMessages.endBeforeStart,
  })
  .meta({ id: 'CreateAbsenceRequest' });

/** PATCH /passengers/:id/absences/:absenceId: acorta un rango (F-11). */
export const updateAbsenceRequestSchema = z.object({ endDate: dateSchema }).meta({ id: 'UpdateAbsenceRequest' });

export const absenceSchema = z
  .object({
    id: z.string(),
    passengerId: z.string(),
    startDate: z.string(),
    endDate: z.string(),
    direction: absenceDirectionSchema,
    source: z.enum(['FAMILY', 'COMPANY']).describe('La avisó la familia o la cargó la empresa (R-11)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Absence' });

export const createAbsenceResponseSchema = absenceSchema
  .extend({
    notice: z
      .string()
      .nullable()
      .describe(
        'Si hoy ya era tarde (RN-46): el conductor lo resuelve en la parada y la ausencia vale para los otros días',
      ),
  })
  .meta({ id: 'CreateAbsenceResponse' });

export const absenceListSchema = z
  .object({ absences: z.array(absenceSchema).describe('Las que siguen desde hoy, de la más próxima a la más lejana') })
  .meta({ id: 'AbsenceList' });

export type CreateAbsenceRequest = z.infer<typeof createAbsenceRequestSchema>;
export type UpdateAbsenceRequest = z.infer<typeof updateAbsenceRequestSchema>;
export type Absence = z.infer<typeof absenceSchema>;
export type CreateAbsenceResponse = z.infer<typeof createAbsenceResponseSchema>;
export type AbsenceList = z.infer<typeof absenceListSchema>;
