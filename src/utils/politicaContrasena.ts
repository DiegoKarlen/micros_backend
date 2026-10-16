import { z } from 'zod';

export const LARGO_MINIMO_CONTRASENA = 8;

export const esquemaContrasena = z
  .string()
  .min(LARGO_MINIMO_CONTRASENA, `La contraseña debe tener al menos ${LARGO_MINIMO_CONTRASENA} caracteres`)
  .max(200);
