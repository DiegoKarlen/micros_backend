import type { Passenger } from '@micros/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { passengersApi } from '../api/passengers';
import { describePlan } from '../lib/weekly-plan';
import { useCompany } from '../session/session';
import { Loading, LoadError } from './Feedback';

/** Qué domicilio usa cada día y sentido, en palabras (R-09). */
export function WeeklyPlan({ passenger }: { passenger: Passenger }) {
  const { t } = useTranslation();
  const plan = useQuery({
    queryKey: [useCompany().id, 'passengers', 'plan', passenger.id],
    queryFn: () => passengersApi.weeklyPlan(passenger.id),
  });
  if (plan.isPending) return <Loading />;
  if (plan.isError) return <LoadError error={plan.error} onRetry={() => void plan.refetch()} />;
  if (plan.data.entries.length === 0) return <p>{t('plan.empty')}</p>;
  return (
    <dl className="plan">
      {(['OUTBOUND', 'RETURN'] as const).map((direction) => {
        const lines = describePlan(plan.data.entries, direction, passenger.destination.id);
        return (
          <div key={direction}>
            <dt>{t(`plan.${direction}`)}</dt>
            {lines.length === 0 ? <dd>{t('plan.none')}</dd> : lines.map((line) => <dd key={line}>{line}</dd>)}
          </div>
        );
      })}
    </dl>
  );
}
