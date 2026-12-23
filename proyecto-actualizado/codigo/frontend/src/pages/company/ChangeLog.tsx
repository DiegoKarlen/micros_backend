import { listChangeLogQuerySchema, type ChangeLogEntry } from '@micros/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiClock, FiX } from 'react-icons/fi';
import { useSearchParams } from 'react-router';
import { changeLogApi } from '../../api/change-log';
import { passengersApi } from '../../api/passengers';
import { EmptyState, ErrorAlert } from '../../components/Feedback';
import { TextField } from '../../components/Field';
import { DataTable } from '../../components/List';
import { changedAt, changeTitle, fieldChanges } from '../../lib/change-log';
import { fullName } from '../../lib/format';
import { useCompany } from '../../session/session';

/** Las bajas y los cambios de la empresa: quién, cuándo y cómo estaba antes y después (E-09). */
export function ChangeLog() {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  // El pasajero llega desde su ficha (/change-log?passengerId=…).
  const [params, setParams] = useSearchParams();
  const passengerId = params.get('passengerId') ?? undefined;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  // Los mismos filtros que revisa la API: si no sirven, se dice en el campo y no se pide nada.
  const filters = listChangeLogQuerySchema.safeParse({ passengerId, from: from || undefined, to: to || undefined });
  const errors = Object.fromEntries((filters.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]));
  const entries = useQuery({
    queryKey: [companyId, 'change-log', passengerId, from, to, page],
    queryFn: () => changeLogApi.list({ passengerId, from: from || undefined, to: to || undefined, page }),
    enabled: filters.success,
    placeholderData: keepPreviousData,
  });
  const passenger = useQuery({
    queryKey: [companyId, 'passengers', passengerId],
    queryFn: () => passengersApi.get(passengerId!),
    enabled: passengerId !== undefined && filters.success,
  });
  const filtered = passengerId !== undefined || from !== '' || to !== '';
  const changeDate = (set: (value: string) => void) => (event: { target: { value: string } }) => {
    set(event.target.value);
    setPage(1);
  };

  return (
    <>
      <header className="page-header">
        <h1>{t('changeLog.title')}</h1>
      </header>
      <ErrorAlert>{errors.passengerId}</ErrorAlert>
      <div className="list-toolbar change-log-filters">
        {passengerId === undefined ? (
          <p className="form-help">{t('changeLog.passengerHelp')}</p>
        ) : (
          <div className="filters filters-wrap">
            <span className="badge badge-primary">
              {passenger.data
                ? t('changeLog.passenger', { name: fullName(passenger.data) })
                : t('changeLog.onePassenger')}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setParams({});
                setPage(1);
              }}
            >
              <FiX aria-hidden />
              {t('changeLog.allPassengers')}
            </button>
          </div>
        )}
        <div className="form-row">
          <TextField
            label={t('changeLog.from')}
            type="date"
            value={from}
            onChange={changeDate(setFrom)}
            error={errors.from}
          />
          <TextField label={t('changeLog.to')} type="date" value={to} onChange={changeDate(setTo)} error={errors.to} />
        </div>
      </div>
      {filters.success && (
        <DataTable<ChangeLogEntry>
          label={t('changeLog.title')}
          query={entries}
          page={page}
          onPage={setPage}
          empty={
            <EmptyState icon={<FiClock />} title={t(filtered ? 'changeLog.emptyFiltered' : 'changeLog.emptyTitle')}>
              {!filtered && <p>{t('changeLog.empty')}</p>}
            </EmptyState>
          }
          columns={[
            { title: t('changeLog.change'), cell: (entry) => <Change entry={entry} /> },
            {
              title: t('changeLog.author'),
              cell: ({ author, user }) => (
                <>
                  {author}
                  {user?.isSystemAdmin && (
                    <>
                      {' '}
                      <span className="badge badge-secondary">{t('changeLog.systemAdmin')}</span>
                    </>
                  )}
                </>
              ),
            },
            { title: t('changeLog.when'), cell: (entry) => changedAt(entry.createdAt) },
          ]}
        />
      )}
    </>
  );
}

/** El título del cambio y, debajo, cada campo con su valor anterior y el nuevo. */
function Change({ entry }: { entry: ChangeLogEntry }) {
  const changes = fieldChanges(entry);
  return (
    <div className="change">
      <strong>{changeTitle(entry)}</strong>
      {changes.length > 0 && (
        <ul className="change-fields">
          {changes.map(({ field, label, before, after }) => (
            <li key={field}>
              {label}: {before === undefined ? after : `${before} → ${after}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
