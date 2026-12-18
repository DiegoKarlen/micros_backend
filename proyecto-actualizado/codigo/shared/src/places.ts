import { z } from 'zod';

/** GET /places: lugares para elegir en el mapa, por nombre o dirección de un destino o un domicilio (R-14, F-16, D-17). */
export const searchPlacesQuerySchema = z
  .object({
    search: z
      .string({ error: 'Escribí el nombre o la dirección del lugar.' })
      .trim()
      .min(3, 'Escribí al menos 3 letras del nombre o la dirección.')
      .max(120, 'Buscá con hasta 120 letras.'),
    lat: z.coerce.number().min(-90).max(90).optional().describe('Cerca de dónde buscar primero, con lng'),
    lng: z.coerce.number().min(-180).max(180).optional(),
  })
  .refine((query) => (query.lat === undefined) === (query.lng === undefined), {
    path: ['lng'],
    message: 'Mandá lat y lng juntos.',
  })
  .meta({ id: 'SearchPlacesQuery' });

/** Un lugar que coincide con la búsqueda: todavía no es un destino de la empresa. */
export const placeSchema = z
  .object({ name: z.string(), addressLine: z.string(), lat: z.number(), lng: z.number() })
  .meta({ id: 'Place' });

export const placeListSchema = z.object({ data: z.array(placeSchema) }).meta({ id: 'PlaceList' });

export type SearchPlacesQuery = z.infer<typeof searchPlacesQuerySchema>;
export type Place = z.infer<typeof placeSchema>;
export type PlaceList = z.infer<typeof placeListSchema>;
