import { describe, expect, it } from 'vitest';
import {
  activeCompanyRequestSchema,
  registerCompanyRequestSchema,
  updateCompanyRequestSchema,
  updateCompanyStatusRequestSchema,
} from './companies';
import { listMembersQuerySchema, updateMemberRequestSchema } from './members';

const company = {
  name: ' Transportes Sur ',
  country: 'uy',
  timeZone: 'America/Montevideo',
  contactName: 'Laura Díaz',
  contactPhone: '+598 99 555 444',
  contactEmail: 'Laura@Sur.UY',
};

describe('company schemas', () => {
  it('[P-01] registers a company with name, country, time zone and a required contact', () => {
    expect(registerCompanyRequestSchema.parse(company)).toEqual({
      ...company,
      name: 'Transportes Sur',
      country: 'UY',
      contactEmail: 'laura@sur.uy',
    });
    for (const field of ['contactName', 'contactPhone', 'contactEmail'] as const) {
      const rest: Partial<typeof company> = { ...company };
      delete rest[field];
      expect(registerCompanyRequestSchema.safeParse(rest).success).toBe(false);
    }
  });

  it('[RNF-19] accepts only real time zones and two-letter countries', () => {
    expect(registerCompanyRequestSchema.safeParse({ ...company, timeZone: 'Mars/Olympus' }).success).toBe(false);
    expect(registerCompanyRequestSchema.safeParse({ ...company, country: 'URY' }).success).toBe(false);
    expect(registerCompanyRequestSchema.safeParse({ ...company, contactEmail: 'no-es-un-email' }).success).toBe(false);
  });

  it('[E-01] edits only what comes and asks for at least one field', () => {
    expect(updateCompanyRequestSchema.parse({ timeZone: 'America/Argentina/Buenos_Aires' })).toEqual({
      timeZone: 'America/Argentina/Buenos_Aires',
    });
    expect(updateCompanyRequestSchema.safeParse({}).success).toBe(false);
  });

  it('[A-04] the active company is a numeric id', () => {
    expect(activeCompanyRequestSchema.parse({ companyId: '12' })).toEqual({ companyId: '12' });
    expect(activeCompanyRequestSchema.safeParse({ companyId: '0' }).success).toBe(false);
    expect(activeCompanyRequestSchema.safeParse({ companyId: 'abc' }).success).toBe(false);
  });
});

describe('member schemas', () => {
  it('[E-02] lists with role and status filters, 50 per page by default', () => {
    expect(listMembersQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(listMembersQuerySchema.parse({ role: 'DRIVER', page: '2', pageSize: '10' })).toEqual({
      role: 'DRIVER',
      page: 2,
      pageSize: 10,
    });
    expect(listMembersQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(listMembersQuerySchema.safeParse({ role: 'GUARDIAN' }).success).toBe(false);
  });

  it('[E-02] a change carries the role or the status', () => {
    expect(updateMemberRequestSchema.parse({ status: 'INACTIVE' })).toEqual({ status: 'INACTIVE' });
    expect(updateMemberRequestSchema.safeParse({}).success).toBe(false);
  });

  it('[P-02] the new status is active, suspended or inactive; the trial is not chosen', () => {
    for (const status of ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const) {
      expect(updateCompanyStatusRequestSchema.parse({ status })).toEqual({ status });
    }
    for (const status of ['TRIAL', 'active', undefined]) {
      const result = updateCompanyStatusRequestSchema.safeParse({ status });
      expect(result.error?.issues.map((issue) => issue.message)).toEqual(['Elegí activa, suspendida o de baja.']);
    }
  });
});
