import type { RouteDetail as Detail } from '@micros/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FiArrowDown, FiArrowUp, FiEdit2 } from 'react-icons/fi';
import { toast } from 'react-toastify';
import { routesApi } from '../api/routes';
import { enumerate } from '../lib/format';
import { destinationBadge, routePins } from '../lib/routes';
import { messageOf } from '../lib/use-form';
import { useCompany } from '../session/session';
import { Map, type Pin } from './map/Map';
import { StopDialog } from './RouteDialogs';
import { Section } from './Section';

/** Las paradas de siempre, que se ordenan con flechas (R-01). */
export function RouteStops({ route }: { route: Detail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Detail['stops'][number]>();

  const move = async (index: number, delta: number) => {
    const ids = route.stops.map(({ id }) => id);
    [ids[index], ids[index + delta]] = [ids[index + delta]!, ids[index]!];
    setSaving(true);
    try {
      const saved = await routesApi.setStopOrder(route.id, ids);
      queryClient.setQueryData([companyId, 'routes', 'detail', route.id], saved);
      toast.success(t('routes.orderSaved'));
      // La vuelta en borrador se acomoda sola (D-48), y la lista muestra otros datos.
      await queryClient.invalidateQueries({ queryKey: [companyId, 'routes'] });
    } catch (error) {
      toast.error(messageOf(error));
    }
    setSaving(false);
  };

  const stops = route.stops.map((stop, index) => (
    <RoutePoint
      key={stop.id}
      badge={String(index + 1)}
      name={stop.name}
      detail={[
        enumerate(stop.passengers.map(({ firstName }) => firstName)),
        t('routes.around', { time: stop.estimatedTime }),
      ]}
    >
      <div className="row-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={t('routes.moveUpOf', { name: stop.name })}
          disabled={saving || index === 0}
          onClick={() => void move(index, -1)}
        >
          <FiArrowUp aria-hidden />
          {t('routes.moveUp')}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={t('routes.moveDownOf', { name: stop.name })}
          disabled={saving || index === route.stops.length - 1}
          onClick={() => void move(index, 1)}
        >
          <FiArrowDown aria-hidden />
          {t('routes.moveDown')}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={t('routes.changeStopOf', { name: stop.name })}
          onClick={() => setEditing(stop)}
        >
          <FiEdit2 aria-hidden />
          {t('routes.changeStop')}
        </button>
      </div>
    </RoutePoint>
  ));
  const destinations = route.destinations.map((destination, index) => (
    <RoutePoint
      key={destination.id}
      badge={destinationBadge(index)}
      destination
      name={destination.name}
      detail={[t('routes.around', { time: destination.estimatedTime })]}
    />
  ));
  const without = route.withoutStop.map(({ firstName }) => firstName);

  return (
    <div className="detail-grid">
      <Section title={t('routes.stops')}>
        {route.stops.length === 0 && <p className="form-help">{t('routes.noStops')}</p>}
        <ol className="stop-list">{route.direction === 'OUTBOUND' ? [stops, destinations] : [destinations, stops]}</ol>
        <Occupancy occupancy={route.occupancy} />
        {without.length > 0 && (
          <div className="alert alert-warning">
            <p>{t('routes.withoutStop', { names: enumerate(without) })}</p>
          </div>
        )}
      </Section>
      <RouteMap name={route.name} pins={routePins(route)} />
      {editing && <StopDialog route={route} stop={editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}

export function RoutePoint({
  badge,
  destination,
  name,
  detail,
  children,
}: {
  badge: string;
  destination?: boolean;
  name: string;
  detail: string[];
  children?: ReactNode;
}) {
  return (
    <li>
      <span className={destination ? 'stop-badge stop-badge-destination' : 'stop-badge'} aria-hidden>
        {badge}
      </span>
      <span className="stop-text">
        <strong>{name}</strong>
        <small>{detail.filter(Boolean).join(' · ')}</small>
      </span>
      {children}
    </li>
  );
}

/** Cuántos van en el tramo más cargado; si no entran, en rojo, pero se puede guardar igual (R-10). */
export function Occupancy({ occupancy: { peak, seats, overCapacity } }: { occupancy: Detail['occupancy'] }) {
  const { t } = useTranslation();
  if (overCapacity) {
    return (
      <div className="alert alert-danger" role="alert">
        <p>{t('routes.overCapacity', { peak, seats })}</p>
      </div>
    );
  }
  return (
    <p className="form-help">
      {seats === null ? t('routes.occupancyNoSeats', { count: peak }) : t('routes.occupancy', { peak, seats })}
    </p>
  );
}

export function RouteMap({ name, pins }: { name: string; pins: Pin[] }) {
  const { t } = useTranslation();
  const label = t('routes.mapOf', { name });
  return (
    <div className="card detail-section route-map">
      <Map label={label} pins={pins} line />
    </div>
  );
}
