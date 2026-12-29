import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { FiX } from 'react-icons/fi';
import { messageOf } from '../lib/use-form';
import { ErrorAlert } from './Feedback';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]';

/** Un diálogo. El foco entra al abrirlo, no se escapa con Tab y vuelve a donde estaba al cerrarlo. */
export function Modal({
  title,
  small,
  onClose,
  children,
}: {
  title: string;
  small?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = box.current!.querySelector<HTMLElement>('.modal-content input, .modal-content select');
    (first ?? box.current!).focus();
    return () => before?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
    if (event.key !== 'Tab') return;
    const items = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const [from, to] = event.shiftKey ? [items[0], items.at(-1)] : [items.at(-1), items[0]];
    if (document.activeElement === from || document.activeElement === box.current) {
      event.preventDefault();
      to?.focus();
    }
  };

  return createPortal(
    <div className="modal-overlay">
      <div
        ref={box}
        className={small ? 'modal modal-sm' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <header className="modal-header">
          <h2 className="modal-title" id={titleId}>
            {title}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <FiX aria-hidden />
            {t('common.close')}
          </button>
        </header>
        <div className="modal-content">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Pide confirmación antes de algo que saca o corta. Si falla, lo dice ahí mismo. */
export function ConfirmDialog({
  title,
  children,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string;
  children: string;
  confirm: string;
  onConfirm(): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const run = async () => {
    setSending(true);
    setError(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setSending(false);
    }
  };
  return (
    <Modal title={title} small onClose={onClose}>
      <div className="modal-body">
        <ErrorAlert>{error}</ErrorAlert>
        <p>{children}</p>
      </div>
      <footer className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('common.goBack')}
        </button>
        <button type="button" className="btn btn-danger" onClick={run} disabled={sending}>
          {confirm}
        </button>
      </footer>
    </Modal>
  );
}

/** Los botones de abajo de un formulario en un diálogo. */
export function FormFooter({ sending, onClose, submit }: { sending: boolean; onClose(): void; submit?: string }) {
  const { t } = useTranslation();
  return (
    <footer className="modal-footer">
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        {t('common.goBack')}
      </button>
      <button type="submit" className="btn btn-primary" disabled={sending}>
        {sending ? t('common.saving') : (submit ?? t('common.save'))}
      </button>
    </footer>
  );
}
