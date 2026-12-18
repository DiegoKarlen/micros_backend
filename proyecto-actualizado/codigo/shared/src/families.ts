import { z } from 'zod';
import { pageSchema, pageSizeSchema } from './members';
import { addressSchema, familyMemberSchema, passengerSchema } from './passengers';

const shortNameSchema = z
  .string({ error: 'Ponele un nombre corto al domicilio, por ejemplo «Casa de mamá».' })
  .trim()
  .min(1)
  .max(40, 'El nombre corto puede tener hasta 40 letras.');
const addressLineSchema = z
  .string({ error: 'Escribí la dirección.' })
  .trim()
  .min(1)
  .max(255, 'La dirección puede tener hasta 255 letras.');
const latSchema = z.number({ error: 'Elegí el lugar en el mapa.' }).min(-90).max(90);
const lngSchema = z.number({ error: 'Elegí el lugar en el mapa.' }).min(-180).max(180);

/** POST /families/:id/addresses: un domicilio con nombre corto, elegido en el mapa (E-05, F-16). */
export const createAddressRequestSchema = z
  .object({ shortName: shortNameSchema, addressLine: addressLineSchema, lat: latSchema, lng: lngSchema })
  .meta({ id: 'CreateAddressRequest' });

/** PATCH /addresses/:id: el nombre corto o la ubicación entera (dirección y punto juntos). */
export const updateAddressRequestSchema = z
  .object({
    shortName: shortNameSchema.optional(),
    location: z
      .object({ addressLine: addressLineSchema, lat: latSchema, lng: lngSchema })
      .optional()
      .describe('Dirección y punto juntos'),
  })
  .refine((body) => body.shortName !== undefined || body.location !== undefined, {
    message: 'Mandá el nombre corto o la ubicación para cambiar.',
  })
  .meta({ id: 'UpdateAddressRequest' });

export const addressListSchema = z
  .object({ data: z.array(addressSchema), total: z.number().int() })
  .meta({ id: 'AddressList' });

/** GET /families/:id: pasajeros con sus responsables, y domicilios (F-16). */
export const familySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    passengers: z.array(passengerSchema.extend({ familyMembers: z.array(familyMemberSchema) })),
    addresses: z.array(addressSchema),
  })
  .meta({ id: 'Family' });

/** GET /addresses/pending-changes, paginado (E-14). */
export const listAddressChangesQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema })
  .meta({ id: 'ListAddressChangesQuery' });

const pointSchema = z.object({ addressLine: z.string(), lat: z.number(), lng: z.number() });

/** Un domicilio nuevo o cambiado que la empresa tiene que aceptar o rechazar (E-14, RN-23). */
export const addressChangeSchema = z
  .object({
    id: z.string(),
    addressId: z.string(),
    family: z.object({ id: z.string(), name: z.string() }),
    shortName: z.string(),
    current: pointSchema.nullable().describe('Cómo está hoy. Nulo si es un domicilio nuevo'),
    requested: pointSchema,
    requestedBy: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AddressChange' });

export const addressChangeListSchema = z
  .object({ data: z.array(addressChangeSchema), total: z.number().int() })
  .meta({ id: 'AddressChangeList' });

export type CreateAddressRequest = z.infer<typeof createAddressRequestSchema>;
export type UpdateAddressRequest = z.infer<typeof updateAddressRequestSchema>;
export type AddressList = z.infer<typeof addressListSchema>;
export type Family = z.infer<typeof familySchema>;
export type ListAddressChangesQuery = z.infer<typeof listAddressChangesQuerySchema>;
export type AddressChange = z.infer<typeof addressChangeSchema>;
export type AddressChangeList = z.infer<typeof addressChangeListSchema>;
