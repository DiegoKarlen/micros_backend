// Corre antes de cada archivo de tests de base: toda la app usa la base de test.
import 'dotenv/config';

if (!process.env.DATABASE_URL_TEST) {
  throw new Error('Falta DATABASE_URL_TEST');
}
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
