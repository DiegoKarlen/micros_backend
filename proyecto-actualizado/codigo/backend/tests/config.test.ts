import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env';

const DATABASE_URL = 'mysql://user:secret@127.0.0.1:3306/micros';
const JWT_SECRET = 'a-real-secret-with-more-than-32-characters';
const BASE = { DATABASE_URL, JWT_SECRET };
const PRODUCTION = {
  ...BASE,
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://micros.test',
  SMTP_HOST: 'smtp.test',
  OSRM_URL: 'https://osrm.test',
};

describe('loadConfig', () => {
  it('uses development defaults when only the secrets are set', () => {
    const config = loadConfig(BASE);
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      FRONTEND_URL: ['http://localhost:5173'],
      PASSWORD_RESET_URL: 'http://localhost:5173/reset-password',
      LOG_LEVEL: 'info',
      BODY_LIMIT: '100kb',
      TRUST_PROXY: 0,
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      JOBS_ENABLED: true,
      JOBS_TIME_ZONE: 'America/Montevideo',
      isProduction: false,
    });
  });

  it('turns the scheduled jobs off and changes their time zone', () => {
    expect(loadConfig({ ...BASE, JOBS_ENABLED: 'false', JOBS_TIME_ZONE: 'Europe/Madrid' })).toMatchObject({
      JOBS_ENABLED: false,
      JOBS_TIME_ZONE: 'Europe/Madrid',
    });
    expect(() => loadConfig({ ...BASE, JOBS_TIME_ZONE: 'Mars/Olympus' })).toThrow(
      'JOBS_TIME_ZONE: must be an IANA time zone, like America/Montevideo',
    );
    expect(() => loadConfig({ ...BASE, JOBS_ENABLED: 'yes' })).toThrow(/JOBS_ENABLED/);
  });

  it('[R-14] searches places with Google when there is a key, or OpenStreetMap, by default', () => {
    expect(loadConfig(BASE)).toMatchObject({
      PLACES_PROVIDER: 'auto',
      NOMINATIM_URL: 'https://nominatim.openstreetmap.org',
      PHOTON_URL: 'https://photon.komoot.io',
      PLACES_USER_AGENT: 'MICROS/2.0',
    });
    expect(loadConfig({ ...BASE, PLACES_PROVIDER: 'google', GOOGLE_MAPS_API_KEY: 'k' })).toMatchObject({
      PLACES_PROVIDER: 'google',
      GOOGLE_MAPS_API_KEY: 'k',
    });
    expect(() => loadConfig({ ...BASE, PLACES_PROVIDER: 'google' })).toThrow(
      'GOOGLE_MAPS_API_KEY: required with PLACES_PROVIDER=google',
    );
    expect(() => loadConfig({ ...BASE, PLACES_PROVIDER: 'google', GOOGLE_MAPS_API_KEY: '' })).toThrow(
      'GOOGLE_MAPS_API_KEY',
    );
    expect(() => loadConfig({ ...BASE, PLACES_PROVIDER: 'mapbox' })).toThrow('PLACES_PROVIDER');
    expect(() => loadConfig({ ...BASE, NOMINATIM_URL: 'no-url' })).toThrow('NOMINATIM_URL');
    expect(() => loadConfig({ ...BASE, PLACES_USER_AGENT: '' })).toThrow('PLACES_USER_AGENT');
  });

  it('[N-09] pushes with Expo by default, with an optional access token, or not at all', () => {
    expect(loadConfig(BASE)).toMatchObject({
      PUSH_PROVIDER: 'expo',
      EXPO_PUSH_URL: 'https://exp.host/--/api/v2/push/send',
    });
    expect(loadConfig(BASE).EXPO_ACCESS_TOKEN).toBeUndefined();
    expect(loadConfig({ ...BASE, PUSH_PROVIDER: 'none', EXPO_ACCESS_TOKEN: 'tok' })).toMatchObject({
      PUSH_PROVIDER: 'none',
      EXPO_ACCESS_TOKEN: 'tok',
    });
    expect(() => loadConfig({ ...BASE, PUSH_PROVIDER: 'firebase' })).toThrow('PUSH_PROVIDER');
    expect(() => loadConfig({ ...BASE, EXPO_PUSH_URL: 'no-url' })).toThrow('EXPO_PUSH_URL');
  });

  it('[R-06] calculates the times of a route with Google or OSRM, if they are configured', () => {
    expect(loadConfig(BASE)).toMatchObject({ ROUTES_PROVIDER: 'auto' });
    expect(loadConfig(BASE).OSRM_URL).toBeUndefined();
    const url = 'http://localhost:5000';
    expect(loadConfig({ ...BASE, ROUTES_PROVIDER: 'osrm', OSRM_URL: url })).toMatchObject({ OSRM_URL: url });
    expect(loadConfig({ ...BASE, ROUTES_PROVIDER: 'google', GOOGLE_MAPS_API_KEY: 'k' }).ROUTES_PROVIDER).toBe('google');
    expect(loadConfig({ ...BASE, ROUTES_PROVIDER: 'none' }).ROUTES_PROVIDER).toBe('none');
    expect(() => loadConfig({ ...BASE, ROUTES_PROVIDER: 'osrm' })).toThrow(
      'OSRM_URL: required with ROUTES_PROVIDER=osrm',
    );
    expect(() => loadConfig({ ...BASE, ROUTES_PROVIDER: 'google' })).toThrow(
      'GOOGLE_MAPS_API_KEY: required with ROUTES_PROVIDER=google',
    );
    expect(() => loadConfig({ ...BASE, ROUTES_PROVIDER: 'mapbox' })).toThrow('ROUTES_PROVIDER');
    expect(() => loadConfig({ ...BASE, OSRM_URL: 'no-url' })).toThrow('OSRM_URL');
  });

  it('is silent in tests unless a log level is given', () => {
    expect(loadConfig({ ...BASE, NODE_ENV: 'test' }).LOG_LEVEL).toBe('silent');
    expect(loadConfig({ ...BASE, NODE_ENV: 'test', LOG_LEVEL: 'debug' }).LOG_LEVEL).toBe('debug');
  });

  it('splits several frontend origins and builds the reset link from the first one', () => {
    const config = loadConfig({ ...BASE, FRONTEND_URL: 'https://a.test, https://b.test', SMTP_SECURE: 'true' });
    expect(config.FRONTEND_URL).toEqual(['https://a.test', 'https://b.test']);
    expect(config.PASSWORD_RESET_URL).toBe('https://a.test/reset-password');
    expect(config.SMTP_SECURE).toBe(true);
  });

  it('accepts its own reset link page', () => {
    const config = loadConfig({ ...BASE, PASSWORD_RESET_URL: 'https://app.micros.test/reset' });
    expect(config.PASSWORD_RESET_URL).toBe('https://app.micros.test/reset');
  });

  it('requires the database connection and the token secret', () => {
    expect(() => loadConfig({ JWT_SECRET })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ JWT_SECRET, DATABASE_URL: 'postgres://localhost/db' })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ DATABASE_URL, JWT_SECRET: 'short' })).toThrow(/JWT_SECRET: must have at least 32/);
  });

  it('rejects an invalid port and body limit', () => {
    expect(() => loadConfig({ ...BASE, PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ ...BASE, BODY_LIMIT: 'lots' })).toThrow(/BODY_LIMIT/);
  });

  it('[RNF-11] refuses to start in production without the frontend origin or the mail server', () => {
    expect(() => loadConfig({ ...PRODUCTION, FRONTEND_URL: undefined })).toThrow(/FRONTEND_URL: required/);
    expect(() => loadConfig({ ...PRODUCTION, SMTP_HOST: undefined })).toThrow(/SMTP_HOST: required/);
  });

  it('[RNF-11] refuses to start in production with the example secrets', () => {
    expect(() => loadConfig({ ...PRODUCTION, DATABASE_URL: 'mysql://root:change-me@db:3306/micros' })).toThrow(
      /DATABASE_URL: uses the example password/,
    );
    expect(() => loadConfig({ ...PRODUCTION, JWT_SECRET: 'change-me-to-a-long-random-secret-please' })).toThrow(
      /JWT_SECRET: uses the example value/,
    );
  });

  it('[R-06] [D-48] refuses to start in production with straight-line times only', () => {
    const straight = { ...PRODUCTION, OSRM_URL: undefined };
    const error = /ROUTES_PROVIDER: google or osrm required in production/;
    expect(() => loadConfig(straight)).toThrow(error);
    expect(() => loadConfig({ ...PRODUCTION, ROUTES_PROVIDER: 'none' })).toThrow(error);
    expect(loadConfig({ ...straight, GOOGLE_MAPS_API_KEY: 'key' }).ROUTES_PROVIDER).toBe('auto');
    // En desarrollo alcanza con la línea recta.
    expect(loadConfig({ ...BASE, ROUTES_PROVIDER: 'none' }).ROUTES_PROVIDER).toBe('none');
  });

  it('starts in production with real values', () => {
    const config = loadConfig(PRODUCTION);
    expect(config.isProduction).toBe(true);
    expect(config.FRONTEND_URL).toEqual(['https://micros.test']);
  });
});
