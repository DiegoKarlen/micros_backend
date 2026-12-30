import { z } from 'zod';
import { pageSchema, pageSizeSchema } from './members';

/** Qué se hizo, como en la tabla change_log (doc 7). ENTER: el administrador del sistema entró a la empresa (D-45). */
export const changeLogActionSchema = z.enum([
  'CREATE',
  'UPDATE',
  'DEACTIVATE',
  'CORRECTION',
  'PAYMENT',
  'UNDO',
  'ENTER',
]);

/** Una fecha sin hora, `AAAA-MM-DD`, en la zona horaria de la empresa (RNF-19). */
/** Un día AAAA-MM-DD que existe, para filtrar por fechas. */
export const dayFilterSchema = (message: string) =>
  z
    .string({ error: message })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { message, abort: true })
    // Un día que existe: 2026-02-30 no.
    .refine((value) => {
      const day = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
    }, message);

/** GET /change-log: filtros por entidad, por pasajero y por fechas (desde y hasta, inclusive), paginado (E-09). */
export const listChangeLogQuerySchema = z
  .object({
    entity: z
      .string()
      .trim()
      .regex(/^[a-z_]{1,40}$/, 'Elegí qué tipo de dato querés ver.')
      .optional()
      .describe('Tabla del dato, por ejemplo company_member o passenger'),
    entityId: z
      .string()
      .regex(/^\d{1,19}$/, 'El id no es válido.')
      .optional()
      .describe('Un dato puntual: solo con entity'),
    passengerId: z
      .string()
      .regex(/^\d{1,19}$/, 'El pasajero no es válido.')
      .optional()
      .describe('Todo lo que tocó a ese pasajero, de cualquier tipo de dato'),
    from: dayFilterSchema('Revisá la fecha desde: tiene que ser AAAA-MM-DD.').optional(),
    to: dayFilterSchema('Revisá la fecha hasta: tiene que ser AAAA-MM-DD.').optional(),
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .superRefine((value, ctx) => {
    if (value.entityId && !value.entity) {
      ctx.addIssue({ code: 'custom', path: ['entity'], message: 'Para ver un dato puntual, elegí también su tipo.' });
    }
    if (value.from && value.to && value.from > value.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
      });
    }
  })
  .meta({ id: 'ListChangeLogQuery' });

/** Una fila del registro de cambios: quién, cuándo, qué dato y cómo estaba antes y después (E-09, RN-71). */
export const changeLogEntrySchema = z
  .object({
    id: z.string(),
    createdAt: z.iso.datetime(),
    author: z.string().describe('Quién lo hizo, para mostrar: su nombre y apellido, o «Sistema» (17/12)'),
    user: z
      .object({ id: z.string(), firstName: z.string(), lastName: z.string(), isSystemAdmin: z.boolean() })
      .nullable()
      .describe(
        'Quién lo hizo. isSystemAdmin: lo hizo el administrador del sistema (D-45). null: lo hizo el sistema solo, en una tarea programada (17/12)',
      ),
    entity: z.string(),
    entityId: z.string(),
    passengerId: z.string().nullable().describe('El pasajero al que se refiere el cambio; nulo si no toca a ninguno'),
    passengerName: z
      .string()
      .nullable()
      .describe('Nombre y apellido de ese pasajero, aunque esté dado de baja; nulo si passengerId es nulo'),
    familyName: z
      .string()
      .nullable()
      .describe(
        'El nombre de la familia, por ejemplo «Familia Silva», en el vencimiento de su cuota (entity family) y en sus pagos (entity fee_payment); nulo en el resto',
      ),
    memberName: z
      .string()
      .nullable()
      .describe(
        'Nombre y apellido del miembro del equipo (entity company_member), aunque esté dado de baja; nulo en el resto',
      ),
    action: changeLogActionSchema,
    before: z.record(z.string(), z.unknown()).nullable(),
    after: z.record(z.string(), z.unknown()).nullable(),
  })
  .meta({ id: 'ChangeLogEntry' });

export const changeLogListSchema = z
  .object({ data: z.array(changeLogEntrySchema), total: z.number().int() })
  .meta({ id: 'ChangeLogList' });

export type ListChangeLogQuery = z.infer<typeof listChangeLogQuerySchema>;
export type ChangeLogEntry = z.infer<typeof changeLogEntrySchema>;
export type ChangeLogList = z.infer<typeof changeLogListSchema>;
