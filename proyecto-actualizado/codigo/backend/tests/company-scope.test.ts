import { describe, expect, it } from 'vitest';
import {
  assertCompanyScope,
  companyData,
  companyWhere,
  MissingCompanyScopeError,
  type CompanyScope,
} from '../src/repositories/company-scope';

const scope: CompanyScope = { companyId: 7n };

describe('company scope (RN-08)', () => {
  it('[RN-08] adds the active company to every where clause', () => {
    expect(companyWhere(scope)).toEqual({ companyId: 7n });
    expect(companyWhere(scope, { id: 3n, active: true })).toEqual({ id: 3n, active: true, companyId: 7n });
  });

  it('[RN-08] refuses a where clause for another company', () => {
    expect(() => companyWhere(scope, { companyId: 8n })).toThrow(MissingCompanyScopeError);
  });

  it('accepts a where clause that already names the same company', () => {
    expect(companyWhere(scope, { companyId: 7n, id: 1n })).toEqual({ companyId: 7n, id: 1n });
  });

  it('[RN-08] puts new rows in the active company, whatever the data says', () => {
    expect(companyData(scope, { name: 'Colegio', companyId: 99n })).toEqual({ name: 'Colegio', companyId: 7n });
  });

  it('[RN-08] fails without a valid company', () => {
    expect(() => assertCompanyScope(undefined)).toThrow(/no scope/);
    expect(() => assertCompanyScope(null)).toThrow(MissingCompanyScopeError);
    expect(() => companyWhere({ companyId: 0n })).toThrow(/positive bigint/);
    expect(() => companyData({ companyId: 7 as unknown as bigint }, {})).toThrow(/positive bigint/);
  });
});
