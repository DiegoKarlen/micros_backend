import type { Passenger, PassengerStatus } from '@micros/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiPlus, FiSend, FiUsers } from 'react-icons/fi';
import { Link } from 'react-router';
import { destinationsApi } from '../../api/destinations';
import { addressesApi } from '../../api/families';
import { passengersApi } from '../../api/passengers';
import { EmptyState } from '../../components/Feedback';
import { ResendDialog } from '../../components/Invitation';
import { DataTable } from '../../components/List';
import { PassengerStatusBadge, Rides } from '../../components/Passenger';
import { fullName } from '../../lib/format';
import { useCompany } from '../../session/session';
import { NewPassenger } from './PassengerForm';

const STATUSES = ['WAITING_FOR_FAMILY', 'READY', 'INACTIVE'] as const;

/** Los pasajeros de la empresa, por estado y destino (E-12). */
export function Passengers() {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const queryKey = [companyId, 'passengers'];
  const [status, setStatus] = useState<PassengerStatus>();
  const [destinationId, setDestinationId] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [resending, setResending] = useState<Passenger>();

  const passengers = useQuery({
    queryKey: [...queryKey, 'list', status, destinationId, page],
    queryFn: () => passengersApi.list({ status, destinationId, page }),
  });
  const counts = useQuery({
    queryKey: [...queryKey, 'counts', destinationId],
    queryFn: () => passengersApi.counts(destinationId),
  }).data;
  const waitingChanges =
    useQuery({ queryKey: [...queryKey, 'address-changes'], queryFn: addressesApi.changes }).data?.total ?? 0;
  const destinations = useQuery({
    queryKey: [companyId, 'destinations', 'options'],
    queryFn: destinationsApi.options,
  });

  const add = (
    <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
      <FiPlus aria-hidden />
      {t('passengers.add')}
    </button>
  );
  // Igual que en las otras listas: sin ninguno, el botón va en el medio con la explicación (UX-01).
  const none = !status && !destinationId && (passengers.isPending || passengers.data?.total === 0);
  const filter = (value: PassengerStatus | undefined, label: string, count: number | undefined) => (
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
      {count === undefined ? label : `${label} · ${count}`}
    </button>
  );

  return (
    <>
      <header className="page-header">
        <h1>{t('passengers.title')}</h1>
        {!none && add}
      </header>
      {waitingChanges > 0 && (
        <div className="alert alert-warning notice">
          <p>{t('changes.waiting', { count: waitingChanges })}</p>
          <Link className="btn btn-secondary" to="/passengers/address-changes">
            {t('changes.review')}
          </Link>
        </div>
      )}
      <div className="list-toolbar">
        <div className="filters filters-wrap" role="group" aria-label={t('common.show')}>
          {filter(undefined, t('passengers.all'), counts && counts.WAITING_FOR_FAMILY + counts.READY + counts.INACTIVE)}
          {STATUSES.map((value) => filter(value, t(`passengers.filter.${value}`), counts?.[value]))}
        </div>
        <select
          className="form-control toolbar-select"
          aria-label={t('passengers.destination')}
          value={destinationId}
          onChange={(event) => {
            setDestinationId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('passengers.allDestinations')}</option>
          {destinations.data?.data.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <DataTable
        label={t('passengers.title')}
        query={passengers}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState icon={<FiUsers />} title={none ? t('passengers.emptyTitle') : t('passengers.noResults')}>
            {none && (
              <>
                <p>{t('passengers.empty')}</p>
                {add}
              </>
            )}
          </EmptyState>
        }
        columns={[
          { title: t('passengers.passenger'), cell: (passenger) => <strong>{fullName(passenger)}</strong> },
          { title: t('passengers.destination'), cell: (passenger) => passenger.destination.name },
          { title: t('passengers.statusTitle'), cell: ({ status: value }) => <PassengerStatusBadge status={value} /> },
          { title: t('passengers.rides'), cell: (passenger) => <Rides passenger={passenger} /> },
          {
            title: t('common.actions'),
            actions: true,
            cell: (passenger) => (
              <div className="row-actions">
                <Link
                  className="btn btn-secondary btn-sm"
                  to={`/passengers/${passenger.id}`}
                  aria-label={t('passengers.openOf', { name: fullName(passenger) })}
                >
                  {t('passengers.open')}
                </Link>
                {passenger.status === 'WAITING_FOR_FAMILY' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('passengers.resendOf', { name: fullName(passenger) })}
                    onClick={() => setResending(passenger)}
                  >
                    <FiSend aria-hidden />
                    {t('invitations.resend')}
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />
      {adding && <NewPassenger onClose={() => setAdding(false)} />}
      {resending && <ResendDialog passenger={resending} onClose={() => setResending(undefined)} />}
    </>
  );
}
