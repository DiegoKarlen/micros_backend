import type { ClosePriceTierRequest, CreatePriceTierRequest, PriceTier, PriceTierList } from '@micros/shared';
import { AppError, messages, notFound } from '../lib/errors';
import type { PriceTierRepository, PriceTierRow } from '../repositories/price-tier.repository';

export const priceTierMessages = {
  overlap:
    'Esa franja se cruza con otra vigente para las mismas cantidades. Para cambiar un precio, cerrá la franja actual y creá otra desde el día siguiente.',
  closed: 'Esa franja ya está cerrada.',
  beforeStart: 'El último día no puede ser antes de que empiece la franja.',
} as const;

/**
 * PriceTierService (doc 8, módulo 19): las franjas de precio de la membresía (P-05). No se cruzan ni
 * se cambian: para cambiar un precio se cierra la actual y se crea otra (RN-11).
 */
export interface PriceTierService {
  list(): Promise<PriceTierList>;
  create(input: CreatePriceTierRequest): Promise<PriceTier>;
  close(id: bigint, input: ClosePriceTierRequest): Promise<PriceTier>;
}

const toDto = ({ id, ...tier }: PriceTierRow): PriceTier => ({ id: id.toString(), ...tier });

export function createPriceTierService(deps: { priceTiers: PriceTierRepository }): PriceTierService {
  const { priceTiers } = deps;
  return {
    async list() {
      return { data: (await priceTiers.list()).map(toDto) };
    },

    async create(input) {
      const created = await priceTiers.create({ ...input, priceUsd: Number(input.priceUsd).toFixed(2) });
      if (created === 'OVERLAP') throw new AppError(409, 'PRICE_TIER_OVERLAP', priceTierMessages.overlap);
      return toDto(created);
    },

    async close(id, { validTo }) {
      const tier = await priceTiers.findById(id);
      if (!tier) throw notFound();
      if (validTo < tier.validFrom) {
        throw new AppError(400, 'VALIDATION_ERROR', messages.validation, {
          validTo: priceTierMessages.beforeStart,
        });
      }
      const closed = await priceTiers.close(id, validTo);
      if (closed === 'CLOSED') throw new AppError(409, 'PRICE_TIER_CLOSED', priceTierMessages.closed);
      return toDto(closed);
    },
  };
}
