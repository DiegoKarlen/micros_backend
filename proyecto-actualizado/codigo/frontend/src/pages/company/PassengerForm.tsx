import {
  createPassengerRequestSchema,
  updatePassengerRequestSchema,
  type CreatePassengerResponse,
  type Passenger,
} from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiPlus } from 'react-icons/fi';
import { Link } from 'react-router';
import { toast } from 'react-toastify';
import { destinationsApi } from '../../api/destinations';
import { passengersApi } from '../../api/passengers';
import { ErrorAlert } from '../../components/Feedback';
import { SelectField, TextField } from '../../components/Field';
import { InvitationLink } from '../../components/Invitation';
import { FormFooter, Modal } from '../../components/Modal';
import { fullName } from '../../lib/format';
import { useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';
import { DestinationForm } from './Destinations';

/** Lo que comparten el alta y la edición: nombre, destino y si viaja ida y vuelta (E-04). */
function usePassengerFields(passenger?: Passenger) {
  const { t } = useTranslation();
  const companyId = useCompany().id;
  const [firstName, setFirstName] = useState(passenger?.firstName ?? '');
  const [lastName, setLastName] = useState(passenger?.lastName ?? '');
  const [chosen, setChosen] = useState<{ id: string; name: string } | undefined>(passenger?.destination);
  const [ridesOutbound, setRidesOutbound] = useState(passenger?.ridesOutbound ?? true);
  const [ridesReturn, setRidesReturn] = useState(passenger?.ridesReturn ?? true);
  const [adding, setAdding] = useState(false);
  const destinations = useQuery({
    queryKey: [companyId, 'destinations', 'options'],
    queryFn: destinationsApi.options,
  });
  const options: { id: string; name: string }[] = [...(destinations.data?.data ?? [])];
  // El elegido se muestra aunque esté desactivado o la lista no haya llegado.
  if (chosen && !options.some(({ id }) => id === chosen.id)) options.unshift(chosen);
  // Si hay uno solo, ya viene elegido (UX-11).
  const destinationId = chosen?.id ?? (options.length === 1 ? options[0]!.id : undefined);

  return {
    values: { firstName, lastName, destinationId, ridesOutbound, ridesReturn },
    /** Agrega un destino sin perder lo cargado. Va afuera del formulario: es otro diálogo. */
    dialog: adding && (
      <DestinationForm
        destination={undefined}
        near={destinations.data?.data[0]}
        queryKey={[companyId, 'destinations']}
        onSaved={setChosen}
        onClose={() => setAdding(false)}
      />
    ),
    fields: (errors: Record<string, string>) => (
      <>
        <div className="form-row">
          <TextField
            label={t('passengers.firstName')}
            autoComplete="off"
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            error={errors.firstName}
          />
          <TextField
            label={t('passengers.lastName')}
            autoComplete="off"
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            error={errors.lastName}
          />
        </div>
        <SelectField
          label={t('passengers.whichDestination')}
          value={destinationId ?? ''}
          onChange={(event) => setChosen(options.find(({ id }) => id === event.target.value))}
          error={errors.destinationId ?? (destinations.isError ? t('passengers.destinationsFailed') : undefined)}
        >
          <option value="" disabled>
            {t('passengers.chooseDestination')}
          </option>
          {options.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
        <button type="button" className="btn btn-ghost btn-sm field-action" onClick={() => setAdding(true)}>
          <FiPlus aria-hidden />
          {t('passengers.otherDestination')}
        </button>
        <fieldset className="form-group">
          <legend className="form-label">{t('passengers.rides')}</legend>
          <div className="check-row">
            <label className="check">
              <input
                type="checkbox"
                checked={ridesOutbound}
                onChange={(event) => setRidesOutbound(event.target.checked)}
              />
              {t('passengers.ridesOutbound')}
            </label>
            <label className="check">
              <input type="checkbox" checked={ridesReturn} onChange={(event) => setRidesReturn(event.target.checked)} />
              {t('passengers.ridesReturn')}
            </label>
          </div>
          {errors.ridesOutbound && (
            <p className="form-error" role="alert">
              {errors.ridesOutbound}
            </p>
          )}
        </fieldset>
      </>
    ),
  };
}

/** Sumar un pasajero (E-04). Un hermano no pide responsable: es la misma familia (E-06). */
export function NewPassenger({ sibling, onClose }: { sibling?: Passenger; onClose(): void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const { values, fields, dialog } = usePassengerFields();
  const [name, setName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [created, setCreated] = useState<CreatePassengerResponse>();
  const form = useForm(createPassengerRequestSchema, async (body) => {
    setCreated(await passengersApi.create(body));
    await queryClient.invalidateQueries({ queryKey });
  });

  if (created) {
    const { passenger, invitation } = created;
    return (
      <Modal title={t('passengers.createdTitle', { name: passenger.firstName })} small onClose={onClose}>
        <div className="modal-body">
          <p>
            {invitation
              ? t('passengers.createdInvite', { name: passenger.firstName, guardian: invitation.invitation.name })
              : t('passengers.createdFamily', { name: passenger.firstName })}
          </p>
          {invitation && <InvitationLink sent={invitation} />}
          <Link className="btn btn-ghost btn-block" to={`/passengers/${passenger.id}`} onClick={onClose}>
            {t('passengers.open')}
          </Link>
        </div>
      </Modal>
    );
  }

  const family = sibling ? { familyId: sibling.familyId } : { guardian: { name, mobilePhone } };
  return (
    <>
      <Modal
        title={sibling ? t('passengers.addSiblingOf', { name: fullName(sibling) }) : t('passengers.add')}
        onClose={onClose}
      >
        <form noValidate onSubmit={form.submit({ ...values, ...family })}>
          <div className="modal-body">
            <ErrorAlert>{form.message}</ErrorAlert>
            {fields(form.errors)}
            {sibling ? (
              <p className="form-help">{t('passengers.siblingHelp')}</p>
            ) : (
              <>
                <h3 className="form-section">{t('passengers.guardian')}</h3>
                <div className="form-row">
                  <TextField
                    label={t('passengers.guardianName')}
                    autoComplete="off"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    error={form.errors['guardian.name']}
                  />
                  <TextField
                    label={t('passengers.guardianPhone')}
                    help={t('invitations.phoneHelp')}
                    type="tel"
                    autoComplete="off"
                    value={mobilePhone}
                    onChange={(event) => setMobilePhone(event.target.value)}
                    error={form.errors['guardian.mobilePhone']}
                  />
                </div>
                <p className="form-help">{t('passengers.familyLoads')}</p>
              </>
            )}
          </div>
          <FormFooter sending={form.sending} onClose={onClose} submit={t('passengers.create')} />
        </form>
      </Modal>
      {dialog}
    </>
  );
}

export function EditPassenger({ passenger, onClose }: { passenger: Passenger; onClose(): void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const { values, fields, dialog } = usePassengerFields(passenger);
  const form = useForm(updatePassengerRequestSchema, async (body) => {
    const saved = await passengersApi.update(passenger.id, body);
    toast.success(t('passengers.updated', { name: fullName(saved) }));
    onClose();
    await queryClient.invalidateQueries({ queryKey });
  });
  return (
    <>
      <Modal title={t('passengers.edit')} onClose={onClose}>
        <form noValidate onSubmit={form.submit(values)}>
          <div className="modal-body">
            <ErrorAlert>{form.message}</ErrorAlert>
            {fields(form.errors)}
          </div>
          <FormFooter sending={form.sending} onClose={onClose} />
        </form>
      </Modal>
      {dialog}
    </>
  );
}
