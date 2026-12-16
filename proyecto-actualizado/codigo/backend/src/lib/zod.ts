import { z } from 'zod';

// Mensajes de validación de Zod en español (UX-09). Los esquemas de @micros/shared
// pueden traer su propio mensaje, más simple, para cada campo.
z.config(z.locales.es());
