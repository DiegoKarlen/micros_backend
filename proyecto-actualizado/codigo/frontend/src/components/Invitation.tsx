import {
  createInvitationRequestSchema,
  type Invitation,
  type InvitationLinkResponse,
  type InvitationRole,
  type Passenger,
} from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaWhatsapp } from 'react-icons/fa';
import { FiCopy } from 'react-icons/fi';
import { Link } from 'react-router';
import { toast } from 'react-toastify';
import { invitationsApi, passengersApi } from '../api/passengers';
import { whatsappLink } from '../lib/format';
import { messageOf, useForm } from '../lib/use-form';
import { useCompany } from '../session/session';
import { ErrorAlert, Loading } from './Feedback';
import { SelectField, TextField } from './Field';
import { FormFooter, Modal } from './Modal';

/**
 * El link recién creado, para mandarlo por WhatsApp o copiarlo (E-06). Reemplaza al botón que lo
 * pidió, así que se lleva el foco: si no, quedaría fuera del diálogo y no andarían Tab ni Escape.
 */
export function InvitationLink({ sent }: { sent: InvitationLinkResponse }) {
  const { t } = useTranslation();
  const { name, mobilePhone } = sent.invitation;
  const whatsapp = useRef<HTMLAnchorElement>(null);
  useEffect(() => whatsapp.current!.focus(), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sent.link);
      toast.success(t('invitations.copied'));
    } catch {
      // Sin permiso para copiar, el link igual está a la vista.
      toast.error(t('invitations.copyFailed'));
    }
  };
  return (
    <>
      <a
        ref={whatsapp}
        className="btn btn-primary btn-block"
        href={whatsappLink(sent.whatsappText, mobilePhone)}
        target="_blank"
        rel="noreferrer"
      >
        <FaWhatsapp aria-hidden />
        {t('invitations.whatsapp', { name })}
      </a>
      <div className="copy-link">
        <TextField label={t('invitations.link')} readOnly value={sent.link} help={t('invitations.linkHelp')} />
        <button type="button" className="btn btn-secondary" onClick={copy}>
          <FiCopy aria-hidden />
          {t('invitations.copy')}
        </button>
      </div>
    </>
  );
}

/** Todavía se puede mandar un link nuevo (E-08). */
export const isOpen = ({ status }: Invitation) => status === 'PENDING' || status === 'EXPIRED';

/** Reenviar el link a la familia (E-12). Si no se dice cuál es la invitación, la busca. */
export function ResendDialog({
  passenger,
  invitation,
  onClose,
}: {
  passenger: Passenger;
  invitation?: Invitation;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryKey = [useCompany().id, 'passengers'];
  const detail = useQuery({
    queryKey: [...queryKey, 'detail', passenger.id],
    queryFn: () => passengersApi.get(passenger.id),
    enabled: !invitation,
  });
  const title = t('invitations.resendTitle', { name: passenger.firstName });
  const target = invitation ?? detail.data?.invitations?.find((one) => one.role === 'GUARDIAN' && isOpen(one));
  if (target) return <ResendInvitationDialog invitation={target} title={title} onClose={onClose} />;

  const content = () => {
    if (detail.isPending) return <Loading />;
    if (detail.isError) return <ErrorAlert>{messageOf(detail.error)}</ErrorAlert>;
    return (
      <>
        <p>{t(detail.data.familyMembers?.length ? 'invitations.alreadyIn' : 'invitations.nothingToResend')}</p>
        <Link className="btn btn-primary btn-block" to={`/passengers/${passenger.id}`} onClick={onClose}>
          {t('passengers.open')}
        </Link>
      </>
    );
  };

  return (
    <Modal title={title} small onClose={onClose}>
      <div className="modal-body">{content()}</div>
    </Modal>
  );
}

/**
 * Reenviar una invitación (E-08): primero avisa que el link anterior deja de servir (RN-02) y
 * después muestra el nuevo, para mandarlo por WhatsApp o copiarlo.
 */
export function ResendInvitationDialog({
  invitation,
  title,
  onClose,
}: {
  invitation: Invitation;
  title: string;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const [sent, setSent] = useState<InvitationLinkResponse>();
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const resend = async () => {
    setSending(true);
    setError(undefined);
    try {
      setSent(await invitationsApi.resend(invitation.id));
      // La invitación está en la lista de invitaciones y en la ficha del pasajero.
      await Promise.all(
        ['invitations', 'passengers'].map((key) => queryClient.invalidateQueries({ queryKey: [companyId, key] })),
      );
    } catch (failure) {
      setError(messageOf(failure));
    }
    setSending(false);
  };

  return (
    <Modal title={title} small onClose={onClose}>
      <div className="modal-body">
        <ErrorAlert>{error}</ErrorAlert>
        {sent ? (
          <InvitationLink sent={sent} />
        ) : (
          <>
            <p>{t('invitations.resendHelp', { name: invitation.name, phone: invitation.mobilePhone })}</p>
            <button type="button" className="btn btn-primary btn-block" disabled={sending} onClick={resend}>
              {t('invitations.newLink')}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * Invitar a alguien (A-01, RN-03): a la familia de un pasajero (E-06), con su rol para elegir, o al
 * equipo (E-02), con el rol ya dado. Al crearla muestra el link para mandarlo.
 */
export function InviteDialog({
  title,
  roles,
  passenger,
  onClose,
}: {
  title: string;
  roles: readonly InvitationRole[];
  passenger?: Passenger;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const companyId = useCompany().id;
  const [role, setRole] = useState<InvitationRole>(roles[0]!);
  const [name, setName] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<InvitationLinkResponse>();
  const form = useForm(createInvitationRequestSchema, async (body) => {
    setSent(await invitationsApi.create(body));
    await Promise.all(
      ['invitations', 'passengers'].map((key) => queryClient.invalidateQueries({ queryKey: [companyId, key] })),
    );
  });

  return (
    <Modal title={title} small onClose={onClose}>
      {sent ? (
        <div className="modal-body">
          <InvitationLink sent={sent} />
        </div>
      ) : (
        <form
          noValidate
          onSubmit={form.submit({
            role,
            name,
            mobilePhone,
            email: email.trim() || undefined,
            passengerId: passenger?.id,
          })}
        >
          <div className="modal-body">
            <ErrorAlert>{form.message}</ErrorAlert>
            {roles.length > 1 && (
              <SelectField
                label={t('invitations.role')}
                help={t(`invitations.roleHelp.${role}`)}
                value={role}
                onChange={(event) => setRole(event.target.value as InvitationRole)}
              >
                {roles.map((one) => (
                  <option key={one} value={one}>
                    {t(`company.roles.${one}`)}
                  </option>
                ))}
              </SelectField>
            )}
            <TextField
              label={t('invitations.name')}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={form.errors.name}
            />
            <TextField
              label={t('invitations.phone')}
              help={t('invitations.phoneHelp')}
              type="tel"
              autoComplete="off"
              value={mobilePhone}
              onChange={(event) => setMobilePhone(event.target.value)}
              error={form.errors.mobilePhone}
            />
            <TextField
              label={t('invitations.email')}
              help={t('invitations.emailHelp')}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={form.errors.email}
            />
          </div>
          <FormFooter sending={form.sending} onClose={onClose} submit={t('invitations.invite')} />
        </form>
      )}
    </Modal>
  );
}
