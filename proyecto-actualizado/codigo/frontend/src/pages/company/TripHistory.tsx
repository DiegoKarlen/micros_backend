import { exportTripsQuerySchema, type TripStatus } from '@micros/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiClock, FiDownload } from 'react-icons/fi';
import { toast } from 'react-toastify';
import { companyApi } from '../../api/company';
import { destinationsApi } from '../../api/destinations';
import { routesApi } from '../../api/routes';
import { tripsApi } from '../../api/trips';
import { EmptyState, LoadError, Loading } from '../../components/Feedback';
import { TextField } from '../../components/Field';
import { DataTable } from '../../components/List';
import { fullName } from '../../lib/format';
import { saveFile } from '../../lib/save-file';
import { daysBefore, exportName, todayIn, tripDay, tripPassengers, tripTimes } from '../../lib/trips';
import { messageOf } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/** El historial de viajes de la empresa, con filtros y Excel (H-07). */
export function TripHistory() {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  // Qué día es hoy y las horas salen de la zona de la empresa (RNF-19).
  const company = useQuery({ queryKey: [companyId, 'company'], queryFn: companyApi.get });
  if (company.isSuccess) return <History companyId={companyId} timeZone={company.data.timeZone} />;
  return (
    <>
      <header className="page-header">
        <h1>{t('trips.title')}</h1>
      </header>
      {company.isError ? <LoadError error={company.error} onRetry={() => void company.refetch()} /> : <Loading />}
    </>
  );
}

const PERIODS = ['last7', 'all', 'other'] as const;
type Period = (typeof PERIODS)[number];

function History({ companyId, timeZone }: { companyId: string; timeZone: string }) {
  const { t } = useTranslation();
  const today = todayIn(timeZone);
  const [period, setPeriod] = useState<Period>('last7');
  const [chosen, setChosen] = useState({ from: '', to: '' });
  const [routeId, setRouteId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const { from, to } = {
    // Siete días contando hoy.
    last7: { from: daysBefore(today, 6), to: today },
    all: { from: '', to: '' },
    other: chosen,
  }[period];
  const filters = {
    from: from || undefined,
    to: to || undefined,
    routeId: routeId || undefined,
    destinationId: destinationId || undefined,
  };
  // Los mismos filtros que revisa la API: si no sirven, se dice en el campo y no se pide nada.
  const checked = exportTripsQuerySchema.safeParse(filters);
  const errors = Object.fromEntries((checked.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]));
  const trips = useQuery({
    queryKey: [companyId, 'trips', 'list', filters, page],
    queryFn: () => tripsApi.list({ ...filters, page }),
    enabled: checked.success,
    placeholderData: keepPreviousData,
  });
  const routes = useQuery({
    queryKey: [companyId, 'routes', 'options'],
    queryFn: () => routesApi.list({ pageSize: 100 }),
  });
  const destinations = useQuery({ queryKey: [companyId, 'destinations', 'all'], queryFn: destinationsApi.all });
  /** Todo filtro nuevo vuelve a la primera página. */
  const change = (apply: () => void) => {
    apply();
    setPage(1);
  };
  const changePeriod = (next: Period) => {
    // Las otras fechas arrancan en las que se estaban viendo.
    if (next === 'other' && period !== 'other') setChosen({ from, to });
    setPeriod(next);
  };
  const exportAll = async () => {
    setExporting(true);
    try {
      saveFile(await tripsApi.export(filters), exportName(filters, today));
    } catch (failure) {
      toast.error(messageOf(failure));
    }
    setExporting(false);
  };
  const byPlace = routeId !== '' || destinationId !== '';
  // Qué decir si no hay nada: para qué sirve la pantalla y cómo seguir (UX-16).
  const [emptyTitle, emptyHelp] =
    period === 'other' || byPlace
      ? ['trips.emptyFiltered', 'trips.emptyFilteredHelp']
      : period === 'last7'
        ? ['trips.emptyLast7', 'trips.emptyLast7Help']
        : ['trips.emptyTitle', 'trips.empty'];

  return (
    <>
      <header className="page-header">
        <h1>{t('trips.title')}</h1>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={exporting || !checked.success || !trips.data?.total}
          onClick={() => void exportAll()}
        >
          <FiDownload aria-hidden />
          {t(exporting ? 'trips.exporting' : 'trips.export')}
        </button>
      </header>
      <div className="list-toolbar">
        <div className="filters filters-wrap" role="group" aria-label={t('trips.dates')}>
          {PERIODS.map((option) => (
            <button
              key={option}
              type="button"
              className={`btn btn-sm ${period === option ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={period === option}
              onClick={() => change(() => changePeriod(option))}
            >
              {t(`trips.period.${option}`)}
            </button>
          ))}
        </div>
        <select
          className="form-control toolbar-select"
          aria-label={t('trips.route')}
          value={routeId}
          onChange={(event) => change(() => setRouteId(event.target.value))}
        >
          <option value="">{t('trips.allRoutes')}</option>
          {/* Un borrador todavía no tuvo viajes. */}
          {routes.data?.data
            .filter(({ status }) => status !== 'DRAFT')
            .map(({ id, name, status }) => (
              <option key={id} value={id}>
                {status === 'INACTIVE' ? t('trips.inactive', { name }) : name}
              </option>
            ))}
        </select>
        <select
          className="form-control toolbar-select"
          aria-label={t('trips.destination')}
          value={destinationId}
          onChange={(event) => change(() => setDestinationId(event.target.value))}
        >
          <option value="">{t('trips.allDestinations')}</option>
          {destinations.data?.data.map(({ id, name, active }) => (
            <option key={id} value={id}>
              {active ? name : t('trips.inactive', { name })}
            </option>
          ))}
        </select>
      </div>
      {period === 'other' && (
        <div className="form-row trip-dates">
          <TextField
            label={t('trips.from')}
            type="date"
            value={from}
            onChange={(event) => change(() => setChosen({ ...chosen, from: event.target.value }))}
            error={errors.from}
          />
          <TextField
            label={t('trips.to')}
            type="date"
            value={to}
            onChange={(event) => change(() => setChosen({ ...chosen, to: event.target.value }))}
            error={errors.to}
          />
        </div>
      )}
      {checked.success && (
        <DataTable
          label={t('trips.title')}
          query={trips}
          page={page}
          onPage={setPage}
          empty={
            <EmptyState icon={<FiClock />} title={t(emptyTitle)}>
              <p>{t(emptyHelp)}</p>
            </EmptyState>
          }
          columns={[
            {
              title: t('trips.trip'),
              cell: ({ date, route, direction }) => (
                <span className="stop-text trip-name">
                  <strong>{`${tripDay(date, today)} · ${route.name}`}</strong>
                  <small>{t(`routes.direction.${direction}`)}</small>
                </span>
              ),
            },
            { title: t('trips.schedule'), cell: (trip) => tripTimes(trip, timeZone) },
            {
              title: t('trips.driverAndVehicle'),
              cell: ({ driver, vehicle }) => `${fullName(driver)} · ${vehicle.licensePlate}`,
            },
            {
              title: t('trips.boarded'),
              cell: (trip) => {
                const { boarded, others } = tripPassengers(trip);
                return (
                  <span className="stop-text">
                    {boarded}
                    {others && <small>{others}</small>}
                  </span>
                );
              },
            },
            { title: t('trips.statusTitle'), cell: ({ status }) => <StatusBadge status={status} /> },
          ]}
        />
      )}
      <p className="form-help">{t('trips.kept')}</p>
    </>
  );
}

const BADGES = {
  IN_PROGRESS: 'badge-primary',
  FINISHED: 'badge-success',
  CANCELED: 'badge-secondary',
  AUTO_CLOSED: 'badge-warning',
} as const;

/** Cómo terminó el viaje, con color y con texto. */
function StatusBadge({ status }: { status: TripStatus }) {
  const { t } = useTranslation();
  return <span className={`badge trip-status ${BADGES[status]}`}>{t(`trips.status.${status}`)}</span>;
}
