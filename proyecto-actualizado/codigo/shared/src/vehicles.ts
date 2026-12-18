import { z } from 'zod';
import { idSchema } from './companies';
import { pageSchema, pageSizeSchema } from './members';

/** Matrícula: letras, números, espacios y guiones. Se guarda en mayúsculas, con un solo espacio entre partes. */
export const licensePlateSchema = z
  .string({ error: 'Escribí la matrícula.' })
  .trim()
  .toUpperCase()
  .transform((value) => value.replace(/\s+/g, ' '))
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9 -]{1,18}[A-Z0-9]$/, 'Revisá la matrícula: letras y números, de 3 a 20.'));

/** Lugares del vehículo para los pasajeros (R-10). */
export const seatsSchema = z
  .number({ error: 'Escribí la cantidad de lugares.' })
  .int('Revisá la cantidad de lugares: de 1 a 99.')
  .min(1, 'Revisá la cantidad de lugares: de 1 a 99.')
  .max(99, 'Revisá la cantidad de lugares: de 1 a 99.');

/** `true` o `false` en la query. */
export const activeFilterSchema = z
  .enum(['true', 'false'], { error: 'Elegí activos (true) o inactivos (false).' })
  .transform((value) => value === 'true')
  .optional();

/** GET /vehicles: filtro de activos, paginado (E-03). */
export const listVehiclesQuerySchema = z
  .object({ active: activeFilterSchema, page: pageSchema, pageSize: pageSizeSchema })
  .meta({ id: 'ListVehiclesQuery' });

/** POST /vehicles (E-03). */
export const createVehicleRequestSchema = z
  .object({
    licensePlate: licensePlateSchema,
    seats: seatsSchema,
    regularDriverId: idSchema.nullable().optional().describe('Un conductor activo de la empresa (E-03)'),
  })
  .meta({ id: 'CreateVehicleRequest' });

/** PATCH /vehicles/:id: matrícula, lugares o conductor habitual (null lo saca). */
export const updateVehicleRequestSchema = z
  .object({
    licensePlate: licensePlateSchema.optional(),
    seats: seatsSchema.optional(),
    regularDriverId: idSchema.nullable().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Mandá la matrícula, los lugares o el conductor habitual para cambiar.',
  })
  .meta({ id: 'UpdateVehicleRequest' });

/** Un vehículo de la empresa (E-03). */
export const vehicleSchema = z
  .object({
    id: z.string(),
    licensePlate: z.string(),
    seats: z.number().int(),
    regularDriver: z
      .object({ id: z.string(), firstName: z.string(), lastName: z.string() })
      .nullable()
      .describe('El conductor habitual (E-03); nulo si no tiene'),
    active: z.boolean().describe('Se desactiva, no se borra (RN-33)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Vehicle' });

export const vehicleListSchema = z
  .object({ data: z.array(vehicleSchema), total: z.number().int() })
  .meta({ id: 'VehicleList' });

export type ListVehiclesQuery = z.infer<typeof listVehiclesQuerySchema>;
export type CreateVehicleRequest = z.infer<typeof createVehicleRequestSchema>;
export type UpdateVehicleRequest = z.infer<typeof updateVehicleRequestSchema>;
export type Vehicle = z.infer<typeof vehicleSchema>;
export type VehicleList = z.infer<typeof vehicleListSchema>;
