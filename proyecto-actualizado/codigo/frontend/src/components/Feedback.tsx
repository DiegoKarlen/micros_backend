import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FiAlertCircle, FiRefreshCw } from 'react-icons/fi';
import { messageOf } from '../lib/use-form';

export function Loading() {
  const { t } = useTranslation();
  return (
    <p className="loading-screen" role="status">
      {t('app.loading')}
    </p>
  );
}

/** El error de un formulario o de un diálogo, adentro, para no perder lo cargado. */
export function ErrorAlert({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <div className="alert alert-danger" role="alert">
      <FiAlertCircle aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** Algo no se pudo traer: dice por qué y deja probar de nuevo (UX-09). */
export function LoadError({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const { t } = useTranslation();
  return (
    <div className="empty-state">
      <ErrorAlert>{messageOf(error)}</ErrorAlert>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>
        <FiRefreshCw aria-hidden />
        {t('common.retry')}
      </button>
    </div>
  );
}

/** Un listado vacío explica para qué sirve y ofrece el paso siguiente (UX-16). */
export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon" aria-hidden>
        {icon}
      </div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}
