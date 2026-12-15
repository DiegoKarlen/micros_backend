import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mariadb from 'mariadb';
import { createPrismaClient } from '../../../src/db/client';
import type { PrismaClient } from '../../../src/generated/prisma/client';

const backendDir = fileURLToPath(new URL('../../../', import.meta.url));
const prismaCli = path.join(backendDir, 'node_modules', 'prisma', 'build', 'index.js');

/**
 * URL de la base de los tests (DATABASE_URL_TEST). Los tests la borran y la recrean,
 * así que el nombre de la base tiene que terminar en _test.
 */
export function testDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('Missing DATABASE_URL_TEST: copy backend/.env.example to backend/.env');
  const name = new URL(url).pathname.slice(1);
  if (!/^\w+_test$/.test(name)) {
    throw new Error(`DATABASE_URL_TEST must point to a database whose name ends in _test (got "${name}")`);
  }
  return url;
}

/** Borra la base de los tests y la crea vacía. */
export async function recreateDatabase(url: string): Promise<void> {
  const parsed = new URL(url);
  const name = parsed.pathname.slice(1);
  const connection = await mariadb.createConnection({
    host: parsed.hostname,
    port: Number(parsed.port || 3306),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    allowPublicKeyRetrieval: true,
  });
  try {
    await connection.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await connection.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await connection.end();
  }
}

/** Corre una orden de la CLI de Prisma contra la base indicada. */
export function prisma(args: string[], url: string): string {
  return execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

/** Base vacía con todas las migraciones aplicadas. */
export async function freshMigratedDatabase(): Promise<{ url: string; client: PrismaClient }> {
  const url = testDatabaseUrl();
  await recreateDatabase(url);
  prisma(['migrate', 'deploy'], url);
  return { url, client: createPrismaClient(url) };
}

/** Código de error de Prisma (P2002 clave única, P2003 clave foránea), o undefined. */
export async function prismaErrorCode(action: Promise<unknown>): Promise<string | undefined> {
  try {
    await action;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}
