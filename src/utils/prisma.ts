import type { PrismaClient } from '../generated/prisma/client';
import { crearClientePrisma } from './baseDeDatos';
import { configuracion } from './configuracion';

let cliente: PrismaClient | undefined;

// Se crea recién al primer uso: la app se puede levantar en tests sin base.
export function obtenerPrisma(): PrismaClient {
  if (!cliente) {
    if (!configuracion.DATABASE_URL) throw new Error('Falta DATABASE_URL');
    cliente = crearClientePrisma(configuracion.DATABASE_URL);
  }
  return cliente;
}

export async function desconectarPrisma(): Promise<void> {
  await cliente?.$disconnect();
  cliente = undefined;
}
