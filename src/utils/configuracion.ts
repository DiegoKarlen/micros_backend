import 'dotenv/config';
import { z } from 'zod';

const SECRETO_DESARROLLO = 'secreto-solo-para-desarrollo-no-usar-en-produccion';

const esquemaEntorno = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PUERTO: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().optional(),
    // En producción es el único origen aceptado por CORS; también arma los links de los emails
    FRONTEND_URL: z.string().url().default('http://localhost:5173'),
    JWT_SECRETO: z.string().min(32).optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PUERTO: z.coerce.number().int().positive().default(587),
    SMTP_SEGURO: z.enum(['true', 'false']).default('false'),
    SMTP_USUARIO: z.string().optional(),
    SMTP_CLAVE: z.string().optional(),
    // Geocodificación de direcciones; sin clave las coordenadas se cargan a mano
    GOOGLE_MAPS_API_KEY: z.string().optional(),
    // Zona horaria por defecto (cada empresa tiene la suya; esta se usa para tareas globales)
    ZONA_HORARIA: z.string().default('America/Montevideo'),
    // Búsqueda de direcciones: auto (Google si hay clave, si no OpenStreetMap), google o nominatim
    GEOCODIFICACION_PROVEEDOR: z.enum(['auto', 'google', 'nominatim']).default('auto'),
    // Servidor de Nominatim (OpenStreetMap). El público permite 1 búsqueda por segundo.
    NOMINATIM_URL: z.string().url().default('https://nominatim.openstreetmap.org'),
    // Servidor de Photon (OpenStreetMap): sugerencias de lugares por nombre cuando no hay clave de Google
    PHOTON_URL: z.string().url().default('https://photon.komoot.io'),
    CORREO_REMITENTE: z.string().default('Micros escolares <no-responder@micros.local>'),
    // Opcional: token de acceso de Expo si el proyecto exige push autenticados
    EXPO_ACCESS_TOKEN: z.string().optional(),
  })
  .superRefine((entorno, ctx) => {
    if (entorno.NODE_ENV === 'production' && !entorno.JWT_SECRETO) {
      ctx.addIssue({ code: 'custom', path: ['JWT_SECRETO'], message: 'JWT_SECRETO es obligatorio en producción' });
    }
  })
  .transform((entorno) => ({ ...entorno, JWT_SECRETO: entorno.JWT_SECRETO ?? SECRETO_DESARROLLO }));

// Una variable vacía en el .env (JWT_SECRETO=) cuenta como no definida
const entornoDefinido = Object.fromEntries(Object.entries(process.env).filter(([, valor]) => valor !== ''));

export const configuracion = esquemaEntorno.parse(entornoDefinido);
export const esProduccion = configuracion.NODE_ENV === 'production';
