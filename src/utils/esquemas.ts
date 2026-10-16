import { z } from 'zod';

// Esquemas Zod que se repiten entre rutas.

export const esquemaId = z.string().uuid('Id inválido');
export const esquemaParamsId = z.object({ id: esquemaId });

export const esquemaEmail = z.string().trim().toLowerCase().email('Email inválido').max(200);
export const esquemaTelefono = z.string().trim().max(30);
export const esquemaTextoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((texto) => (texto === '' ? null : texto))
    .nullable()
    .optional();

export const esquemaLatitud = z.coerce.number().min(-90).max(90);
export const esquemaLongitud = z.coerce.number().min(-180).max(180);

// "07:30" → Date en 1970-01-01 UTC, como lo guarda Prisma en columnas TIME
export const esquemaHora = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)')
  .transform((hora) => new Date(`1970-01-01T${hora}:00Z`));

// "2026-10-16" → Date a medianoche UTC, como lo guarda Prisma en columnas DATE
export const esquemaFecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)')
  .transform((fecha) => new Date(`${fecha}T00:00:00Z`))
  .refine((fecha) => !Number.isNaN(fecha.getTime()), 'Fecha inválida');

// Días ISO 1 = lunes … 7 = domingo; se guardan como "1,2,3"
export const esquemaDiasSemana = z
  .array(z.number().int().min(1).max(7))
  .min(1, 'Elegí al menos un día')
  .transform((dias) => [...new Set(dias)].sort((a, b) => a - b).join(','));

export const esquemaPeriodo = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Periodo inválido (AAAA-MM)');

export const esquemaBusqueda = z.object({ busqueda: z.string().trim().max(100).optional() });

// Formatos de salida
export const horaATexto = (hora: Date | null) => (hora ? hora.toISOString().slice(11, 16) : null);
export const fechaATexto = (fecha: Date | null) => (fecha ? fecha.toISOString().slice(0, 10) : null);
export const diasATexto = (dias: string) => dias.split(',').filter(Boolean).map(Number);
