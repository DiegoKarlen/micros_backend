import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env';

const DATABASE_URL = 'mysql://user:secret@127.0.0.1:3306/micros';

describe('loadConfig', () => {
  it('uses development defaults when only the database is set', () => {
    const config = loadConfig({ DATABASE_URL });
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      FRONTEND_URL: ['http://localhost:5173'],
      LOG_LEVEL: 'info',
      BODY_LIMIT: '100kb',
      TRUST_PROXY: 0,
      isProduction: false,
    });
  });

  it('is silent in tests unless a log level is given', () => {
    expect(loadConfig({ NODE_ENV: 'test', DATABASE_URL }).LOG_LEVEL).toBe('silent');
    expect(loadConfig({ NODE_ENV: 'test', DATABASE_URL, LOG_LEVEL: 'debug' }).LOG_LEVEL).toBe('debug');
  });

  it('splits several frontend origins', () => {
    const config = loadConfig({ DATABASE_URL, FRONTEND_URL: 'https://a.test, https://b.test' });
    expect(config.FRONTEND_URL).toEqual(['https://a.test', 'https://b.test']);
  });

  it('requires the database connection', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'postgres://localhost/db' })).toThrow(/DATABASE_URL/);
  });

  it('rejects an invalid port and body limit', () => {
    expect(() => loadConfig({ DATABASE_URL, PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ DATABASE_URL, BODY_LIMIT: 'lots' })).toThrow(/BODY_LIMIT/);
  });

  it('[RNF-11] refuses to start in production without the frontend origin', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL })).toThrow(/FRONTEND_URL: required/);
  });

  it('[RNF-11] refuses to start in production with the example secrets', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        FRONTEND_URL: 'https://micros.test',
        DATABASE_URL: 'mysql://root:change-me@db:3306/micros',
      }),
    ).toThrow(/DATABASE_URL: uses the example password/);
  });

  it('starts in production with real values', () => {
    const config = loadConfig({ NODE_ENV: 'production', FRONTEND_URL: 'https://micros.test', DATABASE_URL });
    expect(config.isProduction).toBe(true);
    expect(config.FRONTEND_URL).toEqual(['https://micros.test']);
  });
});
