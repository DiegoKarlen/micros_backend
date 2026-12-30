import type { FamilyMember, Invitation, PassengerDetail as Detail } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FiArrowLeft,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiEdit2,
  FiHome,
  FiSend,
  FiUserPlus,
  FiUserX,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router';
import { toast } from 'react-toastify';
import { invitationsApi, passengersApi } from '../../api/passengers';
import { Loading, LoadError } from '../../components/Feedback';
import { InviteDialog, isOpen, ResendDialog } from '../../components/Invitation';
import { Map } from '../../components/map/Map';
import { ConfirmDialog } from '../../components/Modal';
import { PassengerStatusBadge, Rides } from '../../components/Passenger';
import { datesText, DatesDialog } from '../../components/RouteDialogs';
import { Section } from '../../components/Section';
import { WeeklyPlan } from '../../components/WeeklyPlan';
import { fullName, shortDate } from '../../lib/format';
import { messageOf } from '../../lib/use-form';
import { useCompany } from '../../session/session';
import { EditPassenger, NewPassenger } from './PassengerForm';

/** La ficha de un pasajero (E-15). */
export function PassengerDetail() {
  const { t } = useTranslation();
  const { id } = useParams() as { id: string };
  const companyId = useCompany().id;
  const passenger = useQuery({
    queryKey: [companyId, 'passengers', 'detail', id],
    queryFn: () => passengersApi.get(id),
  });
  const content = () => {
    if (passenger.isPending) return <Loading />;
    if (passenger.isError) return <LoadError error={passenger.error} onRetry={() => void passenger.refetch()} />;
    return <Record passenger={passenger.data} />;
  };
  return (
    <>
      <Link className="btn btn-ghost btn-sm back-link" to="/passengers">
        <FiArrowLeft aria-hidden />
        {t('passengers.title')}
      </Link>
      {content()}
    </>
  );
}

type Dialog =
  | { kind: 'edit' | 'sibling' | 'invite' | 'deactivate' }
  | { kind: 'resend'; invitation?: Invitation }
  | { kind: 'cancel'; invitation: Invitation }
  | { kind: 'remove'; member: FamilyMember };

function Record({ passenger }: { passenger: Detail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = [useCompany().id, 'passengers'];
  const [dialog, setDialog] = useState<Dialog>();
  const [activating, setActivating] = useState(false);
  const close = () => setDialog(undefined);
  const active = passenger.status !== 'INACTIVE';
  const { invitations = [] } = passenger;

  /** Hace algo, lo dice y refresca la ficha y la lista. */
  const run = async (action: Promise<unknown>, done: string) => {
    await action;
    toast.success(done);
    await queryClient.invalidateQueries({ queryKey });
  };
  const activate = async () => {
    setActivating(true);
    const done = t('passengers.activated', { name: passenger.firstName });
    await run(passengersApi.activate(passenger.id), done).catch((error: unknown) => toast.error(messageOf(error)));
    setActivating(false);
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1>{fullName(passenger)}</h1>
          <div className="page-subtitle">
            <PassengerStatusBadge status={passenger.status} />
            <span>{passenger.destination.name}</span>
            <span>
              <Rides passenger={passenger} />
            </span>
          </div>
        </div>
        <div className="row-actions">
          <Link className="btn btn-ghost" to={`/change-log?passengerId=${passenger.id}`}>
            <FiClock aria-hidden />
            {t('changeLog.open')}
          </Link>
          {active ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'edit' })}>
              <FiEdit2 aria-hidden />
              {t('common.edit')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={activate} disabled={activating}>
              <FiCheckCircle aria-hidden />
              {t('passengers.activate')}
            </button>
          )}
        </div>
      </header>

      {passenger.status === 'WAITING_FOR_FAMILY' && (
        <div className="alert alert-warning notice">
          <p>{t('passengers.waitingHelp')}</p>
          <div className="row-actions">
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'resend' })}>
              <FiSend aria-hidden />
              {t('invitations.resend')}
            </button>
            <Link className="btn btn-secondary" to={`/passengers/${passenger.id}/details`}>
              {t('load.open')}
            </Link>
          </div>
        </div>
      )}
      {passenger.deactivatedAt && (
        <div className="alert alert-warning notice">
          <p>{t('passengers.inactiveHelp', { date: shortDate(passenger.deactivatedAt) })}</p>
        </div>
      )}

      <div className="detail-grid">
        <Section title={t('passengers.document')}>
          <p>{passenger.documentNumber ?? t('passengers.noDocument')}</p>
        </Section>
        <Section title={t('plan.title')}>
          <WeeklyPlan passenger={passenger} />
        </Section>
        <Addresses addresses={passenger.addresses ?? []} />
        <PassengerRoutes passenger={passenger} />
        <Section
          title={t('passengers.family')}
          action={
            active && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog({ kind: 'invite' })}>
                <FiUserPlus aria-hidden />
                {t('invitations.inviteOther')}
              </button>
            )
          }
        >
          <Family
            members={passenger.familyMembers ?? []}
            onRemove={active ? (member) => setDialog({ kind: 'remove', member }) : undefined}
          />
        </Section>
        {invitations.length > 0 && (
          <Section title={t('invitations.title')}>
            <ul className="detail-list">
              {invitations.map((invitation) => (
                <li key={invitation.id}>
                  <div>
                    <strong>{invitation.name}</strong>
                    <small>
                      {t(`company.roles.${invitation.role}`)} · {invitation.mobilePhone}
                    </small>
                    <small>
                      {t(`invitations.status.${invitation.status}`, { date: shortDate(invitation.expiresAt) })}
                    </small>
                  </div>
                  {active && isOpen(invitation) && (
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
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>

      {active && (
        <footer className="detail-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'sibling' })}>
            <FiUserPlus aria-hidden />
            {t('passengers.addSibling')}
          </button>
          {passenger.status === 'READY' && (
            <Link className="btn btn-secondary" to={`/passengers/${passenger.id}/details`}>
              <FiHome aria-hidden />
              {t('load.change')}
            </Link>
          )}
          <button type="button" className="btn btn-outline-danger" onClick={() => setDialog({ kind: 'deactivate' })}>
            <FiUserX aria-hidden />
            {t('passengers.deactivate')}
          </button>
        </footer>
      )}

      {dialog?.kind === 'edit' && <EditPassenger passenger={passenger} onClose={close} />}
      {dialog?.kind === 'sibling' && <NewPassenger sibling={passenger} onClose={close} />}
      {dialog?.kind === 'invite' && (
        <InviteDialog
          title={t('invitations.inviteTitle', { name: passenger.firstName })}
          roles={['GUARDIAN', 'AUTHORIZED']}
          passenger={passenger}
          onClose={close}
        />
      )}
      {dialog?.kind === 'resend' && (
        <ResendDialog passenger={passenger} invitation={dialog.invitation} onClose={close} />
      )}
      {dialog?.kind === 'deactivate' && (
        <ConfirmDialog
          title={t('passengers.deactivateQuestion', { name: passenger.firstName })}
          confirm={t('passengers.deactivate')}
          onConfirm={() =>
            run(passengersApi.deactivate(passenger.id), t('passengers.deactivated', { name: passenger.firstName }))
          }
          onClose={close}
        >
          {t('passengers.deactivateHelp')}
        </ConfirmDialog>
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title={t('passengers.removeQuestion', { name: dialog.member.firstName, passenger: passenger.firstName })}
          confirm={t('passengers.remove')}
          onConfirm={() =>
            run(
              passengersApi.removeFamilyMember(passenger.id, dialog.member.userId),
              t('passengers.removed', { name: dialog.member.firstName }),
            )
          }
          onClose={close}
        >
          {t('passengers.removeHelp', { passenger: passenger.firstName })}
        </ConfirmDialog>
      )}
      {dialog?.kind === 'cancel' && (
        <ConfirmDialog
          title={t('invitations.cancelQuestion', { name: dialog.invitation.name })}
          confirm={t('invitations.cancelConfirm')}
          onConfirm={() => run(invitationsApi.cancel(dialog.invitation.id), t('invitations.canceled'))}
          onClose={close}
        >
          {t('invitations.cancelHelp')}
        </ConfirmDialog>
      )}
    </>
  );
}

/** Los domicilios, en el mapa y en una lista (E-05). */
function Addresses({ addresses }: { addresses: NonNullable<Detail['addresses']> }) {
  const { t } = useTranslation();
  return (
    <Section title={t('passengers.addresses')}>
      {addresses.length === 0 ? (
        <p>{t('passengers.noAddresses')}</p>
      ) : (
        <>
          <Map
            label={t('passengers.addressesMap')}
            pins={addresses.map(({ id, shortName, lat, lng }) => ({ id, label: shortName, lat, lng }))}
          />
          <ul className="detail-list">
            {addresses.map(({ id, shortName, addressLine, status, pendingChange }) => (
              <li key={id}>
                <div>
                  <strong>{shortName}</strong>
                  <small>{addressLine}</small>
                  {status === 'PENDING' && <small>{t('passengers.addressPending')}</small>}
                  {status === 'ACCEPTED' && pendingChange && (
                    <small>{t('passengers.addressChange', { address: pendingChange.addressLine })}</small>
                  )}
                </div>
                {(status === 'PENDING' || pendingChange) && (
                  <Link
                    className="btn btn-secondary btn-sm"
                    to="/passengers/address-changes"
                    aria-label={t('changes.reviewOf', { name: shortName })}
                  >
                    {t('changes.review')}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

/** Responsables y autorizados, con su teléfono (E-15). */
function Family({ members, onRemove }: { members: FamilyMember[]; onRemove?: (member: FamilyMember) => void }) {
  const { t } = useTranslation();
  if (members.length === 0) return <p>{t('passengers.noFamily')}</p>;
  return (
    <ul className="detail-list">
      {members.map((member) => (
        <li key={member.userId}>
          <div>
            <strong>{fullName(member)}</strong>
            <small>
              {t(`company.roles.${member.type}`)} · <a href={`tel:${member.phone}`}>{member.phone}</a>
            </small>
          </div>
          {onRemove && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label={t('passengers.removeOf', { name: fullName(member) })}
              onClick={() => onRemove(member)}
            >
              {t('passengers.remove')}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Sus recorridos, con su parada y desde y hasta cuándo viaja; las fechas se cambian acá (R-08). */
function PassengerRoutes({ passenger }: { passenger: Detail }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<NonNullable<Detail['routes']>[number]>();
  const routes = passenger.routes ?? [];
  return (
    <Section title={t('routes.title')}>
      {routes.length === 0 ? (
        <p className="form-help">{t('passengers.noRoutes')}</p>
      ) : (
        <ul className="detail-list">
          {routes.map((one) => (
            <li key={one.id}>
              <span className="stop-text">
                <Link to={`/routes/${one.id}`}>{one.name}</Link>
                <small>
                  {[
                    t(`routes.direction.${one.direction}`),
                    ...one.stops.map(({ name, position }) => t('routes.stopOf', { number: position, name })),
                    datesText(one.startDate, one.endDate),
                  ].join(' · ')}
                </small>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={t('routes.changeDatesIn', { name: one.name })}
                onClick={() => setEditing(one)}
              >
                <FiCalendar aria-hidden />
                {t('routes.changeDates')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <DatesDialog
          routeId={editing.id}
          passenger={passenger}
          startDate={editing.startDate}
          endDate={editing.endDate}
          onClose={() => setEditing(undefined)}
        />
      )}
    </Section>
  );
}
