import type { Logger } from './logger';

interface Closable {
  close(callback: (error?: Error) => void): unknown;
}

interface ShutdownDeps {
  server: Closable;
  disconnect: () => Promise<void>;
  logger: Logger;
  /** Si no terminó en este tiempo, se corta igual. */
  timeoutMs?: number;
  exit?: (code: number) => void;
}

/**
 * Apagado ordenado: deja de aceptar conexiones, espera las requests en curso,
 * cierra la base y sale. Llamarla dos veces no hace nada la segunda.
 */
export function createShutdown({ server, disconnect, logger, timeoutMs = 10_000, exit = process.exit }: ShutdownDeps) {
  let shuttingDown = false;

  return async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');

    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'shutdown timed out, forcing exit');
      exit(1);
    }, timeoutMs);
    timer.unref();

    try {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      await disconnect();
      clearTimeout(timer);
      logger.info('shutdown complete');
      exit(0);
    } catch (error) {
      clearTimeout(timer);
      logger.error({ err: error }, 'shutdown failed');
      exit(1);
    }
  };
}
