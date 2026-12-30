import type { MemberDetail, MemberRole } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FiUserPlus, FiUsers } from 'react-icons/fi';
import { Link } from 'react-router';
import { toast } from 'react-toastify';
import { membersApi } from '../../api/members';
import { EmptyState } from '../../components/Feedback';
import { InviteDialog } from '../../components/Invitation';
import { ActiveFilter, DataTable } from '../../components/List';
import { ConfirmDialog } from '../../components/Modal';
import { enumerate, fullName, shortDate } from '../../lib/format';
import { messageOf } from '../../lib/use-form';
import { useCompany, useSession } from '../../session/session';

/** «Ida al colegio y Vuelta a casa»; lo que no está activo se aclara, porque también queda sin conductor. */
function useRouteNames() {
  const { t } = useTranslation();
  return (routes: MemberDetail['routes']) =>
    enumerate(
      routes.map(({ name, status }) =>
        status === 'ACTIVE' ? name : `${name} (${t(`routes.status.${status}`).toLowerCase()})`,
      ),
    );
}

/** El equipo de la empresa: «Yo manejo», los conductores y los administradores (E-02). */
export function Team() {
  const { t } = useTranslation();
  const [active, setActive] = useState(true);
  const [inviting, setInviting] = useState<MemberRole>();
  const { me } = useSession();

  return (
    <>
      <header className="page-header">
        <h1>{t('team.title')}</h1>
      </header>
      {/* El administrador del sistema no se suma como conductor de una empresa. */}
      {!me?.isSystemAdmin && <DriveMyself />}
      <div className="list-toolbar">
        <ActiveFilter active={active} inactiveLabel={t('team.inactive')} onChange={setActive} />
      </div>
      {(['DRIVER', 'ADMIN'] as const).map((role) => (
        <section key={role} className="team-section" aria-labelledby={`team-${role}`}>
          <div className="section-header">
            <h2 id={`team-${role}`}>{t(`team.section.${role}`)}</h2>
            {active && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInviting(role)}>
                <FiUserPlus aria-hidden />
                {t(`team.invite.${role}`)}
              </button>
            )}
          </div>
          <Members key={`${role}-${active}`} role={role} active={active} />
        </section>
      ))}
      <p className="form-help">
        {t('team.pending')} <Link to="/invitations">{t('team.pendingLink')}</Link>
      </p>
      <p className="form-help">{t('team.deactivateNote')}</p>
      {inviting && (
        <InviteDialog title={t(`team.invite.${inviting}`)} roles={[inviting]} onClose={() => setInviting(undefined)} />
      )}
    </>
  );
}

/** «Yo manejo»: prendido, el administrador también es conductor, con la misma cuenta (E-02). */
function DriveMyself() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const company = useCompany();
  const { me } = useSession();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const routeNames = useRouteNames();
  const driving = company.roles.includes('DRIVER');
  // Para dejar de manejar hace falta su fila de conductor: está entre los activos.
  const drivers = useQuery({
    queryKey: [company.id, 'members', 'DRIVER', 'own'],
    queryFn: () => membersApi.list({ role: 'DRIVER', status: 'ACTIVE', pageSize: 100 }),
    enabled: driving,
  });
  const own = drivers.data?.data.find((member) => member.userId === me?.id);
  const refresh = () =>
    Promise.all([['me'], [company.id, 'members']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const start = async () => {
    setSending(true);
    try {
      await membersApi.driveMyself();
      toast.success(t('team.driving'));
      await refresh();
    } catch (failure) {
      toast.error(messageOf(failure));
    }
    setSending(false);
  };

  return (
    <div className="card drive-myself">
      <label className="switch-field">
        <span className="switch-label">{t('team.driveMyself')}</span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          checked={driving}
          disabled={sending || (driving && !own)}
          aria-describedby="drive-myself-help"
          onChange={() => (driving ? setAsking(true) : void start())}
        />
        {/* El estado también en palabras (boceto emp-equipo); el lector de pantalla ya lo dice por el interruptor. */}
        <span className="switch-state" aria-hidden>
          {t(driving ? 'team.on' : 'team.off')}
        </span>
      </label>
      <p className="form-help" id="drive-myself-help">
        {t('team.driveMyselfHelp')}
      </p>
      {asking && own && (
        <ConfirmDialog
          title={t('team.stopDrivingQuestion')}
          confirm={t('team.stopDriving')}
          onConfirm={async () => {
            await membersApi.deactivate(own.id);
            toast.success(t('team.stoppedDriving'));
            await refresh();
          }}
          onClose={() => setAsking(false)}
        >
          {t('team.deactivateHelp.ownDriver', { count: own.routes.length, routes: routeNames(own.routes) })}
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Los conductores o los administradores, en uso o dados de baja. */
function Members({ role, active }: { role: MemberRole; active: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const { me } = useSession();
  const [page, setPage] = useState(1);
  const [leaving, setLeaving] = useState<MemberDetail>();
  const routeNames = useRouteNames();
  const status = active ? 'ACTIVE' : 'INACTIVE';
  const members = useQuery({
    queryKey: [companyId, 'members', role, status, page],
    queryFn: () => membersApi.list({ role, status, page }),
  });
  const refresh = () =>
    Promise.all([['me'], [companyId, 'members']].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  const reactivate = async (member: MemberDetail) => {
    try {
      await membersApi.reactivate(member.id);
      toast.success(t(`team.reactivated.${role}`, { name: fullName(member) }));
      await refresh();
    } catch (failure) {
      toast.error(messageOf(failure));
    }
  };
  const isMe = (member: MemberDetail) => member.userId === me?.id;

  return (
    <>
      <DataTable
        label={t(`team.section.${role}`)}
        query={members}
        page={page}
        onPage={setPage}
        empty={
          <EmptyState icon={<FiUsers />} title={t(`team.emptyTitle.${role}.${status}`)}>
            <p>{t(`team.empty.${active ? role : status}`)}</p>
          </EmptyState>
        }
        columns={[
          {
            title: t('team.name'),
            cell: (member) => (
              <>
                <strong>{fullName(member)}</strong>
                {isMe(member) && (
                  <>
                    {' '}
                    <span className="badge badge-secondary">{t('team.you')}</span>
                  </>
                )}
              </>
            ),
          },
          {
            title: t('team.contact'),
            cell: (member) => (
              <div>
                {member.phone}
                {member.email && <small className="cell-detail">{member.email}</small>}
              </div>
            ),
          },
          // Quien está dado de baja ya no tiene recorridos, y un administrador no maneja (RN-09).
          ...(role === 'DRIVER' && active
            ? [
                {
                  title: t('team.routes'),
                  cell: ({ routes }: MemberDetail) => (routes.length ? routeNames(routes) : t('team.noRoutes')),
                },
              ]
            : []),
          {
            title: t('team.when'),
            cell: (member) =>
              member.deactivatedAt
                ? t('team.deactivatedOn', { date: shortDate(member.deactivatedAt) })
                : t('team.joinedOn', { date: shortDate(member.createdAt) }),
          },
          {
            title: t('common.actions'),
            actions: true,
            cell: (member) =>
              active ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={t('team.deactivateOf', { name: fullName(member) })}
                  onClick={() => setLeaving(member)}
                >
                  {t('team.deactivate')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label={t('team.reactivateOf', { name: fullName(member) })}
                  onClick={() => void reactivate(member)}
                >
                  {t('team.reactivate')}
                </button>
              ),
          },
        ]}
      />
      {leaving && (
        <ConfirmDialog
          title={t(`team.deactivateQuestion.${role}`, { name: fullName(leaving) })}
          confirm={t('team.deactivate')}
          onConfirm={async () => {
            await membersApi.deactivate(leaving.id);
            toast.success(t(`team.deactivated.${role}`, { name: fullName(leaving) }));
            await refresh();
          }}
          onClose={() => setLeaving(undefined)}
        >
          {role === 'DRIVER'
            ? t('team.deactivateHelp.DRIVER', { count: leaving.routes.length, routes: routeNames(leaving.routes) })
            : t(isMe(leaving) ? 'team.deactivateHelp.ownAdmin' : 'team.deactivateHelp.ADMIN')}
        </ConfirmDialog>
      )}
    </>
  );
}
