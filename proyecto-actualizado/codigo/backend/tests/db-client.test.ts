import { describe, expect, it } from 'vitest';
import { toDriverUrl } from '../src/db/client';

describe('toDriverUrl', () => {
  it('lets the MariaDB driver fetch the MySQL 8 public key', () => {
    expect(toDriverUrl('mysql://u:p@127.0.0.1:3308/micros')).toBe(
      'mysql://u:p@127.0.0.1:3308/micros?allowPublicKeyRetrieval=true',
    );
  });

  it('keeps a value that is already set', () => {
    const url = 'mysql://u:p@db:3306/micros?allowPublicKeyRetrieval=false';
    expect(toDriverUrl(url)).toBe(url);
  });
});
