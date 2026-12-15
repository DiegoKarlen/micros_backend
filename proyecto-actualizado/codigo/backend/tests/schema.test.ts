import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * RN-08: toda consulta filtra por la empresa activa. Para eso, toda tabla con datos de una empresa
 * tiene que llegar a company_id: directo o por una relación obligatoria con su tabla madre.
 */

// Tablas que no son de ninguna empresa, con el motivo
const NOT_COMPANY_DATA: Record<string, string> = {
  Company: 'es la empresa',
  User: 'una cuenta puede estar en varias empresas (RN-04)',
  Session: 'sesión del usuario',
  Device: 'celular del usuario',
  PasswordResetToken: 'recuperación de contraseña del usuario',
  LoginAttempt: 'bloqueo por intentos, antes de saber la empresa',
  TermsVersion: 'términos del sistema',
  Consent: 'aceptación de los términos del sistema por el usuario',
  NotificationPreference: 'preferencias del usuario',
  PriceTier: 'franjas del sistema',
  Parameter: 'parámetros del sistema',
};

// Tablas con company_id opcional: una fila sin empresa es del sistema
const OPTIONAL_COMPANY: Record<string, string> = {
  QuickMessage: 'sin empresa es una frase general del sistema',
  ChangeLog: 'sin empresa es un cambio del administrador del sistema',
};

type Field = { name: string; type: string; optional: boolean; isList: boolean; relationFields?: string[] };

function parseModels(schema: string): Map<string, Field[]> {
  const models = new Map<string, Field[]>();
  for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const fields: Field[] = [];
    for (const line of match[2]!.split('\n')) {
      const field = /^\s+(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(line);
      if (!field) continue;
      const relation = /fields: \[([^\]]+)\]/.exec(field[5]!);
      fields.push({
        name: field[1]!,
        type: field[2]!,
        isList: Boolean(field[3]),
        optional: Boolean(field[4]),
        relationFields: relation?.[1]!.split(',').map((name) => name.trim()),
      });
    }
    models.set(match[1]!, fields);
  }
  return models;
}

const models = parseModels(readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8'));

function reachesCompany(model: string, seen = new Set<string>()): boolean {
  if (seen.has(model)) return false;
  seen.add(model);
  const fields = models.get(model) ?? [];
  if (fields.some((field) => field.name === 'companyId' && (!field.optional || model in OPTIONAL_COMPANY))) return true;
  return fields.some(
    (field) => field.relationFields && !field.optional && !field.isList && reachesCompany(field.type, seen),
  );
}

describe('database schema', () => {
  it('has the 43 tables of doc 7', () => {
    expect(models.size).toBe(43);
  });

  it('[RN-08] every table with company data reaches company_id, directly or through its parent table', () => {
    const missing = [...models.keys()].filter((model) => !(model in NOT_COMPANY_DATA) && !reachesCompany(model));
    expect(missing).toEqual([]);
  });

  it('[RN-08] the list of tables without a company only names tables that exist and have no company_id', () => {
    for (const model of Object.keys(NOT_COMPANY_DATA)) {
      expect(models.has(model), model).toBe(true);
      if (model !== 'Company') expect(reachesCompany(model), model).toBe(false);
    }
    for (const model of Object.keys(OPTIONAL_COMPANY)) {
      expect(models.get(model)?.find((field) => field.name === 'companyId')?.optional, model).toBe(true);
    }
  });

  it('[RN-71] every table people can deactivate has a logical deletion field', () => {
    const withoutLogicalDelete = [
      'User',
      'CompanyMember',
      'Vehicle',
      'Destination',
      'Passenger',
      'FamilyMember',
      'Address',
      'Route',
      'Stop',
      'RouteAssignment',
      'QuickMessage',
    ].filter(
      (model) =>
        !models.get(model)?.some((field) => ['active', 'status', 'deactivatedAt', 'deletedAt'].includes(field.name)),
    );
    expect(withoutLogicalDelete).toEqual([]);
  });
});
