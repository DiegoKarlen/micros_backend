// Antes de todos los tests de base: aplica las migraciones pendientes en la base de test.
// `migrate deploy` no borra datos; cada suite crea sus propias empresas y usuarios.
import { execSync } from 'node:child_process';
import 'dotenv/config';

export default function prepararBase() {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('Falta DATABASE_URL_TEST');
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit' });
}
