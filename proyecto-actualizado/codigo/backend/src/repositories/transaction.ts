import type { Prisma, PrismaClient } from '../generated/prisma/client';

declare const txBrand: unique symbol;

/**
 * Una transacción abierta. Los services la reciben y la pasan de un repository a otro sin ver
 * Prisma: así una regla de negocio (en el service) y sus escrituras van juntas o no va ninguna.
 */
export interface Tx {
  readonly [txBrand]: true;
}

export interface Transactions {
  /** Corre `work` en una transacción: si tira un error, no queda nada escrito. */
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

type Db = PrismaClient | Prisma.TransactionClient;

export const asTx = (client: Prisma.TransactionClient): Tx => client as unknown as Tx;

/** El cliente de la transacción, o el de siempre si no hay una abierta. */
export const dbOf = (prisma: PrismaClient, tx?: Tx): Db => (tx ? (tx as unknown as Prisma.TransactionClient) : prisma);

export function createTransactions(prisma: PrismaClient): Transactions {
  // ReadCommitted: después de esperar un bloqueo se lee lo que dejó la otra transacción, no una foto vieja.
  return { run: (work) => prisma.$transaction((client) => work(asTx(client)), { isolationLevel: 'ReadCommitted' }) };
}
