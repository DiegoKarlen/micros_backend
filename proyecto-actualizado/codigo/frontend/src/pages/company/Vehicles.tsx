import { createVehicleRequestSchema, type Vehicle } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiPlus } from 'react-icons/fi';
import { MdOutlineAirportShuttle } from 'react-icons/md';
import { toast } from 'react-toastify';
import { driversApi, vehiclesApi } from '../../api/fleet';
import { EmptyState, ErrorAlert } from '../../components/Feedback';
import { SelectField, TextField } from '../../components/Field';
import { ActiveFilter, DataTable, RowActions } from '../../components/List';
import { FormFooter, Modal } from '../../components/Modal';
import { fullName } from '../../lib/format';
import { useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/** Las camionetas de la empresa (E-03). */
export function Vehicles() {
  const { t } = useTranslation();
  const queryKey = [useCompany().id, 'vehicles'];
  const [active, setActive] = useState(true);
  const [page, setPage] = useState(1);
  // null: cerrado. 'new': agregar. Una camioneta: editarla.
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);
  const vehicles = useQuery({
    queryKey: [...queryKey, active, page],
    queryFn: () => vehiclesApi.list({ active, page }),
  });
  const add = (
    <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
      <FiPlus aria-hidden />
      {t('vehicles.add')}
    </button>
  );
  // Sin ninguna, el botón va en el medio, con la explicación: una sola acción principal (UX-01).
  // Mientras carga no se muestra arriba, para que no cambie de lugar justo cuando lo van a tocar.
  const none = active && (vehicles.isPending || vehicles.data?.total === 0);

  return (
    <>
      <header className="page-header">
        <h1>{t('vehicles.title')}</h1>
        {!none && add}
      </header>
      <div className="list-toolbar">
        <ActiveFilter
          active={active}
          inactiveLabel={t('vehicles.inactive')}
          onChange={(next) => {
            setActive(next);
            setPage(1);
          }}
        />
      </div>
      <DataTable
        label={t('vehicles.title')}
        query={vehicles}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState
            icon={<MdOutlineAirportShuttle />}
            title={active ? t('vehicles.emptyTitle') : t('vehicles.emptyInactive')}
          >
            {active && (
              <>
                <p>{t('vehicles.empty')}</p>
                {add}
              </>
            )}
          </EmptyState>
        }
        columns={[
          { title: t('vehicles.plate'), cell: (vehicle) => <strong>{vehicle.licensePlate}</strong> },
          { title: t('vehicles.seatsShort'), cell: (vehicle) => vehicle.seats },
          {
            title: t('vehicles.driver'),
            cell: ({ regularDriver }) => (regularDriver ? fullName(regularDriver) : t('vehicles.noDriver')),
          },
          {
            title: t('common.actions'),
            actions: true,
            cell: (vehicle) => (
              <RowActions
                name={vehicle.licensePlate}
                active={vehicle.active}
                queryKey={queryKey}
                onEdit={() => setEditing(vehicle)}
                setActive={(next) => vehiclesApi.setActive(vehicle.id, next)}
                texts={{
                  question: t('vehicles.deactivateQuestion', { plate: vehicle.licensePlate }),
                  help: t('vehicles.deactivateHelp'),
                  deactivated: t('vehicles.deactivated', { plate: vehicle.licensePlate }),
                  activated: t('vehicles.activated', { plate: vehicle.licensePlate }),
                }}
              />
            ),
          },
        ]}
      />
      {editing && (
        <VehicleForm
          vehicle={editing === 'new' ? undefined : editing}
          queryKey={queryKey}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

export function VehicleForm({
  vehicle,
  queryKey,
  onSaved,
  onClose,
}: {
  vehicle: Vehicle | undefined;
  queryKey: string[];
  onSaved?(vehicle: Vehicle): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const drivers = useQuery({ queryKey: [companyId, 'drivers'], queryFn: driversApi.list });
  const [licensePlate, setLicensePlate] = useState(vehicle?.licensePlate ?? '');
  const [seats, setSeats] = useState(vehicle?.seats.toString() ?? '');
  const [driverId, setDriverId] = useState(vehicle?.regularDriver?.id ?? '');
  const form = useForm(createVehicleRequestSchema, async (body) => {
    const saved = await (vehicle ? vehiclesApi.update(vehicle.id, body) : vehiclesApi.create(body));
    toast.success(t(vehicle ? 'vehicles.updated' : 'vehicles.created', { plate: saved.licensePlate }));
    onSaved?.(saved);
    onClose();
    await queryClient.invalidateQueries({ queryKey });
  });
  const options = (drivers.data?.data ?? []).map((driver) => ({ id: driver.userId, name: fullName(driver) }));
  // El de la camioneta se muestra aunque la lista no haya llegado.
  const current = vehicle?.regularDriver;
  if (current && !options.some((driver) => driver.id === current.id)) {
    options.unshift({ id: current.id, name: fullName(current) });
  }

  return (
    <Modal title={vehicle ? t('vehicles.edit') : t('vehicles.add')} onClose={onClose}>
      <form
        noValidate
        onSubmit={form.submit({
          licensePlate,
          seats: seats.trim() === '' ? undefined : Number(seats),
          regularDriverId: driverId || null,
        })}
      >
        <div className="modal-body">
          <ErrorAlert>{form.message}</ErrorAlert>
          <div className="form-row">
            <TextField
              label={t('vehicles.plate')}
              placeholder={t('vehicles.plateExample')}
              autoComplete="off"
              value={licensePlate}
              onChange={(event) => setLicensePlate(event.target.value)}
              error={form.errors.licensePlate}
            />
            <TextField
              label={t('vehicles.seats')}
              inputMode="numeric"
              autoComplete="off"
              value={seats}
              onChange={(event) => setSeats(event.target.value)}
              error={form.errors.seats}
            />
          </div>
          <SelectField
            label={t('vehicles.driver')}
            help={t('vehicles.driverHelp')}
            value={driverId}
            onChange={(event) => setDriverId(event.target.value)}
            error={form.errors.regularDriverId ?? (drivers.isError ? t('vehicles.driversFailed') : undefined)}
          >
            <option value="">{t('vehicles.noDriver')}</option>
            {options.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}
