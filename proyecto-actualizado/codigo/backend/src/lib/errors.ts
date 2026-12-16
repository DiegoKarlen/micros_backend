/**
 * Error esperable de la API. El manejador de errores lo convierte en
 * `{ error: { code, message, fields? } }` (doc 8).
 * `message` es para mostrar al usuario: en español, en lenguaje simple y diciendo qué hacer (UX-09).
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    /** Headers que acompañan la respuesta (por ejemplo Retry-After en un 429). */
    readonly headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Mensajes comunes, en un solo lugar para que digan siempre lo mismo. */
export const messages = {
  validation: 'Revisá los datos marcados y probá de nuevo.',
  notFound: 'No encontramos lo que buscás. Puede que se haya borrado o que el link esté mal.',
  invalidJson: 'No pudimos leer los datos que mandaste. Probá de nuevo.',
  payloadTooLarge: 'Lo que mandaste es demasiado grande. Probá con menos datos.',
  tooManyRequests: 'Hiciste demasiados intentos seguidos. Esperá unos minutos y probá de nuevo.',
  internal: 'Algo salió mal de nuestro lado. Probá de nuevo en un rato. Si sigue pasando, avisanos con este código.',
} as const;

export const notFound = (message: string = messages.notFound) => new AppError(404, 'NOT_FOUND', message);
