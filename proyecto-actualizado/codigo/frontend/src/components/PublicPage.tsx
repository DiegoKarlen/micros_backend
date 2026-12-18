import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FiBell, FiMapPin, FiShield } from 'react-icons/fi';
import { MdDirectionsBus } from 'react-icons/md';

/** Las pantallas sin menú: el panel de marca (solo en escritorio) y una tarjeta. */
export function PublicPage({ title, help, children }: { title: string; help?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="login-page">
      <div className="login-brand">
        <div>
          <div className="brand-logo brand-logo-lg" aria-hidden>
            <MdDirectionsBus />
          </div>
          <p className="login-brand-name">{t('app.name')}</p>
          <p>{t('app.tagline')}</p>
        </div>
        <ul className="login-features">
          <li>
            <FiMapPin aria-hidden /> {t('brand.live')}
          </li>
          <li>
            <FiBell aria-hidden /> {t('brand.notices')}
          </li>
          <li>
            <FiShield aria-hidden /> {t('brand.safe')}
          </li>
        </ul>
        <p>{t('app.copyright')}</p>
      </div>
      <main className="login-panel">
        <div className="login-card">
          <div className="login-header">
            <div className="brand-logo brand-logo-lg" aria-hidden>
              <MdDirectionsBus />
            </div>
            <h1>{title}</h1>
            {help && <p>{help}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
