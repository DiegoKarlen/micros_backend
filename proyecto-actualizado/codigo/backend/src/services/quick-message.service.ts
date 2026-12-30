import type {
  CreateQuickMessageRequest,
  QuickMessage,
  QuickMessageList,
  UpdateQuickMessageRequest,
} from '@micros/shared';
import { notFound } from '../lib/errors';
import type { QuickMessageRecord, QuickMessageRepository } from '../repositories/quick-message.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

/**
 * QuickMessageService (doc 8, módulo 15): las frases del viaje (N-12, V-19). Las generales vienen con
 * el sistema; la empresa agrega, cambia, ordena y desactiva las suyas (nunca se borran, RN-71).
 */
export interface QuickMessageService {
  list(access: Access): Promise<QuickMessageList>;
  create(access: Access, input: CreateQuickMessageRequest): Promise<QuickMessage>;
  update(access: Access, id: bigint, input: UpdateQuickMessageRequest): Promise<QuickMessage>;
  deactivate(access: Access, id: bigint): Promise<void>;
}

const toDto = ({ id, text, companyId, sortOrder }: QuickMessageRecord): QuickMessage => ({
  id: id.toString(),
  text,
  general: companyId === null,
  sortOrder,
});

const logged = ({ text, sortOrder }: QuickMessageRecord) => ({ text, sortOrder });

export function createQuickMessageService(deps: {
  quickMessages: QuickMessageRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
}): QuickMessageService {
  const { quickMessages, transactions, changeLog } = deps;

  /** Lo cambia con su fila en el registro de cambios (RN-71). */
  async function change(
    access: Access,
    id: bigint,
    apply: (before: QuickMessageRecord, tx: Tx) => Promise<QuickMessageRecord | null>,
  ) {
    const scope = companyScopeOf(access);
    return transactions.run(async (tx) => {
      // Una general o de otra empresa no existe para esta (RN-08).
      const before = await quickMessages.find(scope, id, tx);
      if (!before) throw notFound();
      const after = await apply(before, tx);
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: access.userId,
          entity: 'quick_message',
          entityId: id,
          action: after ? 'UPDATE' : 'DEACTIVATE',
          before: logged(before),
          after: after && logged(after),
        },
        tx,
      );
      return after ?? before;
    });
  }

  return {
    async list(access) {
      return { data: (await quickMessages.list(companyScopeOf(access))).map(toDto) };
    },

    async create(access, { text }) {
      const scope = companyScopeOf(access);
      const created = await transactions.run(async (tx) => {
        const row = await quickMessages.create(scope, text, tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'quick_message',
            entityId: row.id,
            action: 'CREATE',
            after: logged(row),
          },
          tx,
        );
        return row;
      });
      return toDto(created);
    },

    async update(access, id, input) {
      const scope = companyScopeOf(access);
      // Sin nada que cambiar, no deja fila en el registro de cambios.
      if (input.text === undefined && input.sortOrder === undefined) {
        const found = await quickMessages.find(scope, id);
        if (!found) throw notFound();
        return toDto(found);
      }
      return toDto(await change(access, id, (_before, tx) => quickMessages.update(scope, id, input, tx)));
    },

    async deactivate(access, id) {
      const scope = companyScopeOf(access);
      await change(access, id, async (_before, tx) => {
        await quickMessages.deactivate(scope, id, tx);
        return null;
      });
    },
  };
}
