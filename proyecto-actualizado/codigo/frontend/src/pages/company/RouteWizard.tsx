import {
  assignPassengersRequestSchema,
  setRouteDestinationsRequestSchema,
  updateRouteRequestSchema,
  type Destination,
  type Passenger,
  type RouteDetail,
  type Vehicle,
} from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FiArrowLeft, FiPlus, FiSend, FiTrash2 } from 'react-icons/fi';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'react-toastify';
import { ApiError } from '../../api/client';
import { destinationsApi } from '../../api/destinations';
import { driversApi, vehiclesApi } from '../../api/fleet';
import { passengersApi } from '../../api/passengers';
import { routesApi } from '../../api/routes';
import { ErrorAlert, Loading, LoadError } from '../../components/Feedback';
import { SelectField, TextField } from '../../components/Field';
import { ResendDialog } from '../../components/Invitation';
import { RouteStops } from '../../components/RouteStops';
import { StepFooter, StepsBar, StepTitle } from '../../components/Steps';
import { fullName } from '../../lib/format';
import { messageOf, useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';
import { DestinationForm } from './Destinations';
import { NewPassenger } from './PassengerForm';
import { VehicleForm } from './Vehicles';

const STEPS = 5;
const WEEK = [1, 2, 3, 4, 5, 6, 7];

/**
 * El asistente para crear y editar un recorrido (R-04): destinos, pasajeros, días y horarios,
 * camioneta y conductor, y revisar. Cada paso se guarda al seguir, y el borrador recuerda por cuál
 * iba: si se cierra y se vuelve, sigue ahí.
 */
export function RouteWizard() {
  const { t } = useTranslation();
  const { id } = useParams() as { id?: string };
  const companyId = useCompany().id;
  const route = useQuery({
    queryKey: [companyId, 'routes', 'detail', id],
    queryFn: () => routesApi.get(id!),
    enabled: id !== undefined,
  });
  const content = () => {
    if (!id) return <Steps />;
    if (route.isPending) return <Loading />;
    if (route.isError) return <LoadError error={route.error} onRetry={() => void route.refetch()} />;
    return <Steps route={route.data} />;
  };
  return (
    <div className="steps">
      <Link className="btn btn-ghost btn-sm back-link" to={id ? `/routes/${id}` : '/routes'}>
        <FiArrowLeft aria-hidden />
        {id ? t('wizard.backToRoute') : t('routes.title')}
      </Link>
      {content()}
    </div>
  );
}

type StepProps = { route: RouteDetail; onBack(): void; onNext(): Promise<void> };

function Steps({ route }: { route?: RouteDetail }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const [params, setParams] = useSearchParams();
  const step = Number(params.get('step') ?? route?.wizardStep ?? 1);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [companyId, 'routes'] });

  const go = async (next: number) => {
    // El borrador recuerda por dónde va (R-04).
    if (route?.status === 'DRAFT' && next > step) await routesApi.update(route.id, { wizardStep: next });
    await refresh();
    setParams({ step: String(next) }, { replace: true });
  };
  const back = () => setParams({ step: String(step - 1) }, { replace: true });

  const current = () => {
    if (!route) {
      return (
        <DestinationsStep
          onCreated={async (created) => {
            await routesApi.update(created.id, { wizardStep: 2 });
            await refresh();
            await navigate(`/routes/${created.id}/edit?step=2`, { replace: true });
          }}
        />
      );
    }
    const props = { route, onBack: back, onNext: () => go(step + 1) };
    switch (step) {
      case 1:
        return <DestinationsStep route={route} onNext={props.onNext} />;
      case 2:
        return <PassengersStep {...props} />;
      case 3:
        return <ScheduleStep {...props} />;
      case 4:
        return <VehicleStep {...props} />;
      default:
        return <ReviewStep route={route} onBack={back} />;
    }
  };

  return (
    <>
      <StepsBar step={Math.min(step, STEPS)} steps={STEPS} />
      {route?.status === 'DRAFT' && <p className="form-help">{t('wizard.draftSaved')}</p>}
      {/* La clave hace que cada paso arranque con lo que ya está guardado. */}
      <div key={step}>{current()}</div>
    </>
  );
}

type Stop = { destinationId: string; entryTime: string; departureTime: string };

/** Paso 1: a dónde van, con su hora de entrada y de salida (R-12). Al crear, pide el nombre y si tiene vuelta. */
function DestinationsStep({
  route,
  onNext,
  onCreated,
}: {
  route?: RouteDetail;
  onNext?(): Promise<void>;
  onCreated?(route: RouteDetail): Promise<void>;
}) {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const destinationsKey = [companyId, 'destinations'];
  const options = useQuery({ queryKey: [...destinationsKey, 'options'], queryFn: destinationsApi.options });
  const [name, setName] = useState(route?.name ?? '');
  const [roundTrip, setRoundTrip] = useState(true);
  const [chosen, setChosen] = useState<Stop[]>(
    (route?.destinations ?? []).map(({ id, entryTime, departureTime }) => ({
      destinationId: id,
      entryTime: entryTime ?? '',
      departureTime: departureTime ?? '',
    })),
  );
  const [adding, setAdding] = useState(false);
  // Los recién creados, por si la lista todavía no los trae.
  const [created, setCreated] = useState<Destination[]>([]);
  const known = new globalThis.Map<string, string>([
    ...(route?.destinations ?? []).map(({ id, name: label }): [string, string] => [id, label]),
    ...created.map(({ id, name: label }): [string, string] => [id, label]),
    ...(options.data?.data ?? []).map(({ id, name: label }): [string, string] => [id, label]),
  ]);
  const left = (options.data?.data ?? []).filter(({ id }) => !chosen.some((one) => one.destinationId === id));

  const add = (destination: Pick<Destination, 'id'>) =>
    setChosen((list) => [...list, { destinationId: destination.id, entryTime: '', departureTime: '' }]);
  const change = (index: number, field: 'entryTime' | 'departureTime', value: string) =>
    setChosen((list) => list.map((one, at) => (at === index ? { ...one, [field]: value } : one)));

  const form = useForm(setRouteDestinationsRequestSchema, async (body) => {
    let saved = route;
    const title = name.trim();
    if (!saved || title !== saved.name) {
      // El nombre se revisa con el mismo esquema que el de la API.
      const checked = updateRouteRequestSchema.safeParse({ name: title });
      if (!checked.success) {
        const text = checked.error.issues[0]!.message;
        throw new ApiError(400, 'VALIDATION', text, { name: text });
      }
      if (saved) await routesApi.update(saved.id, { name: title });
      else saved = await routesApi.create({ name: title, roundTrip });
    }
    const updated = await routesApi.setDestinations(saved.id, body);
    if (onCreated) await onCreated(updated);
    else await onNext!();
  });

  return (
    <>
      <form
        className="card steps-card"
        noValidate
        onSubmit={form.submit({
          destinations: chosen.map(({ destinationId, entryTime, departureTime }) => ({
            destinationId,
            entryTime: entryTime || null,
            departureTime: departureTime || null,
          })),
        })}
      >
        <StepTitle>{t('wizard.destinationsTitle')}</StepTitle>
        <ErrorAlert>{form.errors.destinations ?? (form.errors.name ? undefined : form.message)}</ErrorAlert>
        <TextField
          label={t('wizard.name')}
          placeholder={t('wizard.nameExample')}
          help={route ? undefined : t('wizard.nameHelp')}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={form.errors.name}
        />
        {!route && (
          <fieldset className="form-group">
            <legend className="form-label">{t('wizard.roundTrip')}</legend>
            <p className="form-help">{t('wizard.roundTripHelp')}</p>
            <div className="radio-row">
              <label className="form-check">
                <input type="radio" name="roundTrip" checked={roundTrip} onChange={() => setRoundTrip(true)} />
                {t('wizard.yes')}
              </label>
              <label className="form-check">
                <input type="radio" name="roundTrip" checked={!roundTrip} onChange={() => setRoundTrip(false)} />
                {t('wizard.onlyOutbound')}
              </label>
            </div>
          </fieldset>
        )}
        <ul className="choice-list">
          {chosen.map((one, index) => {
            const label = known.get(one.destinationId) ?? '';
            return (
              <li key={one.destinationId} className="choice-card" aria-label={label}>
                <header>
                  <strong>{label}</strong>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('wizard.removeOf', { name: label })}
                    onClick={() => setChosen((list) => list.filter((_, at) => at !== index))}
                  >
                    <FiTrash2 aria-hidden />
                    {t('wizard.remove')}
                  </button>
                </header>
                <div className="form-row">
                  <TextField
                    label={t('wizard.entry')}
                    type="time"
                    value={one.entryTime}
                    onChange={(event) => change(index, 'entryTime', event.target.value)}
                    error={form.errors[`destinations.${index}.entryTime`]}
                  />
                  <TextField
                    label={t('wizard.exit')}
                    type="time"
                    value={one.departureTime}
                    onChange={(event) => change(index, 'departureTime', event.target.value)}
                    error={form.errors[`destinations.${index}.departureTime`]}
                  />
                </div>
                {form.errors[`destinations.${index}.destinationId`] && (
                  <p className="form-error">{form.errors[`destinations.${index}.destinationId`]}</p>
                )}
              </li>
            );
          })}
        </ul>
        <div className="steps-add row-actions">
          {left.length > 0 && (
            <SelectField
              label={chosen.length ? t('wizard.addAnother') : t('wizard.addDestination')}
              value=""
              onChange={(event) => event.target.value && add({ id: event.target.value })}
            >
              <option value="">{t('wizard.chooseDestination')}</option>
              {left.map(({ id, name: label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </SelectField>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
            <FiPlus aria-hidden />
            {t('wizard.newDestination')}
          </button>
        </div>
        <StepFooter sending={form.sending} />
      </form>
      {adding && (
        <DestinationForm
          destination={undefined}
          near={undefined}
          queryKey={destinationsKey}
          onSaved={(saved) => {
            setCreated((list) => [...list, saved]);
            add(saved);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

/** Paso 2: a quiénes lleva. Se tildan los listos de esos destinos; los que esperan a la familia, aparte (R-04). */
function PassengersStep({ route, onBack, onNext }: StepProps) {
  const companyId = useCompany().id;
  const destinationIds = route.destinations.map(({ id }) => id);
  const candidates = useQuery({
    queryKey: [companyId, 'passengers', 'for-route', destinationIds],
    queryFn: async () => {
      const lists = await Promise.all(
        destinationIds.flatMap((destinationId) =>
          (['READY', 'WAITING_FOR_FAMILY'] as const).map((status) =>
            passengersApi.list({ status, destinationId, pageSize: 100 }),
          ),
        ),
      );
      return lists.flatMap(({ data }) => data);
    },
  });
  const assigned = useQuery({
    queryKey: [companyId, 'routes', 'assignments', route.id],
    queryFn: () => routesApi.passengers(route.id),
    gcTime: 0,
  });
  if (candidates.isPending || assigned.isPending) return <Loading />;
  if (candidates.isError) return <LoadError error={candidates.error} onRetry={() => void candidates.refetch()} />;
  if (assigned.isError) return <LoadError error={assigned.error} onRetry={() => void assigned.refetch()} />;
  return (
    <PassengerChoice
      route={route}
      candidates={candidates.data}
      assigned={assigned.data.data.map(({ passenger }) => passenger)}
      onBack={onBack}
      onNext={onNext}
    />
  );
}

function PassengerChoice({
  route,
  candidates,
  assigned,
  onBack,
  onNext,
}: StepProps & { candidates: Passenger[]; assigned: { id: string; firstName: string; lastName: string }[] }) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(() => new Set(assigned.map(({ id }) => id)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [resending, setResending] = useState<Passenger>();
  // Para los que se suman ahora; vacías: desde hoy y sin fin (R-08).
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const ready = candidates.filter(({ status }) => status === 'READY');
  const waiting = candidates.filter(({ status }) => status === 'WAITING_FOR_FAMILY');
  // Asignados que ya no están en las listas (cambió su destino): se ven igual, para poder sacarlos.
  const others = assigned.filter(({ id }) => !ready.some((one) => one.id === id));

  const toggle = (id: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(undefined);
    setErrors({});
    if (checked.size === 0) {
      setMessage(t('wizard.choosePassengers'));
      return;
    }
    const before = new Set(assigned.map(({ id }) => id));
    const added = [...checked].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !checked.has(id));
    setSending(true);
    try {
      if (added.length > 0) {
        const dates = { startDate: startDate || null, endDate: endDate || null };
        const checked = assignPassengersRequestSchema.safeParse({ passengerIds: added, ...dates });
        if (!checked.success) {
          const found: Record<string, string> = {};
          for (const issue of checked.error.issues) found[issue.path.join('.')] ??= issue.message;
          setErrors(found);
          throw new ApiError(400, 'VALIDATION', t('wizard.checkDates'));
        }
        await routesApi.assign(route.id, { passengerIds: added, ...dates }).catch((error: unknown) => {
          // La API dice el motivo de cada uno por su lugar en la lista (RN-22).
          if (error instanceof ApiError) {
            const found: Record<string, string> = {};
            for (const [key, text] of Object.entries(error.fields)) {
              // Las fechas van en su campo; lo demás, debajo de cada pasajero.
              const id = key.startsWith('passengerIds.') ? added[Number(key.split('.')[1])] : key;
              if (id) found[id] = text;
            }
            setErrors(found);
          }
          throw error;
        });
      }
      for (const id of removed) await routesApi.unassign(route.id, id);
      await onNext();
    } catch (error) {
      setMessage(messageOf(error));
      setSending(false);
    }
  };

  const option = (one: { id: string; firstName: string; lastName: string }, detail?: string) => (
    <li key={one.id}>
      <label className="form-check choice-check">
        <input type="checkbox" checked={checked.has(one.id)} onChange={() => toggle(one.id)} />
        <span className="stop-text">
          <span>{fullName(one)}</span> {detail && <small>{detail}</small>}
        </span>
      </label>
      {errors[one.id] && <p className="form-error">{errors[one.id]}</p>}
    </li>
  );

  return (
    <>
      <form className="card steps-card" noValidate onSubmit={submit}>
        <StepTitle>{t('wizard.passengersTitle')}</StepTitle>
        <ErrorAlert>{message}</ErrorAlert>
        <h2 className="form-section">{t('wizard.readyToAdd')}</h2>
        {ready.length + others.length === 0 ? (
          <p className="form-help">{t('wizard.noneReady')}</p>
        ) : (
          <ul className="check-list">
            {ready.map((one) => option(one, one.destination.name))}
            {others.map((one) => option(one))}
          </ul>
        )}
        {waiting.length > 0 && (
          <>
            <h2 className="form-section">{t('wizard.waiting')}</h2>
            <p className="form-help">{t('wizard.waitingHelp')}</p>
            <ul className="detail-list">
              {waiting.map((one) => (
                <li key={one.id}>
                  <span>{fullName(one)}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={t('passengers.resendOf', { name: fullName(one) })}
                    onClick={() => setResending(one)}
                  >
                    <FiSend aria-hidden />
                    {t('invitations.resend')}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="steps-add">
          <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
            <FiPlus aria-hidden />
            {t('passengers.add')}
          </button>
        </div>
        <p className="form-help">{t('wizard.chosen', { count: checked.size })}</p>
        <fieldset className="form-group">
          <legend className="form-label">{t('wizard.dates')}</legend>
          <p className="form-help">{t('routes.datesHelp')}</p>
          <div className="form-row">
            <TextField
              label={t('routes.startDate')}
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              error={errors.startDate}
            />
            <TextField
              label={t('routes.endDate')}
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              error={errors.endDate}
            />
          </div>
        </fieldset>
        <StepFooter onBack={onBack} sending={sending} />
      </form>
      {adding && <NewPassenger onClose={() => setAdding(false)} />}
      {resending && <ResendDialog passenger={resending} onClose={() => setResending(undefined)} />}
    </>
  );
}

/** Paso 3: qué días y a qué hora sale; si es ida y vuelta, también la hora de la vuelta (R-05, R-06). */
function ScheduleStep({ route, onBack, onNext }: StepProps) {
  const companyId = useCompany().id;
  // La hora de la vuelta se pregunta mientras se arman juntas.
  const paired = useQuery({
    queryKey: [companyId, 'routes', 'detail', route.pairedRouteId],
    queryFn: () => routesApi.get(route.pairedRouteId!),
    enabled: route.status === 'DRAFT' && route.pairedRouteId !== null,
  });
  const back = paired.data?.status === 'DRAFT' ? paired.data : undefined;
  if (route.status === 'DRAFT' && route.pairedRouteId && paired.isPending) return <Loading />;
  return <ScheduleForm key={back?.id} route={route} back={back} onBack={onBack} onNext={onNext} />;
}

function ScheduleForm({ route, back, onBack, onNext }: StepProps & { back?: RouteDetail }) {
  const { t } = useTranslation();
  const [weekdays, setWeekdays] = useState(route.weekdays);
  const [departureTime, setDepartureTime] = useState(route.departureTime);
  const [returnTime, setReturnTime] = useState(back?.departureTime ?? '');
  const [returnError, setReturnError] = useState<string>();
  const form = useForm(updateRouteRequestSchema, async (body) => {
    if (back) {
      const checked = updateRouteRequestSchema.safeParse({ departureTime: returnTime });
      if (!checked.success) {
        setReturnError(checked.error.issues[0]!.message);
        throw new ApiError(400, 'VALIDATION', checked.error.issues[0]!.message);
      }
      setReturnError(undefined);
    }
    await routesApi.update(route.id, body);
    if (back) await routesApi.update(back.id, { departureTime: returnTime });
    await onNext();
  });
  const toggle = (day: number) =>
    setWeekdays((days) => (days.includes(day) ? days.filter((one) => one !== day) : [...days, day].sort()));

  return (
    <form className="card steps-card" noValidate onSubmit={form.submit({ weekdays, departureTime })}>
      <StepTitle>{t('wizard.scheduleTitle')}</StepTitle>
      <ErrorAlert>
        {form.errors.weekdays ?? (returnError || form.errors.departureTime ? undefined : form.message)}
      </ErrorAlert>
      <fieldset className="form-group">
        <legend className="form-label">{t('wizard.days')}</legend>
        <div className="filters filters-wrap">
          {WEEK.map((day) => (
            <button
              key={day}
              type="button"
              className={`btn btn-sm day-chip ${weekdays.includes(day) ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={weekdays.includes(day)}
              onClick={() => toggle(day)}
            >
              {t(`weekdays.${day}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="form-row">
        <TextField
          label={t(`wizard.departure${route.direction}`)}
          type="time"
          value={departureTime}
          onChange={(event) => setDepartureTime(event.target.value)}
          error={form.errors.departureTime}
        />
        {back && (
          <TextField
            label={t('wizard.departureRETURN')}
            type="time"
            value={returnTime}
            onChange={(event) => setReturnTime(event.target.value)}
            error={returnError}
          />
        )}
      </div>
      <p className="form-help">{t('wizard.scheduleHelp')}</p>
      <StepFooter onBack={onBack} sending={form.sending} />
    </form>
  );
}

/** Paso 4: camioneta y conductor. El chofer de siempre de la camioneta viene elegido (R-07). */
function VehicleStep({ route, onBack, onNext }: StepProps) {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const vehiclesKey = [companyId, 'vehicles'];
  const vehicles = useQuery({
    queryKey: [...vehiclesKey, 'options'],
    queryFn: () => vehiclesApi.list({ active: true, page: 1 }),
  });
  const drivers = useQuery({ queryKey: [companyId, 'drivers'], queryFn: driversApi.list });
  const [vehicleId, setVehicleId] = useState(route.vehicle?.id ?? '');
  const [driverId, setDriverId] = useState(route.driver?.id ?? '');
  const [adding, setAdding] = useState(false);
  const [missing, setMissing] = useState<Record<string, string>>({});
  const form = useForm(updateRouteRequestSchema, async (body) => {
    await routesApi.update(route.id, body);
    await onNext();
  });
  if (vehicles.isPending || drivers.isPending) return <Loading />;
  if (vehicles.isError) return <LoadError error={vehicles.error} onRetry={() => void vehicles.refetch()} />;
  if (drivers.isError) return <LoadError error={drivers.error} onRetry={() => void drivers.refetch()} />;

  const list: Pick<Vehicle, 'id' | 'licensePlate' | 'seats'>[] = [...vehicles.data.data];
  // El que tiene puesto se ve aunque esté desactivado.
  if (route.vehicle && !list.some(({ id }) => id === route.vehicle!.id)) list.unshift(route.vehicle);
  const people = drivers.data.data.map(({ userId, firstName, lastName }) => ({ id: userId, firstName, lastName }));
  if (route.driver && !people.some(({ id }) => id === route.driver!.id)) people.unshift(route.driver);
  const vehicle = list.find(({ id }) => id === vehicleId);
  const passengers = route.stops.reduce((sum, stop) => sum + stop.passengers.length, 0);

  const choose = (id: string) => {
    setVehicleId(id);
    const regular = vehicles.data.data.find((one) => one.id === id)?.regularDriver;
    if (regular && !driverId) setDriverId(regular.id);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const found = {
      ...(!vehicleId && { vehicleId: t('wizard.chooseVehicle') }),
      ...(!driverId && { driverId: t('wizard.chooseDriver') }),
    };
    setMissing(found);
    if (Object.keys(found).length > 0) {
      event.preventDefault();
      return;
    }
    void form.submit({ vehicleId, driverId })(event);
  };

  return (
    <>
      <form className="card steps-card" noValidate onSubmit={submit}>
        <StepTitle>{t('wizard.vehicleTitle')}</StepTitle>
        <ErrorAlert>{form.message}</ErrorAlert>
        <fieldset className="form-group">
          <legend className="form-section">{t('wizard.vehicle')}</legend>
          <ul className="check-list">
            {list.map((one) => (
              <li key={one.id}>
                <label className="form-check choice-check">
                  <input type="radio" name="vehicle" checked={vehicleId === one.id} onChange={() => choose(one.id)} />
                  {t('routes.seats', { plate: one.licensePlate, seats: one.seats })}
                </label>
              </li>
            ))}
          </ul>
          {(missing.vehicleId ?? form.errors.vehicleId) && (
            <p className="form-error">{missing.vehicleId ?? form.errors.vehicleId}</p>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>
            <FiPlus aria-hidden />
            {t('wizard.newVehicle')}
          </button>
        </fieldset>
        <fieldset className="form-group">
          <legend className="form-section">{t('wizard.driver')}</legend>
          {people.length === 0 ? (
            <p className="form-help">{t('wizard.noDrivers')}</p>
          ) : (
            <ul className="check-list">
              {people.map((one) => (
                <li key={one.id}>
                  <label className="form-check choice-check">
                    <input
                      type="radio"
                      name="driver"
                      checked={driverId === one.id}
                      onChange={() => setDriverId(one.id)}
                    />
                    {fullName(one)}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {(missing.driverId ?? form.errors.driverId) && (
            <p className="form-error">{missing.driverId ?? form.errors.driverId}</p>
          )}
        </fieldset>
        {vehicle && passengers > vehicle.seats && (
          <div className="alert alert-danger" role="alert">
            <p>{t('wizard.tooMany', { count: passengers, seats: vehicle.seats })}</p>
          </div>
        )}
        <StepFooter onBack={onBack} sending={form.sending} />
      </form>
      {adding && (
        <VehicleForm
          vehicle={undefined}
          queryKey={vehiclesKey}
          onSaved={(saved) => {
            setVehicleId(saved.id);
            if (saved.regularDriver && !driverId) setDriverId(saved.regularDriver.id);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

/** Paso 5: revisar en el mapa, ordenar y confirmar. Con ida y vuelta, se ve cada una (R-03, R-05). */
function ReviewStep({ route, onBack }: { route: RouteDetail; onBack(): void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const [showing, setShowing] = useState(route.id);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ message: string; missing: string[] }>();
  const shown = useQuery({
    queryKey: [companyId, 'routes', 'detail', showing],
    queryFn: () => routesApi.get(showing),
    initialData: showing === route.id ? route : undefined,
  });
  const draft = route.status === 'DRAFT';

  const finish = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) {
      toast.success(t('wizard.saved', { name: route.name }));
      await navigate(`/routes/${route.id}`);
      return;
    }
    setSending(true);
    setError(undefined);
    try {
      await routesApi.confirm(route.id);
      toast.success(t('wizard.confirmed', { name: route.name }));
      await queryClient.invalidateQueries({ queryKey: [companyId, 'routes'] });
      await navigate(`/routes/${route.id}`);
    } catch (failure) {
      const missing = failure instanceof ApiError ? Object.values(failure.fields) : [];
      setError({ message: messageOf(failure), missing });
      setSending(false);
    }
  };

  const tab = (id: string, label: string) => (
    <button
      type="button"
      className={`btn btn-sm ${showing === id ? 'btn-primary' : 'btn-secondary'}`}
      aria-pressed={showing === id}
      onClick={() => setShowing(id)}
    >
      {label}
    </button>
  );

  return (
    <form noValidate onSubmit={finish}>
      <div className="card steps-card">
        <StepTitle>{t('wizard.reviewTitle')}</StepTitle>
        {error && (
          <div className="alert alert-danger" role="alert">
            <p>{error.message}</p>
            {error.missing.length > 0 && (
              <ul>
                {error.missing.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {route.pairedRouteId && (
          <div className="filters" role="group" aria-label={t('wizard.direction')}>
            {tab(route.id, t(`routes.direction.${route.direction}`))}
            {tab(route.pairedRouteId, t(`routes.direction.${route.direction === 'OUTBOUND' ? 'RETURN' : 'OUTBOUND'}`))}
          </div>
        )}
        {draft && route.pairedRouteId && <p className="form-help">{t('wizard.returnHelp')}</p>}
      </div>
      <div className="steps-review">
        {shown.isPending && <Loading />}
        {shown.isError && <LoadError error={shown.error} onRetry={() => void shown.refetch()} />}
        {shown.data && <RouteStops route={shown.data} />}
      </div>
      <StepFooter onBack={onBack} sending={sending} next={draft ? t('wizard.confirm') : t('wizard.done')} />
    </form>
  );
}
