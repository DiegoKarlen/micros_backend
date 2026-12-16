import { decodeJwt, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { AccessTokenError, createAccessTokens, hashToken, randomToken } from '../src/lib/tokens';
import { TEST_JWT_SECRET } from './helpers/app';

const tokens = createAccessTokens(TEST_JWT_SECRET);
const key = new TextEncoder().encode(TEST_JWT_SECRET);
const now = new Date('2026-12-16T12:00:00Z');

async function forge(payload: Record<string, unknown>, subject?: string) {
  const jwt = new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).setIssuer('micros-api').setExpirationTime('1h');
  if (subject) jwt.setSubject(subject);
  return jwt.sign(key);
}

describe('tokens', () => {
  it('[A-06] keeps only the hash of a random token', () => {
    const token = randomToken();
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
    expect(randomToken()).not.toBe(token);
  });

  it('[A-06] signs an access token with the user, the session and the active company', async () => {
    const signed = await tokens.sign({ userId: 4n, sessionId: 'family-1', activeCompanyId: 12n }, now);
    await expect(tokens.verify(signed, now)).resolves.toEqual({
      userId: 4n,
      sessionId: 'family-1',
      activeCompanyId: 12n,
    });

    // Firmado por esta API: otro emisor no sirve.
    expect(decodeJwt(signed).iss).toBe('micros-api');
    const noCompany = await tokens.sign({ userId: 4n, sessionId: 'family-1', activeCompanyId: null }, now);
    await expect(tokens.verify(noCompany, now)).resolves.toMatchObject({ activeCompanyId: null });
  });

  it('[A-06] tells an expired token from an invalid one', async () => {
    const signed = await tokens.sign({ userId: 4n, sessionId: 'f', activeCompanyId: null }, now);
    await expect(tokens.verify(signed, new Date(now.getTime() + 16 * 60_000))).rejects.toMatchObject({
      reason: 'expired',
    });
    await expect(createAccessTokens('another-secret-with-32-characters-ok!').verify(signed, now)).rejects.toMatchObject(
      {
        reason: 'invalid',
      },
    );
  });

  it('rejects a well-signed token with unexpected content', async () => {
    const cases = [
      await forge({ sid: 'f', cid: null }),
      await forge({ sid: 'f', cid: null }, 'not-a-number'),
      await forge({ cid: null }, '4'),
      await forge({ sid: 'f', cid: 'x' }, '4'),
      await forge({ sid: 'f', cid: 'x12' }, '4'),
      await forge({ sid: 'f', cid: '12x' }, '4'),
      await forge({ sid: 'f', cid: null }, 'x4'),
      await forge({ sid: 'f', cid: null }, '4x'),
      await forge({ sid: 'f', cid: 12 }, '4'),
    ];
    for (const token of cases) {
      const error = await tokens.verify(token).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(AccessTokenError);
      expect(error).toMatchObject({ reason: 'invalid', name: 'AccessTokenError', message: 'Access token invalid' });
    }
  });
});
