import { z } from 'zod';

const dateSchema = z.iso.date('Elegí una fecha.');
const passengersSchema = z
  .number({ error: 'Poné una cantidad de pasajeros, de 0 en adelante.' })
  .int()
  .min(0)
  .max(100_000);

/** Una franja de precio (P-05, RN-11): de cuántos a cuántos pasajeros, cuánto por mes en dólares y desde cuándo. */
export const priceTierSchema = z
  .object({
    id: z.string(),
    minPassengers: z.number().int(),
    /** Null: sin tope. */
    maxPassengers: z.number().int().nullable(),
    /** En dólares, con dos decimales («120.00»). */
    priceUsd: z.string(),
    validFrom: z.string(),
    /** Null: sigue vigente. */
    validTo: z.string().nullable(),
  })
  .meta({ id: 'PriceTier' });

/** Todas, las vigentes y las cerradas: por cantidad de pasajeros y, dentro de cada una, la más nueva primero. */
export const priceTierListSchema = z.object({ data: z.array(priceTierSchema) }).meta({ id: 'PriceTierList' });

export const createPriceTierRequestSchema = z
  .object({
    minPassengers: passengersSchema,
    maxPassengers: passengersSchema.nullable(),
    priceUsd: z
      .string({ error: 'Poné el precio en dólares, por ejemplo 120 o 99.50.' })
      .trim()
      .regex(/^\d{1,8}(\.\d{1,2})?$/, 'Poné el precio en dólares, por ejemplo 120 o 99.50.'),
    validFrom: dateSchema,
  })
  .refine((tier) => tier.maxPassengers === null || tier.maxPassengers >= tier.minPassengers, {
    path: ['maxPassengers'],
    error: 'El tope tiene que ser igual o mayor que el mínimo.',
  })
  .meta({ id: 'CreatePriceTierRequest' });

/** El último día en que vale la franja. */
export const closePriceTierRequestSchema = z.object({ validTo: dateSchema }).meta({ id: 'ClosePriceTierRequest' });

export type PriceTier = z.infer<typeof priceTierSchema>;
export type PriceTierList = z.infer<typeof priceTierListSchema>;
export type CreatePriceTierRequest = z.infer<typeof createPriceTierRequestSchema>;
export type ClosePriceTierRequest = z.infer<typeof closePriceTierRequestSchema>;
