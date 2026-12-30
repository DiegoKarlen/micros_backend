import type { Trip } from '@micros/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FiArrowLeft } from 'react-icons/fi';
import { Link, useParams } from 'react-router';
import { tripsApi } from '../../api/trips';
import { LoadError, Loading } from '../../components/Feedback';
import { Map } from '../../components/map/Map';
import { RoutePoint } from '../../components/RouteStops';
import { Section } from '../../components/Section';
import { TripStatusBadge } from '../../components/Trip';
import { fullName } from '../../lib/format';
import { distance, duration, todayIn, tripAttendance, tripDay, tripStops, tripTimes } from '../../lib/trips';
import { useCompany } from '../../session/session';

/** Un viaje en el mapa: por dónde pasó, sus paradas y lo que se marcó (H-01). */
export function TripDetail() {
  const { t } = useTranslation();
  const { id } = useParams() as { id: string };
  const { id: companyId, timeZone } = useCompany();
  const trip = useQuery({ queryKey: [companyId, 'trips', 'detail', id], queryFn: () => tripsApi.get(id) });
  const content = () => {
    if (trip.isError) return <LoadError error={trip.error} onRetry={() => void trip.refetch()} />;
    if (trip.isPending) return <Loading />;
    return <Record trip={trip.data} timeZone={timeZone} />;
  };
  return (
    <>
      <Link className="btn btn-ghost btn-sm back-link" to="/trips">
        <FiArrowLeft aria-hidden />
        {t('trips.title')}
      </Link>
      {content()}
    </>
  );
}

function Record({ trip, timeZone }: { trip: Trip; timeZone: string }) {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  // El camino llega aparte: si falla, el resto del viaje se ve igual.
  const path = useQuery({ queryKey: [companyId, 'trips', 'path', trip.id], queryFn: () => tripsApi.path(trip.id) });
  const stops = tripStops(trip, timeZone);
  const { boarded, total, others } = tripAttendance(trip);
  const hasPath = path.isSuccess && path.data.points.length > 1;
  // Si se cerró solo, la hora de cierre no es la del viaje (RN-45): no se sabe cuánto duró.
  const ended = trip.finishedAt !== null && trip.status !== 'AUTO_CLOSED';

  return (
    <>
      <header className="page-header">
        <div>
          <h1>{trip.route.name}</h1>
          <div className="page-subtitle">
            <TripStatusBadge status={trip.status} />
            <span>{t(`routes.direction.${trip.direction}`)}</span>
            <span>{tripDay(trip.date, todayIn(timeZone))}</span>
            <span>{tripTimes(trip, timeZone)}</span>
            {ended && path.isSuccess && <span>{duration(path.data.durationMinutes)}</span>}
            {hasPath && <span>{distance(path.data.distanceKm)}</span>}
            <span>{fullName(trip.driver)}</span>
            <span>{trip.vehicle.licensePlate}</span>
          </div>
        </div>
      </header>
      {trip.cancellationReason && (
        <div className="alert alert-warning notice">
          <p>{t('trips.canceledBecause', { reason: trip.cancellationReason })}</p>
        </div>
      )}
      <div className="detail-grid">
        <div className="card detail-section route-map">
          <Map label={t('routes.mapOf', { name: trip.route.name })} pins={stops} path={path.data?.points} />
          {path.isError && <LoadError error={path.error} onRetry={() => void path.refetch()} />}
          {path.isSuccess && !hasPath && <p className="form-help">{t('trips.noPath')}</p>}
        </div>
        <div className="trip-sections">
          <Section title={t('trips.boardedTitle', { boarded, total })}>
            {others.length > 0 ? (
              <ul className="detail-list">
                {others.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : (
              <p className="form-help">{t('trips.everyone')}</p>
            )}
          </Section>
          <Section title={t('trips.stops')}>
            <ol className="stop-list">
              {stops.map(({ id, badge, kind, label, detail }) => (
                <RoutePoint key={id} badge={badge!} destination={kind === 'destination'} name={label} detail={detail} />
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </>
  );
}
