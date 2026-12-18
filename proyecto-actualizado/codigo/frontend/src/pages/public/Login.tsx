import { loginRequestSchema } from '@micros/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router';
import { ErrorAlert } from '../../components/Feedback';
import { PasswordField, TextField } from '../../components/Field';
import { PublicPage } from '../../components/PublicPage';
import { useForm } from '../../lib/use-form';
import { useSession } from '../../session/session';

/** Todos los roles entran desde la misma pantalla (A-05). */
export function Login() {
  const { t } = useTranslation();
  const { open, login } = useSession();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const form = useForm(loginRequestSchema, login);

  // Ya entró, recién o de antes: a donde quería ir.
  if (open) return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/'} replace />;

  return (
    <PublicPage title={t('login.title')} help={t('login.subtitle')}>
      <form onSubmit={form.submit({ email, password })} noValidate>
        <ErrorAlert>{form.message}</ErrorAlert>
        <TextField
          label={t('login.email')}
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={form.errors.email}
        />
        <PasswordField
          label={t('login.password')}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={form.errors.password}
        />
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={form.sending}>
          {form.sending ? t('login.submitting') : t('login.submit')}
        </button>
        <Link to="/forgot-password" className="btn btn-ghost btn-block">
          {t('login.forgot')}
        </Link>
      </form>
    </PublicPage>
  );
}
