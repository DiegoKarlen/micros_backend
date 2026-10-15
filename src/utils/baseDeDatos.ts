import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client';

export function crearClientePrisma(urlBaseDeDatos: string): PrismaClient {
  const url = new URL(urlBaseDeDatos);
  // MySQL 8 usa caching_sha2_password; sin TLS el driver necesita pedir la clave pública.
  if (!url.searchParams.has('allowPublicKeyRetrieval')) {
    url.searchParams.set('allowPublicKeyRetrieval', 'true');
  }
  return new PrismaClient({ adapter: new PrismaMariaDb(url.toString()) });
}
