import type { RouteStatus } from '@micros/shared';
import { useTranslation } from 'react-i18next';

const BADGES = { DRAFT: 'badge-warning', ACTIVE: 'badge-success', INACTIVE: 'badge-secondary' } as const;

/** El estado de un recorrido, con color y con texto. */
export function RouteStatusBadge({ status }: { status: RouteStatus }) {
  const { t } = useTranslation();
  return <span className={`badge ${BADGES[status]}`}>{t(`routes.status.${status}`)}</span>;
}
