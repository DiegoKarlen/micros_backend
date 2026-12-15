import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Agrega a la URL de MySQL lo que necesita el driver de MariaDB:
 * MySQL 8 usa caching_sha2_password y, sin TLS, el driver tiene que pedir la clave pública.
 */
export function toDriverUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  if (!url.searchParams.has('allowPublicKeyRetrieval')) {
    url.searchParams.set('allowPublicKeyRetrieval', 'true');
  }
  return url.toString();
}

/** Crea el cliente de Prisma. Solo lo usan los repositories, los seeds y los tests de base. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaMariaDb(toDriverUrl(databaseUrl)) });
}
