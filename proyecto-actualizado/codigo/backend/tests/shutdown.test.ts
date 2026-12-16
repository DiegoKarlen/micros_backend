import { describe, expect, it, vi } from 'vitest';
import { createShutdown } from '../src/lib/shutdown';
import { memoryLogger } from './helpers/app';

function setup(closeError?: Error) {
  const { logger, lines } = memoryLogger();
  const server = { close: vi.fn((callback: (error?: Error) => void) => callback(closeError)) };
  const disconnect = vi.fn(async () => {});
  const exit = vi.fn();
  return {
    shutdown: createShutdown({ server, disconnect, logger, exit, timeoutMs: 50 }),
    server,
    disconnect,
    exit,
    lines,
  };
}

describe('graceful shutdown', () => {
  it('closes the HTTP server, then the database, and exits with 0', async () => {
    const { shutdown, server, disconnect, exit } = setup();
    await shutdown('SIGTERM');

    expect(server.close).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('does nothing the second time', async () => {
    const { shutdown, server } = setup();
    await shutdown('SIGTERM');
    await shutdown('SIGINT');

    expect(server.close).toHaveBeenCalledOnce();
  });

  it('exits with 1 when closing fails', async () => {
    const { shutdown, disconnect, exit, lines } = setup(new Error('busy'));
    await shutdown('SIGTERM');

    expect(disconnect).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    expect(lines.some((line) => line.msg === 'shutdown failed')).toBe(true);
  });

  it('forces the exit when it takes too long', async () => {
    vi.useFakeTimers();
    const { logger } = memoryLogger();
    const exit = vi.fn();
    const server = { close: vi.fn() };
    const shutdown = createShutdown({ server, disconnect: async () => {}, logger, exit, timeoutMs: 1000 });

    void shutdown('SIGTERM');
    vi.advanceTimersByTime(1000);
    expect(exit).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });
});
