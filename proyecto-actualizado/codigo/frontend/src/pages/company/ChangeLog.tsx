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
import { changedAt, changeTitle, fieldChanges, last30DaysFrom } from '../../lib/change-log';
import { fullName } from '../../lib/format';
import { useCompany } from '../../session/session';

/** Los últimos 30 días, todo, o las fechas que elija la persona (boceto emp-registro-cambios). */
type Period = 'last30' | 'all' | 'other';

/** Las bajas y los cambios de la empresa: quién, cuándo y cómo estaba antes y después (E-09). */
export function ChangeLog() {
  const { t } = useTranslation();
  const { id: companyId, timeZone } = useCompany();
  // El pasajero llega desde su ficha (/change-log?passengerId=…).
  const [params, setParams] = useSearchParams();
  const passengerId = params.get('passengerId') ?? undefined;
  const [period, setPeriod] = useState<Period>('last30');
  const [chosen, setChosen] = useState({ from: '', to: '' });
  const from = period === 'last30' ? last30DaysFrom(timeZone) : period === 'other' ? chosen.from : '';
  const to = period === 'other' ? chosen.to : '';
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
  // Qué decir si no hay nada: para qué sirve la pantalla y cómo seguir (UX-16).
  const allDates = from === '' && to === '';
  const [emptyTitle, emptyHelp] =
    allDates && passengerId === undefined
      ? ['changeLog.emptyTitle', 'changeLog.empty']
      : allDates
        ? ['changeLog.emptyPassenger', 'changeLog.emptyPassengerHelp']
        : period === 'last30' && passengerId === undefined
          ? ['changeLog.emptyLast30', 'changeLog.emptyLast30Help']
          : ['changeLog.emptyFiltered', 'changeLog.emptyFilteredHelp'];
  const changePeriod = (next: Period) => {
    // Las otras fechas arrancan en las que se estaban viendo.
    if (next === 'other' && period !== 'other') setChosen({ from, to });
    setPeriod(next);
    setPage(1);
  };
  const changeDate = (day: 'from' | 'to') => (event: { target: { value: string } }) => {
    setChosen({ ...chosen, [day]: event.target.value });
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
        <div className="day-picker" role="group" aria-label={t('changeLog.dates')}>
          {(['last30', 'all', 'other'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={`btn btn-sm ${period === option ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={period === option}
              onClick={() => changePeriod(option)}
            >
              {t(`changeLog.period.${option}`)}
            </button>
          ))}
        </div>
        {period === 'other' && (
          <div className="form-row">
            <TextField
              label={t('changeLog.from')}
              type="date"
              value={from}
              onChange={changeDate('from')}
              error={errors.from}
            />
            <TextField label={t('changeLog.to')} type="date" value={to} onChange={changeDate('to')} error={errors.to} />
          </div>
        )}
      </div>
      {filters.success && (
        <DataTable<ChangeLogEntry>
          label={t('changeLog.title')}
          query={entries}
          page={page}
          onPage={setPage}
          empty={
            <EmptyState icon={<FiClock />} title={t(emptyTitle)}>
              <p>{t(emptyHelp)}</p>
            </EmptyState>
          }
          columns={[
            { title: t('changeLog.change'), cell: (entry) => <Change entry={entry} timeZone={timeZone} /> },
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
            { title: t('changeLog.when'), cell: (entry) => changedAt(entry.createdAt, timeZone) },
          ]}
        />
      )}
    </>
  );
}

/** El título del cambio, de quién es (el pasajero, la familia o el miembro del equipo) y, debajo, cada campo con su valor anterior y el nuevo. */
function Change({ entry, timeZone }: { entry: ChangeLogEntry; timeZone: string }) {
  const changes = fieldChanges(entry, timeZone);
  const whose = entry.passengerName ?? entry.familyName ?? entry.memberName;
  return (
    <div className="change">
      <strong>{changeTitle(entry)}</strong>
      {whose && ` · ${whose}`}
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
