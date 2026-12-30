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

const attendanceDay = (message: string) => z.iso.date(message);

/** GET /passengers/:id/attendance: un período, las dos fechas incluidas (H-03). */
export const attendanceQuerySchema = z
  .object({
    from: attendanceDay('Revisá la fecha desde: tiene que ser AAAA-MM-DD.'),
    to: attendanceDay('Revisá la fecha hasta: tiene que ser AAAA-MM-DD.'),
  })
  .refine((query) => query.from <= query.to, {
    path: ['to'],
    message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
  })
  .meta({ id: 'AttendanceQuery' });

/** La asistencia de un pasajero en un período: sus viajes, cómo le fue en cada uno y sus ausencias (H-03). */
export const attendanceSchema = z
  .object({
    trips: z
      .array(
        z.object({
          id: z.string(),
          route: z.object({ id: z.string(), name: z.string() }),
          date: z.string().describe('AAAA-MM-DD, en la zona de la empresa'),
          direction: z.enum(['OUTBOUND', 'RETURN']),
          tripStatus: z.enum(['IN_PROGRESS', 'FINISHED', 'CANCELED', 'AUTO_CLOSED']),
          status: z
            .enum(['PENDING', 'BOARDED', 'NO_SHOW', 'DROPPED_OFF', 'NOT_RIDING'])
            .describe('Cómo le fue: subió (BOARDED o DROPPED_OFF), no estaba, no viajaba o sin marcar'),
        }),
      )
      .describe('Del más viejo al más nuevo'),
    absences: z.array(absenceSchema).describe('Las que tocan algún día del período, por fecha desde'),
    totals: z.object({
      boarded: z.number().int().describe('Subió (Subió o Bajó)'),
      noShow: z.number().int().describe('No estaba'),
      notRiding: z.number().int().describe('No viajaba (ausencia)'),
      unmarked: z.number().int().describe('Quedó sin marcar'),
    }),
  })
  .meta({ id: 'Attendance' });

export type AttendanceQuery = z.infer<typeof attendanceQuerySchema>;
export type Attendance = z.infer<typeof attendanceSchema>;
