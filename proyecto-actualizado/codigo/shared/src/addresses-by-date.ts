import { z } from 'zod';
import { absenceDirectionSchema, absenceMessages } from './absences';

const dateSchema = z.iso.date('Elegí una fecha.');

/** POST /passengers/:id/addresses-by-date: otro domicilio ya aceptado para un día o un rango (F-19, RN-27). */
export const createAddressByDateRequestSchema = z
  .object({
    startDate: dateSchema,
    endDate: dateSchema.optional().describe('Sin fecha hasta: solo ese día'),
    direction: absenceDirectionSchema,
    addressId: z.string().regex(/^\d+$/, 'Elegí un domicilio.'),
  })
  .refine((value) => value.endDate === undefined || value.endDate >= value.startDate, {
    path: ['endDate'],
    message: absenceMessages.endBeforeStart,
  })
  .meta({ id: 'CreateAddressByDateRequest' });

/** Un día y un sentido con otro domicilio. */
export const addressByDateSchema = z
  .object({
    id: z.string(),
    passengerId: z.string(),
    date: z.string(),
    direction: z.enum(['OUTBOUND', 'RETURN']),
    address: z.object({ id: z.string(), shortName: z.string(), addressLine: z.string() }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AddressByDate' });

export const addressByDateListSchema = z
  .object({ changes: z.array(addressByDateSchema).describe('Desde hoy, por fecha y sentido (primero la ida)') })
  .meta({ id: 'AddressByDateList' });

export const createAddressByDateResponseSchema = addressByDateListSchema
  .extend({
    notice: z
      .string()
      .nullable()
      .describe('Si el viaje de hoy ya había empezado: hoy queda como estaba y el cambio vale para los otros días'),
  })
  .meta({ id: 'CreateAddressByDateResponse' });

export type CreateAddressByDateRequest = z.infer<typeof createAddressByDateRequestSchema>;
export type AddressByDate = z.infer<typeof addressByDateSchema>;
export type AddressByDateList = z.infer<typeof addressByDateListSchema>;
export type CreateAddressByDateResponse = z.infer<typeof createAddressByDateResponseSchema>;
