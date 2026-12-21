import { createAddressRequestSchema, type Address } from '@micros/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Point } from '../api/destinations';
import { addressesApi, familiesApi } from '../api/families';
import { useForm } from '../lib/use-form';
import { useCompany } from '../session/session';
import { ErrorAlert } from './Feedback';
import { TextField } from './Field';
import { FormFooter, Modal } from './Modal';
import { PlacePicker } from './PlacePicker';

/** Agregar o cambiar un domicilio de la familia. Lo que hace la empresa vale en el momento (E-13, D-47). */
export function AddressForm({
  familyId,
  address,
  near,
  onClose,
}: {
  familyId: string;
  address: Address | undefined;
  near: Point | undefined;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const [shortName, setShortName] = useState(address?.shortName ?? '');
  const [addressLine, setAddressLine] = useState(address?.addressLine ?? '');
  const [point, setPoint] = useState<Point | undefined>(address && { lat: address.lat, lng: address.lng });
  const form = useForm(createAddressRequestSchema, async ({ shortName: name, ...location }) => {
    if (address) {
      const moved =
        location.addressLine !== address.addressLine || location.lat !== address.lat || location.lng !== address.lng;
      // La ubicación va solo si cambió: mandarla cierra el cambio que la familia tenga pendiente (D-47).
      await addressesApi.update(address.id, { shortName: name, ...(moved && { location }) });
    } else {
      await familiesApi.addAddress(familyId, { shortName: name, ...location });
    }
    await queryClient.invalidateQueries({ queryKey });
    onClose();
  });

  return (
    <Modal title={t(address ? 'addresses.edit' : 'addresses.add')} onClose={onClose}>
      <form noValidate onSubmit={form.submit({ shortName, addressLine, ...point })}>
        <div className="modal-body">
          <ErrorAlert>{form.message}</ErrorAlert>
          <PlacePicker
            label={t('addresses.search')}
            mapLabel={t('addresses.map')}
            point={point}
            near={near}
            error={form.errors.lat}
            onPlace={(place) => setAddressLine(place.addressLine)}
            onPoint={setPoint}
          />
          <div className="form-row">
            <TextField
              label={t('addresses.addressLine')}
              autoComplete="off"
              value={addressLine}
              onChange={(event) => setAddressLine(event.target.value)}
              error={form.errors.addressLine}
            />
            <TextField
              label={t('addresses.shortName')}
              help={t('addresses.shortNameHelp')}
              autoComplete="off"
              value={shortName}
              onChange={(event) => setShortName(event.target.value)}
              error={form.errors.shortName}
            />
          </div>
        </div>
        <FormFooter sending={form.sending} onClose={onClose} />
      </form>
    </Modal>
  );
}
