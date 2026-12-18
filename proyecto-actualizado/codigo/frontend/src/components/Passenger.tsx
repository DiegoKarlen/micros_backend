import type { Passenger, PassengerStatus } from '@micros/shared';
import { useTranslation } from 'react-i18next';

const BADGES = { WAITING_FOR_FAMILY: 'badge-warning', READY: 'badge-primary', INACTIVE: 'badge-secondary' } as const;

/** El estado, con color y con texto (E-12). */
export function PassengerStatusBadge({ status }: { status: PassengerStatus }) {
  const { t } = useTranslation();
  return <span className={`badge ${BADGES[status]}`}>{t(`passengers.status.${status}`)}</span>;
}

/** Qué sentidos viaja. Siempre hay al menos uno. */
export function Rides({ passenger }: { passenger: Passenger }) {
  const { t } = useTranslation();
  if (passenger.ridesOutbound && passenger.ridesReturn) return t('passengers.both');
  return passenger.ridesOutbound ? t('passengers.onlyOutbound') : t('passengers.onlyReturn');
}
