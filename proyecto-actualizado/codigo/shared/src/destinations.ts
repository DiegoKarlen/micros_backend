import { z } from 'zod';
import { pageSchema, pageSizeSchema } from './members';
import { activeFilterSchema } from './vehicles';

// El mensaje de la fila vale también para los topes: fuera de rango, el punto no está en el mapa.
const latitudeSchema = z.number({ error: 'Elegí el lugar en el mapa.' }).min(-90).max(90);
const longitudeSchema = z.number({ error: 'Elegí el lugar en el mapa.' }).min(-180).max(180);

const destinationNameSchema = z
  .string({ error: 'Escribí el nombre del destino.' })
  .trim()
  .min(1)
  .max(120, 'El nombre puede tener hasta 120 letras.');
const addressLineSchema = z
  .string({ error: 'Escribí la dirección.' })
  .trim()
  .min(1)
  .max(255, 'La dirección puede tener hasta 255 letras.');

/** GET /destinations: por nombre, con filtro de activos, paginado (R-14). */
export const listDestinationsQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .max(120, 'Buscá con hasta 120 letras.')
      .optional()
      .describe('Parte del nombre, sin importar mayúsculas'),
    active: activeFilterSchema,
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .meta({ id: 'ListDestinationsQuery' });

/** POST /destinations: un lugar elegido en el mapa (R-14, D-17). */
export const createDestinationRequestSchema = z
  .object({
    name: destinationNameSchema,
    addressLine: addressLineSchema,
    lat: latitudeSchema,
    lng: longitudeSchema,
  })
  .meta({ id: 'CreateDestinationRequest' });

/** PATCH /destinations/:id: nombre o ubicación. La ubicación cambia entera: dirección, lat y lng juntos. */
export const updateDestinationRequestSchema = z
  .object({
    name: destinationNameSchema.optional(),
    addressLine: addressLineSchema.optional(),
    lat: latitudeSchema.optional(),
    lng: longitudeSchema.optional(),
  })
  .superRefine((body, ctx) => {
    const location = [body.addressLine, body.lat, body.lng].filter((value) => value !== undefined).length;
    if (location !== 0 && location !== 3) {
      ctx.addIssue({
        code: 'custom',
        path: ['lat'],
        message: 'Para cambiar la ubicación, elegí el lugar en el mapa: dirección y punto juntos.',
      });
    }
    if (body.name === undefined && location === 0) {
      ctx.addIssue({ code: 'custom', path: [], message: 'Mandá el nombre o la ubicación para cambiar.' });
    }
  })
  .meta({ id: 'UpdateDestinationRequest' });

/** Un destino de la empresa: escuela o club (R-14). */
export const destinationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    addressLine: z.string(),
    lat: z.number(),
    lng: z.number(),
    active: z.boolean().describe('Se desactiva, no se borra (RN-33)'),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Destination' });

export const destinationListSchema = z
  .object({ data: z.array(destinationSchema), total: z.number().int() })
  .meta({ id: 'DestinationList' });

export type ListDestinationsQuery = z.infer<typeof listDestinationsQuerySchema>;
export type CreateDestinationRequest = z.infer<typeof createDestinationRequestSchema>;
export type UpdateDestinationRequest = z.infer<typeof updateDestinationRequestSchema>;
export type Destination = z.infer<typeof destinationSchema>;
export type DestinationList = z.infer<typeof destinationListSchema>;
