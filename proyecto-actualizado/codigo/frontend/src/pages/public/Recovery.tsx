import { forgotPasswordRequestSchema, resetPasswordRequestSchema } from '@micros/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { authApi } from '../../api/auth';
import { setTokens } from '../../api/tokens';
import { ErrorAlert } from '../../components/Feedback';
import { PasswordField, TextField } from '../../components/Field';
import { PublicPage } from '../../components/PublicPage';
import { useForm } from '../../lib/use-form';

/** Pide el link para crear una contraseña nueva. Contesta lo mismo exista o no la cuenta (A-08). */
export function ForgotPassword() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const form = useForm(forgotPasswordRequestSchema, async (body) => {
    await authApi.forgotPassword(body);
    setSentTo(body.email);
  });
  const back = (
    <Link to="/login" className="btn btn-ghost btn-block">
      {t('common.back')}
    </Link>
  );

  if (sentTo) {
    return (
      <PublicPage title={t('forgot.sentTitle')} help={t('forgot.sent', { email: sentTo })}>
        {back}
      </PublicPage>
    );
  }
  return (
    <PublicPage title={t('forgot.title')} help={t('forgot.help')}>
      <form onSubmit={form.submit({ email })} noValidate>
        <ErrorAlert>{form.message}</ErrorAlert>
        <TextField
          label={t('login.email')}
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={form.errors.email}
        />
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={form.sending}>
          {form.sending ? t('forgot.submitting') : t('forgot.submit')}
        </button>
        {back}
      </form>
    </PublicPage>
  );
}

/** La página que abre el link del mail (A-08). */
export function ResetPassword() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const form = useForm(resetPasswordRequestSchema, async (body) => {
    await authApi.resetPassword(body);
    // La API cerró todas las sesiones de la cuenta: la de este navegador tampoco sirve más.
    setTokens(null);
    setDone(true);
  });
  const askAgain = (
    <Link to="/forgot-password" className="btn btn-ghost btn-block">
      {t('reset.askAgain')}
    </Link>
  );

  if (done) {
    return (
      <PublicPage title={t('reset.doneTitle')} help={t('reset.done')}>
        <Link to="/login" className="btn btn-primary btn-lg btn-block">
          {t('login.submit')}
        </Link>
      </PublicPage>
    );
  }
  if (!token) {
    return (
      <PublicPage title={t('reset.title')}>
        <ErrorAlert>{t('reset.noToken')}</ErrorAlert>
        {askAgain}
      </PublicPage>
    );
  }
  return (
    <PublicPage title={t('reset.title')} help={t('reset.help')}>
      <form onSubmit={form.submit({ token, password })} noValidate>
        <ErrorAlert>{form.message}</ErrorAlert>
        <PasswordField
          label={t('reset.password')}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={form.errors.password}
        />
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={form.sending}>
          {form.sending ? t('common.saving') : t('reset.submit')}
        </button>
        {form.message && askAgain}
      </form>
    </PublicPage>
  );
}
