import type { TripStatus } from '@micros/shared';
import { useTranslation } from 'react-i18next';

const BADGES = {
  IN_PROGRESS: 'badge-primary',
  FINISHED: 'badge-success',
  CANCELED: 'badge-secondary',
  AUTO_CLOSED: 'badge-warning',
} as const;

/** Cómo terminó el viaje, con color y con texto. */
export function TripStatusBadge({ status }: { status: TripStatus }) {
  const { t } = useTranslation();
  return <span className={`badge trip-status ${BADGES[status]}`}>{t(`trips.status.${status}`)}</span>;
}
