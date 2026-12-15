import { describe, expect, it } from 'vitest';
import { loadDatabaseConfig } from '../src/config/database';
import { createPrismaClient, toDriverUrl } from '../src/db/client';

describe('loadDatabaseConfig', () => {
  it('reads DATABASE_URL', () => {
    const url = 'mysql://root:secret@127.0.0.1:3308/micros';
    expect(loadDatabaseConfig({ DATABASE_URL: url })).toEqual({ DATABASE_URL: url });
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() => loadDatabaseConfig({})).toThrow(/DATABASE_URL/);
  });

  it('fails when DATABASE_URL is not a MySQL URL', () => {
    expect(() => loadDatabaseConfig({ DATABASE_URL: 'postgres://localhost/db' })).toThrow(/DATABASE_URL/);
  });
});

describe('toDriverUrl', () => {
  it('enables public key retrieval for MySQL 8', () => {
    expect(toDriverUrl('mysql://root:x@127.0.0.1:3308/micros')).toContain('allowPublicKeyRetrieval=true');
  });

  it('keeps an explicit allowPublicKeyRetrieval value', () => {
    expect(toDriverUrl('mysql://root:x@db:3306/micros?allowPublicKeyRetrieval=false')).toContain(
      'allowPublicKeyRetrieval=false',
    );
  });
});

describe('createPrismaClient', () => {
  it('creates a client without connecting', async () => {
    const prisma = createPrismaClient('mysql://root:x@127.0.0.1:3308/micros');
    expect(typeof prisma.passenger.findMany).toBe('function');
    await prisma.$disconnect();
  });
});
