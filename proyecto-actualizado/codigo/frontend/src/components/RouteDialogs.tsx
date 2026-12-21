import {
  createStopRequestSchema,
  updateAssignmentRequestSchema,
  updateStopRequestSchema,
  type RouteDetail,
} from '@micros/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiTrash2 } from 'react-icons/fi';
import { toast } from 'react-toastify';
import type { Point } from '../api/destinations';
import { routesApi } from '../api/routes';
import { fullName } from '../lib/format';
import { t as translate } from '../i18n';
import { dayLabel } from '../lib/routes';
import { messageOf, useForm } from '../lib/use-form';
import { useCompany } from '../session/session';
import { ErrorAlert } from './Feedback';
import { TextField } from './Field';
import { FormFooter, Modal } from './Modal';
import { PlacePicker } from './PlacePicker';

type Stop = RouteDetail['stops'][number];

/** Después de cambiar un recorrido: su ficha nueva, y que se vuelva a pedir lo demás (la lista, la vuelta, los pasajeros). */
function useSaved() {
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  return async (saved: RouteDetail) => {
    queryClient.setQueryData([companyId, 'routes', 'detail', saved.id], saved);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [companyId, 'routes'] }),
      queryClient.invalidateQueries({ queryKey: [companyId, 'passengers'] }),
    ]);
  };
}

/** «Desde el 1/3/2027 hasta el 30/6/2027», o «Desde hoy, sin fin» (R-08). */
export function datesText(startDate: string | null, endDate: string | null) {
  if (startDate && endDate)
    return translate('routes.datesBoth', { start: dayLabel(startDate), end: dayLabel(endDate) });
  if (startDate) return translate('routes.datesFrom', { start: dayLabel(startDate) });
  if (endDate) return translate('routes.datesUntil', { end: dayLabel(endDate) });
  return translate('routes.datesNone');
}

/** Desde y hasta cuándo viaja un pasajero en un recorrido (R-08). Vacío: desde hoy, o sin fin. */
export function DatesDialog({
  routeId,
  passenger,
  startDate,
  endDate,
  onClose,
}: {
  routeId: string;
  passenger: { id: string; firstName: string; lastName: string };
  startDate: string | null;
  endDate: string | null;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const saved = useSaved();
  const [start, setStart] = useState(startDate ?? '');
  const [end, setEnd] = useState(endDate ?? '');
  const form = useForm(updateAssignmentRequestSchema, async (body) => {
    await saved(await routesApi.setDates(routeId, passenger.id, body));
    toast.success(t('routes.datesSaved', { name: passenger.firstName }));
    onClose();
  });
  return (
    <Modal title={t('routes.datesTitle', { name: fullName(passenger) })} small onClose={onClose}>
      <form noValidate onSubmit={form.submit({ startDate: start || null, endDate: end || null })}>
        <div className="modal-body">
          <ErrorAlert>{form.errors.startDate || form.errors.endDate ? undefined : form.message}</ErrorAlert>
          <div className="form-row">
            <TextField
              label={t('routes.startDate')}
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              error={form.errors.startDate}
            />
            <TextField
              label={t('routes.endDate')}
              type="date"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              error={form.errors.endDate}
            />
          </div>
          <p className="form-help">{t('routes.datesHelp')}</p>
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/** Cambiar el nombre o la hora de una parada (R-06). Una parada a mano también se puede borrar (R-16). */
export function StopDialog({ route, stop, onClose }: { route: RouteDetail; stop: Stop; onClose(): void }) {
  const { t } = useTranslation();
  const saved = useSaved();
  const [name, setName] = useState(stop.name);
  const [time, setTime] = useState(stop.estimatedTime);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string>();
  const form = useForm(updateStopRequestSchema, async (body) => {
    await saved(await routesApi.updateStop(route.id, stop.id, body));
    toast.success(t('routes.stopSaved', { name: body.name ?? stop.name }));
    onClose();
  });
  const changes = {
    ...(name.trim() !== stop.name && { name }),
    ...(time !== stop.estimatedTime && { estimatedTime: time }),
  };
  const remove = async () => {
    setRemoving(true);
    setRemoveError(undefined);
    try {
      await saved(await routesApi.removeStop(route.id, stop.id));
      toast.success(t('routes.stopRemoved', { name: stop.name }));
      onClose();
    } catch (error) {
      setRemoveError(messageOf(error));
      setRemoving(false);
    }
  };

  return (
    <Modal title={t('routes.stopTitle', { name: stop.name })} small onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          // Sin cambios no hay nada que guardar.
          if (Object.keys(changes).length > 0) return form.submit(changes)(event);
          event.preventDefault();
          onClose();
        }}
      >
        <div className="modal-body">
          <ErrorAlert>{form.errors.name || form.errors.estimatedTime ? undefined : form.message}</ErrorAlert>
          <ErrorAlert>{removeError}</ErrorAlert>
          <TextField
            label={t('routes.stopName')}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={form.errors.name}
          />
          <TextField
            label={t('routes.stopTime')}
            help={t('routes.stopTimeHelp')}
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            error={form.errors.estimatedTime}
          />
          {stop.manual && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={remove} disabled={removing}>
              <FiTrash2 aria-hidden />
              {t('routes.removeStop')}
            </button>
          )}
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}

/** Una parada a mano, marcada en el mapa (por ejemplo, una esquina), con los que suben ahí (R-16). */
export function NewStopDialog({ route, onClose }: { route: RouteDetail; onClose(): void }) {
  const { t } = useTranslation();
  const saved = useSaved();
  const [name, setName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [point, setPoint] = useState<Point>();
  const [chosen, setChosen] = useState<string[]>([]);
  const people = [
    ...route.stops.flatMap(({ passengers }) => passengers),
    ...route.withoutStop.filter(
      (one) => !route.stops.some(({ passengers }) => passengers.some(({ id }) => id === one.id)),
    ),
  ];
  const near = route.destinations[0];
  const form = useForm(createStopRequestSchema, async (body) => {
    await saved(await routesApi.createStop(route.id, body));
    toast.success(t('routes.stopCreated', { name: body.name }));
    onClose();
  });
  const toggle = (id: string) =>
    setChosen((list) => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]));

  return (
    <Modal title={t('routes.newStop')} onClose={onClose}>
      <form noValidate onSubmit={form.submit({ name, addressLine, ...point, passengerIds: chosen })}>
        <div className="modal-body">
          <ErrorAlert>{form.message}</ErrorAlert>
          <PlacePicker
            label={t('routes.searchCorner')}
            mapLabel={t('routes.stopMap')}
            point={point}
            near={near && { lat: near.lat, lng: near.lng }}
            error={form.errors.lat}
            onPlace={(place) => {
              setName(place.name);
              setAddressLine(place.addressLine);
            }}
            onPoint={setPoint}
          />
          <div className="form-row">
            <TextField
              label={t('routes.stopName')}
              placeholder={t('routes.stopNameExample')}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={form.errors.name}
            />
            <TextField
              label={t('destinations.address')}
              autoComplete="off"
              value={addressLine}
              onChange={(event) => setAddressLine(event.target.value)}
              error={form.errors.addressLine}
            />
          </div>
          <fieldset className="form-group">
            <legend className="form-label">{t('routes.whoGetsOn')}</legend>
            {people.length === 0 ? (
              <p className="form-help">{t('routes.noStops')}</p>
            ) : (
              <ul className="check-list">
                {people.map((one) => (
                  <li key={one.id}>
                    <label className="form-check choice-check">
                      <input type="checkbox" checked={chosen.includes(one.id)} onChange={() => toggle(one.id)} />
                      {fullName(one)}
                    </label>
                    {form.errors[`passengerIds.${chosen.indexOf(one.id)}`] && (
                      <p className="form-error">{form.errors[`passengerIds.${chosen.indexOf(one.id)}`]}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="form-help">{t('routes.whoGetsOnHelp')}</p>
          </fieldset>
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}
