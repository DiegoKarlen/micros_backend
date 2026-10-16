import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (clave: string, sal: Buffer, largo: number) => Promise<Buffer>;
const LARGO_CLAVE = 64;

// Formato guardado: scrypt$<sal hex>$<hash hex>
export async function hashearContrasena(contrasena: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await scryptAsync(contrasena, sal, LARGO_CLAVE);
  return `scrypt$${sal.toString('hex')}$${hash.toString('hex')}`;
}

export async function verificarContrasena(contrasena: string, guardada: string): Promise<boolean> {
  const [algoritmo, salHex, hashHex] = guardada.split('$');
  if (algoritmo !== 'scrypt' || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  const hash = await scryptAsync(contrasena, Buffer.from(salHex, 'hex'), esperado.length);
  return timingSafeEqual(hash, esperado);
}
