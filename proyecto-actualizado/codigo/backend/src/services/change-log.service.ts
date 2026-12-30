import type { ChangeLogList, ListChangeLogQuery } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays, zonedDateTime } from '../lib/dates';
import type { ChangeLogEntry, ChangeLogRecord, ChangeLogRepository } from '../repositories/change-log.repository';
import type { CompanyRepository } from '../repositories/company.repository';
import type { Tx } from '../repositories/transaction';
import { companyScopeOf, type Access } from './permission.service';

/** Cómo se muestra el autor de un cambio que no hizo una persona (17/12). */
export const SYSTEM_AUTHOR = 'Sistema';

type Row = Pick<ChangeLogRecord, 'entity' | 'entityId' | 'before' | 'after'>;

/**
 * La familia de la fila: la del vencimiento de su cuota (`family`) o la de un pago (`fee_payment`,
 * que la guarda en su `after` al registrarlo y en su `before` al deshacerlo).
 */
export function familyIdOf({ entity, entityId, before, after }: Row): bigint | null {
  if (entity === 'family') return entityId;
  if (entity !== 'fee_payment') return null;
  const familyId = (after ?? before)?.familyId;
  return typeof familyId === 'string' ? BigInt(familyId) : null;
}

/** El miembro del equipo de la fila (`company_member`). */
export function memberIdOf({ entity, entityId }: Row): bigint | null {
  return entity === 'company_member' ? entityId : null;
}

const unique = (ids: (bigint | null)[]) => [...new Set(ids.filter((id) => id !== null))];
const nameIn = (names: Map<bigint, string>, id: bigint | null) => (id === null ? null : (names.get(id) ?? null));

/** ChangeLogService (doc 8, transversal): guarda cada alta, baja y cambio importante (E-09, RN-71). */
export interface ChangeLogService {
  /** Con `tx`, dentro de la misma transacción que el cambio: o quedan los dos o ninguno. */
  record(entry: ChangeLogEntry, tx?: Tx): Promise<void>;
  /**
   * El registro de la empresa activa, del más nuevo al más viejo (E-09). Las fechas `from` y `to`
   * son días de la empresa, en su zona horaria (RNF-19), y los dos entran.
   */
  list(access: Access, query: ListChangeLogQuery): Promise<ChangeLogList>;
}

export function createChangeLogService(deps: {
  changeLog: ChangeLogRepository;
  companies: CompanyRepository;
  clock: Clock;
}): ChangeLogService {
  const { changeLog, companies, clock } = deps;

  return {
    record: (entry, tx) => changeLog.record(entry, clock(), tx),

    async list(access, { entity, entityId, passengerId, from, to, page, pageSize }) {
      const scope = companyScopeOf(access);
      // authorize ya comprobó que la empresa activa existe.
      const { timeZone } = (await companies.findCurrent(scope))!;
      const { data, total } = await changeLog.list(scope, {
        entity,
        entityId: entityId === undefined ? undefined : BigInt(entityId),
        passengerId: passengerId === undefined ? undefined : BigInt(passengerId),
        from: from === undefined ? undefined : zonedDateTime(from, '00:00', timeZone),
        // Hasta el final de ese día: el comienzo del siguiente, sin incluirlo.
        to: to === undefined ? undefined : zonedDateTime(addDays(to, 1), '00:00', timeZone),
        page,
        pageSize,
      });
      // El nombre de la familia y del miembro, en una consulta para toda la página (sin N+1).
      const names = await changeLog.namesOf(scope, {
        familyIds: unique(data.map(familyIdOf)),
        memberIds: unique(data.map(memberIdOf)),
      });
      return {
        data: data.map((row) => ({
          id: row.id.toString(),
          createdAt: row.createdAt.toISOString(),
          // Sin usuario lo hizo el sistema solo, en una tarea programada (17/12).
          author: row.user ? `${row.user.firstName} ${row.user.lastName}` : SYSTEM_AUTHOR,
          user: row.user && { ...row.user, id: row.user.id.toString() },
          entity: row.entity,
          entityId: row.entityId.toString(),
          passengerId: row.passengerId?.toString() ?? null,
          passengerName: row.passenger && `${row.passenger.firstName} ${row.passenger.lastName}`,
          familyName: nameIn(names.families, familyIdOf(row)),
          memberName: nameIn(names.members, memberIdOf(row)),
          action: row.action as ChangeLogList['data'][number]['action'],
          before: row.before,
          after: row.after,
        })),
        total,
      };
    },
  };
}
