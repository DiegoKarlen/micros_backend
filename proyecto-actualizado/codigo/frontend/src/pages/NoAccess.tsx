import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { PublicPage } from '../components/PublicPage';
import { useSession } from '../session/session';

/** La web es para el administrador de la empresa (RNF-01): los demás usan la app. */
export function NoAccess() {
  const { t } = useTranslation();
  const { me, company, logout } = useSession();
  const reason = () => {
    if (company) return t('noAccess.app', { company: company.name });
    return me!.isSystemAdmin ? t('noAccess.systemAdmin') : t('noAccess.noCompany');
  };
  return (
    <PublicPage title={t('noAccess.title')} help={reason()}>
      {me!.companies.length > 1 && (
        <Link to="/choose-company" className="btn btn-secondary btn-block">
          {t('app.changeCompany')}
        </Link>
      )}
      <button type="button" className="btn btn-ghost btn-block" onClick={logout}>
        {t('app.logout')}
      </button>
    </PublicPage>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <PublicPage title={t('notFound.title')} help={t('notFound.help')}>
      <Link to="/" className="btn btn-primary btn-block">
        {t('notFound.home')}
      </Link>
    </PublicPage>
  );
}
