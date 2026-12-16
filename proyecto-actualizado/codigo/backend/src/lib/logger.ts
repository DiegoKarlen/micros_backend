import { pino, type DestinationStream, type Logger, type LevelWithSilent } from 'pino';

export type { Logger };

/**
 * Campos que nunca se escriben en el log (datos personales y secretos).
 * Los logs de requests solo guardan método, ruta, estado y tiempo; esto cubre lo que se loguee a mano.
 */
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.refreshToken',
  '*.accessToken',
  '*.email',
  '*.phone',
  '*.firstName',
  '*.lastName',
  '*.document',
  '*.address',
  '*.latitude',
  '*.longitude',
];

/** Logger JSON de una línea por evento. `destination` sirve para leer los logs en los tests. */
export function createLogger(level: LevelWithSilent, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: 'micros-api' },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
    },
    destination,
  );
}
