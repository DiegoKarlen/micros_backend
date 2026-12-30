import type { TermsType } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';

export interface TermsVersionRecord {
  id: bigint;
  type: TermsType;
  version: string;
  url: string;
  publishedAt: Date;
}

export interface PublishedTermsRecord extends TermsVersionRecord {
  publishedBy: { id: bigint; firstName: string; lastName: string };
  acceptances: number;
}

export interface TermsAcceptanceRecord {
  user: { id: bigint; firstName: string; lastName: string; email: string | null };
  acceptedAt: Date;
}

/**
 * TermsRepository (doc 8, módulos 3 y 19): las versiones de términos, privacidad y consentimiento son de
 * la plataforma, sin empresa (P-19), y quién aceptó cada una (F-02, RN-72).
 */
export interface TermsRepository {
  /** La más nueva de cada tipo. */
  current(): Promise<TermsVersionRecord[]>;
  /** Todas, de la más nueva a la más vieja. */
  list(): Promise<PublishedTermsRecord[]>;
  /** El id de la versión vigente del consentimiento, o null si no hay ninguna. */
  currentConsent(): Promise<bigint | null>;
  findById(id: bigint): Promise<TermsVersionRecord | null>;
  create(version: Omit<TermsVersionRecord, 'id'> & { publishedBy: bigint }): Promise<TermsVersionRecord>;
  /** De esas versiones, las que aceptó la persona. */
  acceptedBy(userId: bigint, ids: bigint[]): Promise<bigint[]>;
  /** La deja aceptada; repetirlo no cambia la fecha. */
  accept(userId: bigint, id: bigint, now: Date): Promise<void>;
  acceptances(id: bigint): Promise<TermsAcceptanceRecord[]>;
  /** Si es responsable o autorizado activo de algún pasajero, en cualquier empresa (D-55). */
  isFamily(userId: bigint): Promise<boolean>;
}

const versionSelect = { id: true, type: true, version: true, url: true, publishedAt: true } as const;
const newestFirst = [{ publishedAt: 'desc' as const }, { id: 'desc' as const }];

export function createTermsRepository(prisma: PrismaClient): TermsRepository {
  return {
    async current() {
      const found = await Promise.all(
        (['TERMS', 'PRIVACY', 'CONSENT'] as const).map((type) =>
          prisma.termsVersion.findFirst({ where: { type }, select: versionSelect, orderBy: newestFirst }),
        ),
      );
      return found.filter((one) => one !== null);
    },

    async list() {
      const rows = await prisma.termsVersion.findMany({
        select: {
          ...versionSelect,
          publishedByUser: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { consents: true } },
        },
        orderBy: newestFirst,
      });
      return rows.map(({ publishedByUser, _count, ...row }) => ({
        ...row,
        publishedBy: publishedByUser,
        acceptances: _count.consents,
      }));
    },

    async currentConsent() {
      const found = await prisma.termsVersion.findFirst({
        where: { type: 'CONSENT' },
        select: { id: true },
        orderBy: newestFirst,
      });
      return found?.id ?? null;
    },

    findById: (id) => prisma.termsVersion.findUnique({ where: { id }, select: versionSelect }),

    create: ({ publishedBy, ...version }) =>
      prisma.termsVersion.create({ data: { ...version, publishedBy }, select: versionSelect }),

    async acceptedBy(userId, ids) {
      const rows = await prisma.consent.findMany({
        where: { userId, termsVersionId: { in: ids } },
        select: { termsVersionId: true },
      });
      return rows.map((row) => row.termsVersionId);
    },

    async accept(userId, termsVersionId, acceptedAt) {
      await prisma.consent.createMany({ data: [{ userId, termsVersionId, acceptedAt }], skipDuplicates: true });
    },

    async acceptances(termsVersionId) {
      const rows = await prisma.consent.findMany({
        where: { termsVersionId },
        select: { acceptedAt: true, user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
      });
      return rows;
    },

    async isFamily(userId) {
      const found = await prisma.familyMember.findFirst({
        where: { userId, deactivatedAt: null, passenger: { deactivatedAt: null } },
        select: { id: true },
      });
      return found !== null;
    },
  };
}
