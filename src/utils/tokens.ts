import { createHash, randomBytes } from 'node:crypto';

export const hashearToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const generarToken = () => randomBytes(32).toString('base64url');
