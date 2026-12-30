import type { Invitation, InvitationStatus } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiSend } from 'react-icons/fi';
import { Link } from 'react-router';
import { toast } from 'react-toastify';
import { invitationsApi } from '../../api/passengers';
import { EmptyState } from '../../components/Feedback';
import { ResendInvitationDialog } from '../../components/Invitation';
import { DataTable } from '../../components/List';
import { ConfirmDialog } from '../../components/Modal';
import { fullName, shortDate } from '../../lib/format';
import { useCompany } from '../../session/session';

const STATUSES: InvitationStatus[] = ['PENDING', 'ACCEPTED', 'EXPIRED', 'CANCELED'];

/** Las invitaciones de la empresa, por estado: a quién, para qué y cuándo (E-08, D-46). */
export function Invitations() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'invitations'];
  const [status, setStatus] = useState<InvitationStatus>('PENDING');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ kind: 'resend' | 'cancel'; invitation: Invitation }>();
  const invitations = useQuery({
    queryKey: [...queryKey, status, page],
    queryFn: () => invitationsApi.list({ status, page }),
  });
  // Solo una pendiente o una vencida tiene algo para hacer (E-08).
  const withActions = status === 'PENDING' || status === 'EXPIRED';
  // La vigencia es un parámetro: la dice la API, nunca la web (RN-02).
  const validDays = invitations.data?.validDays;
  const close = () => setDialog(undefined);

  return (
    <>
      <header className="page-header">
        <h1>{t('invitations.title')}</h1>
      </header>
      <div className="list-toolbar">
        <div className="filters filters-wrap" role="group" aria-label={t('common.show')}>
          {STATUSES.map((value) => (
            <button
              key={value}
              type="button"
              className={`btn btn-sm ${status === value ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
            >
              {t(`invitations.filter.${value}`)}
            </button>
          ))}
        </div>
      </div>
      <DataTable
        label={t('invitations.title')}
        query={invitations}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState icon={<FiSend />} title={t(`invitations.emptyTitle.${status}`)}>
            <p>{t(`invitations.empty.${status}`)}</p>
            {status === 'PENDING' && (
              <Link to="/passengers" className="btn btn-primary">
                {t('invitations.goToPassengers')}
              </Link>
            )}
          </EmptyState>
        }
        columns={[
          {
            title: t('invitations.who'),
            cell: (invitation) => (
              <div>
                <strong>{invitation.name}</strong>
                <small className="cell-detail">{invitation.mobilePhone}</small>
              </div>
            ),
          },
          { title: t('invitations.as'), cell: (invitation) => <Role invitation={invitation} /> },
          { title: t('invitations.when'), cell: (invitation) => <When invitation={invitation} /> },
          { title: t('invitations.invitedBy'), cell: (invitation) => fullName(invitation.invitedBy) },
          ...(withActions
            ? [
                {
                  title: t('common.actions'),
                  actions: true,
                  cell: (invitation: Invitation) => (
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={t('invitations.resendTo', { name: invitation.name })}
                        onClick={() => setDialog({ kind: 'resend', invitation })}
                      >
                        {t('invitations.resendShort')}
                      </button>
                      {invitation.status === 'PENDING' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label={t('invitations.cancelOf', { name: invitation.name })}
                          onClick={() => setDialog({ kind: 'cancel', invitation })}
                        >
                          {t('common.cancel')}
                        </button>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {withActions && (
        <p className="form-help">
          {validDays === undefined
            ? t('invitations.resendNote')
            : t('invitations.resendNoteDays', { count: validDays })}
        </p>
      )}

      {dialog?.kind === 'resend' && (
        <ResendInvitationDialog
          invitation={dialog.invitation}
          title={t('invitations.resendTitle', { name: dialog.invitation.name })}
          onClose={close}
        />
      )}
      {dialog?.kind === 'cancel' && (
        <ConfirmDialog
          title={t('invitations.cancelQuestion', { name: dialog.invitation.name })}
          confirm={t('invitations.cancelConfirm')}
          onConfirm={async () => {
            await invitationsApi.cancel(dialog.invitation.id);
            toast.success(t('invitations.canceled'));
            await Promise.all(
              [queryKey, [queryKey[0], 'passengers']].map((key) => queryClient.invalidateQueries({ queryKey: key })),
            );
          }}
          onClose={close}
        >
          {t('invitations.cancelHelp')}
        </ConfirmDialog>
      )}
    </>
  );
}

/** «Conductor», o «Familia de Tomás» si la invitación es para un pasajero. */
function Role({ invitation: { role, passenger } }: { invitation: Invitation }) {
  const { t } = useTranslation();
  return passenger ? t('invitations.familyOf', { name: passenger.firstName }) : t(`company.roles.${role}`);
}

/** Cuándo se mandó y en qué quedó: cuándo vence, cuándo la aceptaron, venció o se canceló. */
function When({ invitation }: { invitation: Invitation }) {
  const { t } = useTranslation();
  const { status, createdAt, expiresAt, usedAt, canceledAt } = invitation;
  const end = { PENDING: expiresAt, ACCEPTED: usedAt, EXPIRED: expiresAt, CANCELED: canceledAt }[status];
  return (
    <div>
      {t('invitations.sent', { date: shortDate(createdAt) })}
      <small className="cell-detail">{t(`invitations.since.${status}`, { date: end ? shortDate(end) : '' })}</small>
    </div>
  );
}
