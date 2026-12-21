import {
  setDocumentRequestSchema,
  setWeeklyPlanRequestSchema,
  type Address,
  type Family,
  type Passenger,
  type WeeklyPlan as Plan,
} from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { FiArrowLeft, FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'react-toastify';
import { ApiError } from '../../api/client';
import { destinationsApi } from '../../api/destinations';
import { addressesApi, familiesApi } from '../../api/families';
import { passengersApi } from '../../api/passengers';
import { AddressForm } from '../../components/AddressForm';
import { ErrorAlert, Loading, LoadError } from '../../components/Feedback';
import { SelectField, TextField } from '../../components/Field';
import { ConfirmDialog } from '../../components/Modal';
import { Section } from '../../components/Section';
import { WeeklyPlan } from '../../components/WeeklyPlan';
import { enumerate, fullName } from '../../lib/format';
import { cellKey, daysOf, everyDay, isEveryDay, toDraft, toEntries, type Direction } from '../../lib/plan-draft';
import { messageOf, useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/**
 * Cargar los datos en lugar de la familia (E-13), con los mismos pasos que ella (F-16): documento,
 * domicilios, plan semanal y revisar. Cada paso se guarda al seguir, así no se pierde nada (UX-10).
 */
export function LoadDetails() {
  const { t } = useTranslation();
  const { id } = useParams() as { id: string };
  const companyId = useCompany().id;
  const details = useQuery({
    queryKey: [companyId, 'passengers', 'load', id],
    queryFn: async () => {
      const passenger = await passengersApi.get(id);
      return { passenger, family: await familiesApi.get(passenger.familyId) };
    },
    // Sin copia guardada: los pasos empiezan con lo que hay ahora en la API.
    gcTime: 0,
  });
  const content = () => {
    if (details.isPending) return <Loading />;
    if (details.isError) return <LoadError error={details.error} onRetry={() => void details.refetch()} />;
    const { passenger, family } = details.data;
    if (passenger.status === 'INACTIVE') return <ErrorAlert>{t('load.inactive')}</ErrorAlert>;
    return <Steps passenger={passenger} family={family} />;
  };
  return (
    <div className="steps">
      <Link className="btn btn-ghost btn-sm back-link" to={`/passengers/${id}`}>
        <FiArrowLeft aria-hidden />
        {t('load.back')}
      </Link>
      {content()}
    </div>
  );
}

/** Confirmar vale para toda la familia: se cargan también los hermanos que esperan sus datos (F-16). */
function childrenToLoad(passenger: Passenger, family: Family): Passenger[] {
  if (passenger.status === 'READY') return [passenger];
  const siblings = family.passengers.filter((one) => one.status === 'WAITING_FOR_FAMILY' && one.id !== passenger.id);
  return [passenger, ...siblings];
}

type StepProps = { onBack?: () => void; onNext(): void };

function Steps({ passenger, family }: { passenger: Passenger; family: Family }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const [index, setIndex] = useState(0);
  const children = childrenToLoad(passenger, family);
  const count = children.length;
  // Un documento y un plan por hermano; los domicilios, una vez para todos.
  const total = count * 2 + 2;
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const finish = async () => {
    const wasReady = passenger.status === 'READY';
    // Si ya estaba listo no hay nada que confirmar: cada paso quedó guardado.
    if (!wasReady) await familiesApi.confirmDetails(family.id);
    const names = enumerate(children.map(({ firstName }) => firstName));
    toast.success(wasReady ? t('load.updated', { name: names }) : t('load.done', { names, count }));
    void navigate(`/passengers/${passenger.id}`);
    void refresh();
  };

  const step = () => {
    const props = {
      onBack: index === 0 ? undefined : () => setIndex(index - 1),
      onNext: () => setIndex(index + 1),
    };
    if (index < count) return <DocumentStep child={children[index]!} onSaved={refresh} {...props} />;
    if (index === count) return <AddressesStep family={family} {...props} />;
    const planned = children[index - count - 1];
    if (planned) return <PlanStep child={planned} addresses={family.addresses} onSaved={refresh} {...props} />;
    return <ReviewStep passengers={children} addresses={family.addresses} onBack={props.onBack} onFinish={finish} />;
  };
  return (
    <>
      <div className="steps-bar" aria-hidden>
        {Array.from({ length: total }, (_, number) => (
          <span key={number} className={number <= index ? 'done' : undefined} />
        ))}
      </div>
      <p className="steps-count">{t('load.step', { step: index + 1, steps: total })}</p>
      {/* La clave hace que cada paso arranque de cero, con lo que ya está guardado. */}
      <div key={index}>{step()}</div>
    </>
  );
}

/** El título del paso. Recibe el foco: quien usa lector de pantalla se entera de que cambió. */
function StepTitle({ children }: { children: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current!.focus(), []);
  return (
    <h1 ref={title} tabIndex={-1} className="steps-title">
      {children}
    </h1>
  );
}

function StepFooter({ onBack, sending, next }: { onBack?: () => void; sending?: boolean; next?: string }) {
  const { t } = useTranslation();
  return (
    <footer className="steps-footer">
      {onBack && (
        <button type="button" className="btn btn-secondary" onClick={onBack} disabled={sending}>
          {t('common.back')}
        </button>
      )}
      <button type="submit" className="btn btn-primary" disabled={sending}>
        {sending ? t('common.saving') : (next ?? t('load.next'))}
      </button>
    </footer>
  );
}

type SavingStep = StepProps & { child: Passenger; onSaved(): Promise<unknown> };

function DocumentStep({ child, onSaved, onBack, onNext }: SavingStep) {
  const { t } = useTranslation();
  const [documentNumber, setDocumentNumber] = useState(child.documentNumber ?? '');
  const form = useForm(setDocumentRequestSchema, async (body) => {
    await passengersApi.setDocument(child.id, body).catch((error: unknown) => {
      if (!(error instanceof ApiError) || error.code !== 'DOCUMENT_TAKEN') throw error;
      // El mensaje de la API le habla a la familia.
      const message = t('load.documentTaken');
      throw new ApiError(error.status, error.code, message, { documentNumber: message });
    });
    await onSaved();
    onNext();
  });
  return (
    <form className="card steps-card" noValidate onSubmit={form.submit({ documentNumber })}>
      <StepTitle>{t('load.documentTitle', { name: child.firstName })}</StepTitle>
      {!form.errors.documentNumber && <ErrorAlert>{form.message}</ErrorAlert>}
      <TextField
        label={t('passengers.document')}
        help={t('load.documentHelp')}
        autoComplete="off"
        value={documentNumber}
        onChange={(event) => setDocumentNumber(event.target.value)}
        error={form.errors.documentNumber}
      />
      <StepFooter onBack={onBack} sending={form.sending} />
    </form>
  );
}

const accepted = (addresses: Address[]) => addresses.filter(({ status }) => status === 'ACCEPTED');

function AddressesStep({ family, onBack, onNext }: StepProps & { family: Family }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const { addresses } = family;
  // null: cerrado. 'new': agregar. Un domicilio: cambiarlo.
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [removing, setRemoving] = useState<Address>();
  const [tried, setTried] = useState(false);
  const destinations = useQuery({
    queryKey: [companyId, 'destinations', 'options'],
    queryFn: destinationsApi.options,
  });
  const ready = accepted(addresses).length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onNext();
    else setTried(true);
  };
  return (
    <>
      <form className="card steps-card" onSubmit={submit}>
        <StepTitle>{t('load.addressesTitle')}</StepTitle>
        {tried && !ready && <ErrorAlert>{t('load.addressMissing')}</ErrorAlert>}
        <p>{t('load.addressesHelp')}</p>
        <ul className="detail-list">
          {addresses.map((address) => (
            <li key={address.id}>
              <div>
                <strong>{address.shortName}</strong>
                <small>{address.addressLine}</small>
                {address.status === 'PENDING' && <small>{t('passengers.addressPending')}</small>}
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t('addresses.changeOf', { name: address.shortName })}
                  onClick={() => setEditing(address)}
                >
                  <FiEdit2 aria-hidden />
                  {t('addresses.change')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={t('addresses.removeOf', { name: address.shortName })}
                  onClick={() => setRemoving(address)}
                >
                  <FiTrash2 aria-hidden />
                  {t('addresses.remove')}
                </button>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary steps-add" onClick={() => setEditing('new')}>
          <FiPlus aria-hidden />
          {t(addresses.length === 0 ? 'addresses.add' : 'addresses.addOther')}
        </button>
        <StepFooter onBack={onBack} />
      </form>
      {editing && (
        <AddressForm
          familyId={family.id}
          address={editing === 'new' ? undefined : editing}
          near={addresses[0] ?? destinations.data?.data[0]}
          onClose={() => setEditing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t('addresses.removeQuestion', { name: removing.shortName })}
          confirm={t('addresses.remove')}
          onConfirm={async () => {
            await addressesApi.remove(removing.id);
            await queryClient.invalidateQueries({ queryKey: [companyId, 'passengers'] });
          }}
          onClose={() => setRemoving(undefined)}
        >
          {t('addresses.removeHelp')}
        </ConfirmDialog>
      )}
    </>
  );
}

type PlanProps = SavingStep & { addresses: Address[] };

function PlanStep(props: PlanProps) {
  const plan = useQuery({
    queryKey: [useCompany().id, 'passengers', 'load-plan', props.child.id],
    queryFn: () => passengersApi.weeklyPlan(props.child.id),
    // Sin copia guardada, para no editar un plan viejo.
    gcTime: 0,
  });
  if (plan.isPending) return <Loading />;
  if (plan.isError) return <LoadError error={plan.error} onRetry={() => void plan.refetch()} />;
  return <PlanForm plan={plan.data} {...props} />;
}

function PlanForm({ plan, child, addresses, onSaved, onBack, onNext }: PlanProps & { plan: Plan }) {
  const { t } = useTranslation();
  const options = accepted(addresses);
  const directions = (['OUTBOUND', 'RETURN'] as const).filter((direction) =>
    direction === 'OUTBOUND' ? child.ridesOutbound : child.ridesReturn,
  );
  const [days] = useState(() => daysOf(plan));
  const [draft, setDraft] = useState(() => {
    const saved = toDraft(plan, child.destination.id);
    // Con un solo domicilio no hay nada que elegir (UX-11).
    const only = plan.entries.length === 0 && options.length === 1 ? options[0]!.id : undefined;
    return only ? directions.reduce((week, direction) => everyDay(week, direction, only), saved) : saved;
  });
  const [same, setSame] = useState(() => isEveryDay(draft, directions));
  const entries = toEntries(draft, days, directions, same);
  const form = useForm(setWeeklyPlanRequestSchema, async (body) => {
    await passengersApi.setWeeklyPlan(child.id, body);
    await onSaved();
    onNext();
  });

  const errorOf = (weekday: number, direction: Direction) => {
    const position = entries.findIndex((one) => one.weekday === weekday && one.direction === direction);
    return form.errors[`entries.${position}.addressId`] && t('plan.chooseAddress');
  };
  const chooseSame = (next: boolean) => {
    setSame(next);
    // Para todos los días queda lo del lunes.
    if (next) setDraft(directions.reduce((week, one) => everyDay(week, one, week[cellKey(1, one)]?.addressId), draft));
  };
  const homes = options.map(({ id, shortName }) => (
    <option key={id} value={id}>
      {shortName}
    </option>
  ));

  return (
    <form className="card steps-card" noValidate onSubmit={form.submit({ entries })}>
      <StepTitle>{t('load.planTitle', { name: child.firstName })}</StepTitle>
      <ErrorAlert>{form.message ?? form.errors.entries}</ErrorAlert>
      <fieldset className="form-group">
        <legend className="form-label">{t('load.same')}</legend>
        <div className="check-row">
          {[true, false].map((value) => (
            <label key={String(value)} className="check">
              <input type="radio" name="same" checked={same === value} onChange={() => chooseSame(value)} />
              {t(value ? 'load.sameYes' : 'load.sameNo')}
            </label>
          ))}
        </div>
      </fieldset>
      {same ? (
        <div className="form-row">
          {directions.map((direction) => (
            <SelectField
              key={direction}
              label={t(`load.${direction}`)}
              value={draft[cellKey(1, direction)]?.addressId ?? ''}
              onChange={(event) => setDraft(everyDay(draft, direction, event.target.value))}
              error={errorOf(1, direction)}
            >
              <option value="" disabled>
                {t('plan.chooseAddress')}
              </option>
              {homes}
            </SelectField>
          ))}
        </div>
      ) : (
        <>
          <p>{t('load.gridHelp')}</p>
          {days.map((weekday) => (
            <fieldset key={weekday} className="plan-day">
              <legend>{t(`weekdays.${weekday}`)}</legend>
              <div className="form-row">
                {directions.map((direction) => {
                  const key = cellKey(weekday, direction);
                  const cell = draft[key];
                  return (
                    <SelectField
                      key={direction}
                      label={t(`load.${direction}`)}
                      value={cell?.addressId ?? ''}
                      onChange={({ target: { value } }) =>
                        setDraft({ ...draft, [key]: value ? { ...cell, addressId: value } : undefined })
                      }
                      help={cell?.destination && t('load.goesTo', { destination: cell.destination.name })}
                      error={errorOf(weekday, direction)}
                    >
                      <option value="">{t('plan.none')}</option>
                      {homes}
                    </SelectField>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </>
      )}
      <StepFooter onBack={onBack} sending={form.sending} />
    </form>
  );
}

function ReviewStep({
  passengers,
  addresses,
  onBack,
  onFinish,
}: {
  passengers: Passenger[];
  addresses: Address[];
  onBack?: () => void;
  onFinish(): Promise<void>;
}) {
  const { t } = useTranslation();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    setError(undefined);
    try {
      await onFinish();
    } catch (failure) {
      setError(messageOf(failure));
      setSending(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <StepTitle>{t('load.reviewTitle')}</StepTitle>
      <ErrorAlert>{error}</ErrorAlert>
      <div className="steps-review">
        {passengers.map((one) => (
          <Section key={one.id} title={fullName(one)}>
            <p>{t('load.documentIs', { document: one.documentNumber })}</p>
            <WeeklyPlan passenger={one} />
          </Section>
        ))}
        <Section title={t('passengers.addresses')}>
          <ul className="detail-list">
            {accepted(addresses).map(({ id, shortName, addressLine }) => (
              <li key={id}>
                <div>
                  <strong>{shortName}</strong>
                  <small>{addressLine}</small>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <StepFooter onBack={onBack} sending={sending} next={t('load.confirm')} />
    </form>
  );
}
