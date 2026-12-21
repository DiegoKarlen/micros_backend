import type { RouteDay, RouteDetail as Detail } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiArrowLeft, FiCheckCircle, FiEdit2, FiSlash, FiTrash2 } from 'react-icons/fi';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'react-toastify';
import { routesApi } from '../../api/routes';
import { Loading, LoadError } from '../../components/Feedback';
import type { Pin } from '../../components/map/Map';
import { ConfirmDialog } from '../../components/Modal';
import { RouteStatusBadge } from '../../components/Route';
import { Occupancy, RouteMap, RoutePoint, RouteStops } from '../../components/RouteStops';
import { Section } from '../../components/Section';
import { enumerate, fullName } from '../../lib/format';
import { addDays, describeDays, destinationBadge, isoDate } from '../../lib/routes';
import { messageOf } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/** Un recorrido: sus paradas en orden, el mapa y cómo queda un día (R-01, R-03, R-10, R-15, R-17). */
export function RouteDetail() {
  const { t } = useTranslation();
  const { id } = useParams() as { id: string };
  const companyId = useCompany().id;
  const route = useQuery({ queryKey: [companyId, 'routes', 'detail', id], queryFn: () => routesApi.get(id) });
  const content = () => {
    if (route.isPending) return <Loading />;
    if (route.isError) return <LoadError error={route.error} onRetry={() => void route.refetch()} />;
    // La ida y la vuelta comparten la pantalla: al pasar de una a otra empieza de cero.
    return <Record key={id} route={route.data} />;
  };
  return (
    <>
      <Link className="btn btn-ghost btn-sm back-link" to="/routes">
        <FiArrowLeft aria-hidden />
        {t('routes.title')}
      </Link>
      {content()}
    </>
  );
}

/** «21/12/2026» */
const dayLabel = (iso: string) => iso.split('-').reverse().map(Number).join('/');

function Record({ route }: { route: Detail }) {
  const { t } = useTranslation();
  const [date, setDate] = useState<string>();
  const [other, setOther] = useState(false);
  const today = new Date();
  const choices = [
    { label: t('routes.always'), value: undefined },
    { label: t('routes.today'), value: isoDate(today) },
    { label: t('routes.tomorrow'), value: isoDate(addDays(today, 1)) },
  ];
  const choose = (value: string | undefined, picking = false) => {
    setDate(value);
    setOther(picking);
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1>{route.name}</h1>
          <div className="page-subtitle">
            <RouteStatusBadge status={route.status} />
            <span>{t(`routes.direction.${route.direction}`)}</span>
            <span>{t('routes.daysAndTime', { days: describeDays(route.weekdays), time: route.departureTime })}</span>
            <span>
              {route.vehicle
                ? t('routes.seats', { plate: route.vehicle.licensePlate, seats: route.vehicle.seats })
                : t('routes.noVehicle')}
            </span>
            <span>{route.driver ? fullName(route.driver) : t('routes.noDriver')}</span>
          </div>
        </div>
        {route.pairedRouteId && (
          <Link className="btn btn-secondary" to={`/routes/${route.pairedRouteId}`}>
            {t(`routes.paired${route.direction === 'OUTBOUND' ? 'RETURN' : 'OUTBOUND'}`)}
          </Link>
        )}
      </header>
      {route.status !== 'ACTIVE' && (
        <div className="alert alert-warning notice">
          <p>{t(route.status === 'DRAFT' ? 'routes.draftHelp' : 'routes.inactiveHelp')}</p>
          {route.status === 'DRAFT' && (
            <Link className="btn btn-primary btn-sm" to={`/routes/${route.id}/edit`}>
              <FiEdit2 aria-hidden />
              {t('routes.continueDraft')}
            </Link>
          )}
        </div>
      )}

      <div className="day-picker" role="group" aria-label={t('routes.seeDay')}>
        {choices.map(({ label, value }) => (
          <button
            key={label}
            type="button"
            className={`btn btn-sm ${!other && date === value ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={!other && date === value}
            onClick={() => choose(value)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className={`btn btn-sm ${other ? 'btn-primary' : 'btn-secondary'}`}
          aria-pressed={other}
          onClick={() => choose(date ?? isoDate(today), true)}
        >
          {t('routes.otherDay')}
        </button>
        {other && (
          <input
            type="date"
            className="form-control"
            aria-label={t('routes.date')}
            value={date ?? ''}
            onChange={(event) => event.target.value && setDate(event.target.value)}
          />
        )}
      </div>

      {date ? <Day route={route} date={date} /> : <RouteStops route={route} />}
      <More route={route} />
    </>
  );
}

/** Cómo queda un día puntual: solo lo que corresponde a ese día, con sus horas (R-15). */
function Day({ route, date }: { route: Detail; date: string }) {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const day = useQuery({
    queryKey: [companyId, 'routes', 'day', route.id, date],
    queryFn: () => routesApi.day(route.id, date),
  });
  if (day.isPending) return <Loading />;
  if (day.isError) return <LoadError error={day.error} onRetry={() => void day.refetch()} />;
  const { operates, points, occupancy } = day.data;
  const title = t('routes.dayTitle', { date: dayLabel(date) });
  if (!operates) {
    return (
      <Section title={title}>
        <p>{t('routes.notThatDay', { days: describeDays(route.weekdays) })}</p>
      </Section>
    );
  }
  const pins = dayPins(points);
  return (
    <div className="detail-grid">
      <Section title={title}>
        {!points.some(({ type }) => type === 'STOP') && <p>{t('routes.nobodyThatDay')}</p>}
        <ol className="stop-list">
          {points.map((point, index) => (
            <RoutePoint
              key={pins[index]!.id}
              badge={pins[index]!.badge!}
              destination={point.type === 'DESTINATION'}
              name={point.name}
              detail={[
                enumerate(
                  point.passengers.map((one) =>
                    one.absent ? t('routes.absent', { name: one.firstName }) : one.firstName,
                  ),
                ),
                t('routes.around', { time: point.estimatedTime }),
                // Del último punto no sale nadie.
                index < points.length - 1 ? t('routes.onBoard', { count: point.onBoard }) : '',
              ]}
            />
          ))}
        </ol>
        <Occupancy occupancy={occupancy} />
      </Section>
      <RouteMap name={route.name} pins={pins} />
    </div>
  );
}

function dayPins(points: RouteDay['points']): Pin[] {
  let stops = 0;
  let destinations = 0;
  return points.map(({ type, id, name, lat, lng }, index) => {
    const isStop = type === 'STOP';
    return {
      // Una parada solo por ese día no tiene id (RN-27).
      id: `${type}-${id ?? `day-${index}`}`,
      label: name,
      badge: isStop ? String(++stops) : destinationBadge(destinations++),
      kind: isStop ? 'stop' : 'destination',
      lat,
      lng,
    };
  });
}

/** Desactivar, activar y borrar (R-17, RN-32). */
function More({ route }: { route: Detail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const queryKey = [useCompany().id, 'routes'];
  const [asking, setAsking] = useState<'deactivate' | 'delete'>();
  const [sending, setSending] = useState(false);
  const name = route.name;

  const setActive = async (active: boolean) => {
    await routesApi.setActive(route.id, active);
    toast.success(t(active ? 'routes.activated' : 'routes.deactivated', { name }));
    await queryClient.invalidateQueries({ queryKey });
  };
  const activate = async () => {
    setSending(true);
    await setActive(true).catch((error: unknown) => toast.error(messageOf(error)));
    setSending(false);
  };
  const remove = async () => {
    await routesApi.remove(route.id);
    toast.success(t('routes.deleted', { name }));
    await navigate('/routes');
    await queryClient.invalidateQueries({ queryKey });
  };

  return (
    <Section title={t('routes.more')}>
      <div className="row-actions">
        {/* El borrador sigue desde el aviso de arriba, por donde iba. */}
        {route.status !== 'DRAFT' && (
          <Link className="btn btn-secondary" to={`/routes/${route.id}/edit?step=1`}>
            <FiEdit2 aria-hidden />
            {t('routes.editWizard')}
          </Link>
        )}
        {route.status === 'ACTIVE' && (
          <button type="button" className="btn btn-secondary" onClick={() => setAsking('deactivate')}>
            <FiSlash aria-hidden />
            {t('routes.deactivate')}
          </button>
        )}
        {route.status === 'INACTIVE' && (
          <button type="button" className="btn btn-secondary" onClick={activate} disabled={sending}>
            <FiCheckCircle aria-hidden />
            {t('routes.activate')}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={() => setAsking('delete')}>
          <FiTrash2 aria-hidden />
          {t('routes.delete')}
        </button>
      </div>
      {asking === 'deactivate' && (
        <ConfirmDialog
          title={t('routes.deactivateQuestion', { name })}
          confirm={t('common.deactivate')}
          onConfirm={() => setActive(false)}
          onClose={() => setAsking(undefined)}
        >
          {t('routes.deactivateHelp')}
        </ConfirmDialog>
      )}
      {asking === 'delete' && (
        <ConfirmDialog
          title={t('routes.deleteQuestion', { name })}
          confirm={t('routes.delete')}
          onConfirm={remove}
          onClose={() => setAsking(undefined)}
        >
          {t(route.status === 'DRAFT' ? 'routes.deleteDraftHelp' : 'routes.deleteHelp')}
        </ConfirmDialog>
      )}
    </Section>
  );
}
