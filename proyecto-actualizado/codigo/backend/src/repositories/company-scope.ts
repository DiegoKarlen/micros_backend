/**
 * Empresa activa con la que trabaja quien hace el pedido (A-04). La arma el service
 * a partir del token, nunca a partir de un id que manda el cliente (RN-08).
 */
export interface CompanyScope {
  readonly companyId: bigint;
}

export class MissingCompanyScopeError extends Error {
  constructor(detail: string) {
    super(`Company scope required (RN-08): ${detail}`);
    this.name = 'MissingCompanyScopeError';
  }
}

/** Falla si no hay una empresa válida. Es un error de programación, no del usuario: responde 500. */
export function assertCompanyScope(scope: CompanyScope | null | undefined): asserts scope is CompanyScope {
  if (!scope) throw new MissingCompanyScopeError('no scope given');
  if (typeof scope.companyId !== 'bigint' || scope.companyId <= 0n) {
    throw new MissingCompanyScopeError('companyId must be a positive bigint');
  }
}

/**
 * Agrega `companyId` al `where` de una consulta de Prisma (RN-08). Todo repository de una tabla
 * con datos de una empresa lo usa en cada lectura, cambio y baja:
 *
 *   prisma.vehicle.findFirst({ where: companyWhere(scope, { id }) })
 *
 * Un `where` que ya trae otra empresa es un error: nunca se consulta una empresa ajena.
 * Las tablas que llegan a la empresa por su tabla madre filtran por la relación
 * (por ejemplo `{ route: companyWhere(scope) }`).
 */
export function companyWhere<W extends object>(
  scope: CompanyScope,
  where?: W & { companyId?: unknown },
): W & { companyId: bigint } {
  assertCompanyScope(scope);
  if (where && 'companyId' in where && where.companyId !== undefined && where.companyId !== scope.companyId) {
    throw new MissingCompanyScopeError('the where clause asks for another company');
  }
  return { ...(where ?? ({} as W)), companyId: scope.companyId };
}

/** Lo mismo para los datos de un alta: la fila nueva queda siempre en la empresa activa. */
export function companyData<D extends object>(scope: CompanyScope, data: D): D & { companyId: bigint } {
  assertCompanyScope(scope);
  return { ...data, companyId: scope.companyId };
}
