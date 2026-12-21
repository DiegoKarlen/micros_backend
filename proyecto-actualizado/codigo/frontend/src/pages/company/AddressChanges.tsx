import type { AddressChange } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiArrowLeft, FiCheck, FiCheckCircle } from 'react-icons/fi';
import { Link } from 'react-router';
import { toast } from 'react-toastify';
import { addressesApi } from '../../api/families';
import { EmptyState, Loading, LoadError } from '../../components/Feedback';
import { Map } from '../../components/map/Map';
import { ConfirmDialog } from '../../components/Modal';
import { Section } from '../../components/Section';
import { fullName, shortDate } from '../../lib/format';
import { messageOf } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/** Los domicilios que una familia agregó o cambió y esperan a la empresa (E-14, RN-23). */
export function AddressChanges() {
  const { t } = useTranslation();
  const changes = useQuery({
    queryKey: [useCompany().id, 'passengers', 'address-changes'],
    queryFn: addressesApi.changes,
  });
  const content = () => {
    if (changes.isPending) return <Loading />;
    if (changes.isError) return <LoadError error={changes.error} onRetry={() => void changes.refetch()} />;
    if (changes.data.total === 0) {
      return (
        <EmptyState icon={<FiCheckCircle />} title={t('changes.emptyTitle')}>
          <p>{t('changes.empty')}</p>
        </EmptyState>
      );
    }
    return (
      <div className="detail-grid">
        {changes.data.data.map((change) => (
          <Change key={change.id} change={change} />
        ))}
      </div>
    );
  };
  return (
    <>
      <Link className="btn btn-ghost btn-sm back-link" to="/passengers">
        <FiArrowLeft aria-hidden />
        {t('passengers.title')}
      </Link>
      <header className="page-header">
        <h1>{t('changes.title')}</h1>
      </header>
      {content()}
    </>
  );
}

function Change({ change }: { change: AddressChange }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const [accepting, setAccepting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const { current, requested } = change;
  const names = { family: change.family.name, name: change.shortName };

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const accept = async () => {
    setAccepting(true);
    try {
      await addressesApi.accept(change.id);
      toast.success(t('changes.accepted', names));
    } catch (error) {
      toast.error(messageOf(error));
    }
    // También si falló: la familia pudo haber pedido otra cosa mientras tanto.
    await refresh();
    setAccepting(false);
  };

  return (
    <Section title={t(current ? 'changes.changed' : 'changes.added', names)}>
      <Map
        label={t('changes.map', names)}
        pins={[
          ...(current ? [{ id: 'current', label: t('changes.before'), lat: current.lat, lng: current.lng }] : []),
          { id: 'requested', label: t('changes.new'), lat: requested.lat, lng: requested.lng },
        ]}
      />
      <dl className="plan changes-data">
        {current && (
          <div>
            <dt>{t('changes.before')}</dt>
            <dd>{current.addressLine}</dd>
          </div>
        )}
        <div>
          <dt>{t('changes.new')}</dt>
          <dd>{requested.addressLine}</dd>
        </div>
      </dl>
      <p className="form-help">
        {t('changes.requestedBy', { name: fullName(change.requestedBy), date: shortDate(change.createdAt) })}
      </p>
      <p className="form-help">{t(current ? 'changes.help' : 'changes.helpNew')}</p>
      <div className="detail-actions">
        <button type="button" className="btn btn-primary" onClick={accept} disabled={accepting}>
          <FiCheck aria-hidden />
          {t(current ? 'changes.accept' : 'changes.acceptNew')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setRejecting(true)} disabled={accepting}>
          {t('changes.reject')}
        </button>
      </div>
      {rejecting && (
        <ConfirmDialog
          title={t('changes.rejectQuestion', names)}
          confirm={t('changes.reject')}
          onConfirm={async () => {
            await addressesApi.reject(change.id);
            toast.success(t('changes.rejected', names));
            await refresh();
          }}
          onClose={() => setRejecting(false)}
        >
          {t(current ? 'changes.rejectHelp' : 'changes.rejectHelpNew')}
        </ConfirmDialog>
      )}
    </Section>
  );
}
