import { createDestinationRequestSchema, type Destination } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiMapPin, FiPlus, FiSearch } from 'react-icons/fi';
import { toast } from 'react-toastify';
import { destinationsApi, type Point } from '../../api/destinations';
import { EmptyState, ErrorAlert } from '../../components/Feedback';
import { TextField } from '../../components/Field';
import { ActiveFilter, DataTable, RowActions } from '../../components/List';
import { Map } from '../../components/map/Map';
import { FormFooter, Modal } from '../../components/Modal';
import { PlaceSearch } from '../../components/PlaceSearch';
import { useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';

const WAIT_MS = 300;

/** Las escuelas y los clubes de la empresa (R-14). */
export function Destinations() {
  const { t } = useTranslation();
  const queryKey = [useCompany().id, 'destinations'];
  const [active, setActive] = useState(true);
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  // null: cerrado. 'new': agregar. Un destino: editarlo.
  const [editing, setEditing] = useState<Destination | 'new' | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const destinations = useQuery({
    queryKey: [...queryKey, active, search, page],
    queryFn: () => destinationsApi.list({ search, active, page }),
  });
  const add = (
    <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
      <FiPlus aria-hidden />
      {t('destinations.add')}
    </button>
  );
  // Sin ninguno, el botón va en el medio, con la explicación: una sola acción principal (UX-01).
  // Mientras carga no se muestra arriba, para que no cambie de lugar justo cuando lo van a tocar.
  const none = active && !search && (destinations.isPending || destinations.data?.total === 0);
  const emptyTitle = () => {
    if (search) return t('destinations.noResults');
    return active ? t('destinations.emptyTitle') : t('destinations.emptyInactive');
  };

  return (
    <>
      <header className="page-header">
        <h1>{t('destinations.title')}</h1>
        {!none && add}
      </header>
      <div className="list-toolbar">
        <div className="search-bar">
          <FiSearch aria-hidden />
          <input
            type="search"
            aria-label={t('destinations.search')}
            placeholder={t('destinations.search')}
            maxLength={120}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <ActiveFilter
          active={active}
          inactiveLabel={t('destinations.inactive')}
          onChange={(next) => {
            setActive(next);
            setPage(1);
          }}
        />
      </div>
      <DataTable
        label={t('destinations.title')}
        query={destinations}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState icon={<FiMapPin />} title={emptyTitle()}>
            {none && (
              <>
                <p>{t('destinations.empty')}</p>
                {add}
              </>
            )}
          </EmptyState>
        }
        columns={[
          { title: t('destinations.name'), cell: (destination) => <strong>{destination.name}</strong> },
          { title: t('destinations.address'), cell: (destination) => destination.addressLine },
          {
            title: t('common.actions'),
            actions: true,
            cell: (destination) => (
              <RowActions
                name={destination.name}
                active={destination.active}
                queryKey={queryKey}
                onEdit={() => setEditing(destination)}
                setActive={(next) => destinationsApi.setActive(destination.id, next)}
                texts={{
                  question: t('destinations.deactivateQuestion', { name: destination.name }),
                  help: t('destinations.deactivateHelp'),
                  deactivated: t('destinations.deactivated', { name: destination.name }),
                  activated: t('destinations.activated', { name: destination.name }),
                }}
              />
            ),
          },
        ]}
      />
      {editing && (
        <DestinationForm
          destination={editing === 'new' ? undefined : editing}
          near={destinations.data?.data[0]}
          queryKey={queryKey}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

export function DestinationForm({
  destination,
  near,
  queryKey,
  onSaved,
  onClose,
}: {
  destination: Destination | undefined;
  /** Otro destino de la empresa: se busca primero por esa zona. */
  near: Point | undefined;
  queryKey: string[];
  onSaved?(destination: Destination): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState(destination?.name ?? '');
  const [addressLine, setAddressLine] = useState(destination?.addressLine ?? '');
  const [point, setPoint] = useState<Point | undefined>(destination && { lat: destination.lat, lng: destination.lng });
  const form = useForm(createDestinationRequestSchema, async (body) => {
    const saved = await (destination ? destinationsApi.update(destination.id, body) : destinationsApi.create(body));
    toast.success(t(destination ? 'destinations.updated' : 'destinations.created', { name: saved.name }));
    onSaved?.(saved);
    onClose();
    await queryClient.invalidateQueries({ queryKey });
  });
  const around = point ?? near;

  return (
    <Modal title={destination ? t('destinations.edit') : t('destinations.add')} onClose={onClose}>
      <form noValidate onSubmit={form.submit({ name, addressLine, ...point })}>
        <div className="modal-body">
          <ErrorAlert>{form.message}</ErrorAlert>
          <PlaceSearch
            near={around && { lat: around.lat, lng: around.lng }}
            onPick={(place) => {
              // Al corregir el lugar de un destino, su nombre no cambia.
              if (!destination) setName(place.name);
              setAddressLine(place.addressLine);
              setPoint({ lat: place.lat, lng: place.lng });
            }}
          />
          <Map label={t('destinations.map')} point={point} near={near} onPick={setPoint} />
          {form.errors.lat && (
            <p className="form-error" role="alert">
              {form.errors.lat}
            </p>
          )}
          <p className="form-help map-help">{t('destinations.mapHelp')}</p>
          <div className="form-row">
            <TextField
              label={t('destinations.name')}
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
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}
