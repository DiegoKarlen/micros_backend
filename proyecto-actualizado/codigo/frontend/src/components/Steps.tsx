import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** La barra de avance y «Paso 2 de 5» (UX-10). */
export function StepsBar({ step, steps }: { step: number; steps: number }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="steps-bar" aria-hidden>
        {Array.from({ length: steps }, (_, number) => (
          <span key={number} className={number < step ? 'done' : undefined} />
        ))}
      </div>
      <p className="steps-count">{t('load.step', { step, steps })}</p>
    </>
  );
}

/** El título del paso. Recibe el foco: quien usa lector de pantalla se entera de que cambió. */
export function StepTitle({ children }: { children: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current!.focus(), []);
  return (
    <h1 ref={title} tabIndex={-1} className="steps-title">
      {children}
    </h1>
  );
}

export function StepFooter({ onBack, sending, next }: { onBack?: () => void; sending?: boolean; next?: string }) {
  const { t } = useTranslation();
  return (
    <footer className="steps-footer">
      {onBack && (
        <button type="button" className="btn btn-secondary" onClick={onBack} disabled={sending}>
          {t('common.back')}
        </button>
      )}
      <button type="submit" className="btn btn-primary" disabled={sending}>
        {sending ? t('common.saving') : (next ?? t('load.next'))}
      </button>
    </footer>
  );
}
