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
  it('closes the HTTP server, then the database, exits with 0 and logs each step', async () => {
    vi.useFakeTimers();
    const { shutdown, server, disconnect, exit, lines } = setup();
    await shutdown('SIGTERM');

    expect(server.close).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(exit.mock.calls).toEqual([[0]]);
    expect(lines.map(({ msg, signal }) => ({ msg, signal }))).toEqual([
      { msg: 'shutting down', signal: 'SIGTERM' },
      { msg: 'shutdown complete', signal: undefined },
    ]);
    // El tiempo límite se cancela: no sale con 1 después.
    vi.advanceTimersByTime(1000);
    expect(exit.mock.calls).toEqual([[0]]);
    vi.useRealTimers();
  });

  it('the time limit does not keep the process alive', async () => {
    const unref = vi.fn();
    const realSetTimeout = setTimeout;
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((...args: Parameters<typeof setTimeout>) => {
      const timer = realSetTimeout(...args);
      return Object.assign(timer, { unref: () => (unref(), timer) });
    }) as typeof setTimeout);
    const { shutdown } = setup();
    await shutdown('SIGTERM');
    spy.mockRestore();
    expect(unref).toHaveBeenCalledOnce();
  });

  it('does nothing the second time', async () => {
    const { shutdown, server } = setup();
    await shutdown('SIGTERM');
    await shutdown('SIGINT');

    expect(server.close).toHaveBeenCalledOnce();
  });

  it('exits with 1 when closing fails, once', async () => {
    vi.useFakeTimers();
    const { shutdown, disconnect, exit, lines } = setup(new Error('busy'));
    await shutdown('SIGTERM');

    expect(disconnect).not.toHaveBeenCalled();
    expect(lines.find((line) => line.msg === 'shutdown failed')).toMatchObject({ level: 50, err: { message: 'busy' } });
    vi.advanceTimersByTime(1000);
    expect(exit.mock.calls).toEqual([[1]]);
    vi.useRealTimers();
  });

  it('forces the exit when it takes too long', async () => {
    vi.useFakeTimers();
    const { logger, lines } = memoryLogger();
    const exit = vi.fn();
    const server = { close: vi.fn() };
    const shutdown = createShutdown({ server, disconnect: async () => {}, logger, exit, timeoutMs: 1000 });

    void shutdown('SIGTERM');
    vi.advanceTimersByTime(999);
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(lines.find((line) => line.msg === 'shutdown timed out, forcing exit')).toMatchObject({
      level: 50,
      timeoutMs: 1000,
    });
    vi.useRealTimers();
  });
});
