import type {
  AdminTermsList,
  CurrentTerms,
  PublishTermsRequest,
  TermsAcceptanceList,
  TermsVersion,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import type { TermsRepository, TermsVersionRecord } from '../repositories/terms.repository';
import type { ChangeLogService } from './change-log.service';

export const termsMessages = {
  outdated: 'Hay una versión más nueva. Aceptá la vigente.',
} as const;

const toDto = ({ id, type, version, url, publishedAt }: TermsVersionRecord): TermsVersion => ({
  id: id.toString(),
  type,
  version,
  url,
  publishedAt: publishedAt.toISOString(),
});

/**
 * TermsService (doc 8, módulos 3 y 19): las versiones de términos, privacidad y consentimiento (P-19) y
 * quién aceptó cada una (F-02, RN-72). Cada versión es un link al texto. Todos aceptan los términos y la
 * privacidad; el consentimiento, solo la familia. Hasta que se publica la primera, no se pide nada (D-55).
 */
export interface TermsService {
  /** Las vigentes y, con sesión, si las tiene que aceptar y si ya las aceptó (A-15, F-02). */
  current(userId: bigint | null): Promise<CurrentTerms>;
  /** Acepta una versión vigente; repetirlo no cambia nada (F-02, RN-72). */
  accept(userId: bigint, id: bigint): Promise<CurrentTerms>;
  list(): Promise<AdminTermsList>;
  /** Publica una versión nueva: desde ahora se pide aceptarla (P-19). */
  publish(userId: bigint, input: PublishTermsRequest): Promise<TermsVersion>;
  acceptances(id: bigint): Promise<TermsAcceptanceList>;
}

export function createTermsService(deps: {
  terms: TermsRepository;
  changeLog: ChangeLogService;
  clock: Clock;
}): TermsService {
  const { terms, changeLog, clock } = deps;

  async function current(userId: bigint | null): Promise<CurrentTerms> {
    const versions = await terms.current();
    if (userId === null) {
      return { data: versions.map((one) => ({ ...toDto(one), required: one.type !== 'CONSENT', accepted: null })) };
    }
    const accepted = new Set(
      await terms.acceptedBy(
        userId,
        versions.map((one) => one.id),
      ),
    );
    const family = await terms.isFamily(userId);
    return {
      data: versions.map((one) => ({
        ...toDto(one),
        required: one.type !== 'CONSENT' || family,
        accepted: accepted.has(one.id),
      })),
    };
  }

  return {
    current,

    async accept(userId, id) {
      const version = await terms.findById(id);
      if (!version) throw notFound();
      const live = (await terms.current()).some((one) => one.id === id);
      if (!live) throw new AppError(409, 'TERMS_OUTDATED', termsMessages.outdated);
      await terms.accept(userId, id, clock());
      return current(userId);
    },

    async list() {
      return {
        data: (await terms.list()).map((one) => ({
          ...toDto(one),
          publishedBy: { ...one.publishedBy, id: one.publishedBy.id.toString() },
          acceptances: one.acceptances,
        })),
      };
    },

    async publish(userId, input) {
      const created = await terms.create({ ...input, publishedAt: clock(), publishedBy: userId });
      await changeLog.record({
        companyId: null,
        userId,
        entity: 'terms_version',
        entityId: created.id,
        action: 'CREATE',
        after: { type: created.type, version: created.version, url: created.url },
      });
      return toDto(created);
    },

    async acceptances(id) {
      if (!(await terms.findById(id))) throw notFound();
      return {
        data: (await terms.acceptances(id)).map(({ user, acceptedAt }) => ({
          user: { ...user, id: user.id.toString() },
          acceptedAt: acceptedAt.toISOString(),
        })),
      };
    },
  };
}
