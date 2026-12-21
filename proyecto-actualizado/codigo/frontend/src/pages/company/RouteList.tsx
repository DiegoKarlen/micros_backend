import type { Route, RouteStatus } from '@micros/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiMap, FiPlus } from 'react-icons/fi';
import { Link } from 'react-router';
import { routesApi } from '../../api/routes';
import { EmptyState } from '../../components/Feedback';
import { DataTable } from '../../components/List';
import { RouteStatusBadge } from '../../components/Route';
import { enumerate } from '../../lib/format';
import { describeDays } from '../../lib/routes';
import { useCompany } from '../../session/session';

const STATUSES = ['ACTIVE', 'DRAFT', 'INACTIVE'] as const;

/** Los recorridos de la empresa, por hora de salida (R-17). */
export function RouteList() {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const [status, setStatus] = useState<RouteStatus>();
  const [page, setPage] = useState(1);
  const routes = useQuery({
    queryKey: [companyId, 'routes', 'list', status, page],
    queryFn: () => routesApi.list({ status, page }),
  });

  const filter = (value: RouteStatus | undefined, label: string) => (
    <button
      key={label}
      type="button"
      className={`btn btn-sm ${status === value ? 'btn-primary' : 'btn-secondary'}`}
      aria-pressed={status === value}
      onClick={() => {
        setStatus(value);
        setPage(1);
      }}
    >
      {label}
    </button>
  );

  const create = (
    <Link className="btn btn-primary" to="/routes/new">
      <FiPlus aria-hidden />
      {t('routes.create')}
    </Link>
  );
  // Sin ninguno, el botón va en el medio, con la explicación: una sola acción principal (UX-01).
  const none = !status && (routes.isPending || routes.data?.total === 0);

  return (
    <>
      <header className="page-header">
        <h1>{t('routes.title')}</h1>
        {!none && create}
      </header>
      <div className="list-toolbar">
        <div className="filters filters-wrap" role="group" aria-label={t('common.show')}>
          {filter(undefined, t('routes.all'))}
          {STATUSES.map((value) => filter(value, t(`routes.filter.${value}`)))}
        </div>
      </div>
      <DataTable
        label={t('routes.title')}
        query={routes}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState icon={<FiMap />} title={status ? t('routes.noResults') : t('routes.emptyTitle')}>
            {!status && <p>{t('routes.empty')}</p>}
            {!status && create}
          </EmptyState>
        }
        columns={[
          {
            title: t('routes.route'),
            cell: (route) => (
              <span className="stop-text">
                <strong>{route.name}</strong>
                <small>{t(`routes.direction.${route.direction}`)}</small>
              </span>
            ),
          },
          {
            title: t('routes.destinations'),
            cell: ({ destinations }) => enumerate(destinations.map(({ name }) => name)) || '—',
          },
          {
            title: t('routes.schedule'),
            cell: (route) => t('routes.daysAndTime', { days: describeDays(route.weekdays), time: route.departureTime }),
          },
          { title: t('routes.vehicleAndDriver'), cell: (route) => <VehicleAndDriver route={route} /> },
          {
            title: t('routes.passengers'),
            cell: ({ passengerCount, vehicle }) =>
              vehicle ? t('routes.seatsOf', { count: passengerCount, seats: vehicle.seats }) : passengerCount,
          },
          { title: t('routes.statusTitle'), cell: ({ status: value }) => <RouteStatusBadge status={value} /> },
          {
            title: t('common.actions'),
            actions: true,
            cell: (route) => (
              <Link
                className="btn btn-secondary btn-sm"
                to={`/routes/${route.id}`}
                aria-label={t('routes.openOf', { name: route.name })}
              >
                {t('routes.open')}
              </Link>
            ),
          },
        ]}
      />
    </>
  );
}

function VehicleAndDriver({ route: { vehicle, driver } }: { route: Route }) {
  const { t } = useTranslation();
  return `${vehicle?.licensePlate ?? t('routes.noVehicle')} · ${driver?.firstName ?? t('routes.noDriver')}`;
}
