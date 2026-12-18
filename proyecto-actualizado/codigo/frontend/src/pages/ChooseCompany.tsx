import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { ErrorAlert } from '../components/Feedback';
import { PublicPage } from '../components/PublicPage';
import { messageOf } from '../lib/use-form';
import { useSession } from '../session/session';

/** Con varias empresas, elige con cuál trabaja; la API recuerda la última (A-04). */
export function ChooseCompany() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { me, company, selectCompany, logout } = useSession();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();

  const choose = async (id: string) => {
    setSending(true);
    setError(undefined);
    try {
      if (id !== company?.id) await selectCompany(id);
      // Si se la pidió otra pantalla, esa pantalla aparece sola al quedar elegida.
      if (pathname === '/choose-company') await navigate('/', { replace: true });
    } catch (failure) {
      setError(messageOf(failure));
      setSending(false);
    }
  };

  return (
    <PublicPage title={t('company.title')} help={me!.companies.length > 1 ? t('company.help') : undefined}>
      <ErrorAlert>{error}</ErrorAlert>
      <ul className="company-list">
        {me!.companies.map(({ id, name, status, roles }) => {
          const available = status === 'TRIAL' || status === 'ACTIVE';
          return (
            <li key={id}>
              <button
                type="button"
                className="company-option"
                disabled={!available || sending}
                aria-current={id === company?.id || undefined}
                onClick={() => choose(id)}
              >
                <strong>{name}</strong>
                <span className="badges">
                  {roles.map((role) => (
                    <span key={role} className="badge badge-primary">
                      {t(`company.roles.${role}`)}
                    </span>
                  ))}
                  {!available && <span className="badge badge-secondary">{t('company.unavailable')}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-ghost btn-block" onClick={logout}>
        {t('app.logout')}
      </button>
    </PublicPage>
  );
}
