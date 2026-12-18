import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FiEdit2, FiSlash, FiCheckCircle } from 'react-icons/fi';
import { toast } from 'react-toastify';
import { messageOf } from '../lib/use-form';
import { Loading, LoadError } from './Feedback';
import { ConfirmDialog } from './Modal';

/** Tamaño de página por defecto de la API. */
export const PAGE_SIZE = 50;

/** Lo que se usa y lo desactivado, en dos listas (RN-33). */
export function ActiveFilter({
  active,
  inactiveLabel,
  onChange,
}: {
  active: boolean;
  inactiveLabel: string;
  onChange(active: boolean): void;
}) {
  const { t } = useTranslation();
  const option = (value: boolean, label: string) => (
    <button
      type="button"
      className={`btn btn-sm ${active === value ? 'btn-primary' : 'btn-secondary'}`}
      aria-pressed={active === value}
      onClick={() => onChange(value)}
    >
      {label}
    </button>
  );
  return (
    <div className="filters" role="group" aria-label={t('common.show')}>
      {option(true, t('common.inUse'))}
      {option(false, inactiveLabel)}
    </div>
  );
}

type Page<T> = { data: T[]; total: number };

/** Una tabla paginada, con su cargando, su error y su vacío. En el celular cada fila es una tarjeta. */
export function DataTable<T extends { id: string }>({
  label,
  query,
  columns,
  empty,
  page,
  onPage,
}: {
  label: string;
  query: UseQueryResult<Page<T>>;
  columns: { title: string; cell(row: T): ReactNode; actions?: boolean }[];
  empty: ReactNode;
  page: number;
  onPage(page: number): void;
}) {
  const { t } = useTranslation();
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { data, total } = query.data;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Se sacó lo último que quedaba en la última página: se muestra la anterior.
  if (page > pages) {
    onPage(pages);
    return <Loading />;
  }
  if (total === 0) return <div className="card">{empty}</div>;
  return (
    <>
      <div className="card table-container">
        <table className="table-cards" aria-label={label}>
          <thead>
            <tr>
              {columns.map(({ title }) => (
                <th key={title} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.id}>
                {columns.map(({ title, cell, actions }) => (
                  <td key={title} data-label={title} className={actions ? 'cell-actions' : undefined}>
                    {cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav className="pager" aria-label={t('common.pages')}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page === 1}
            onClick={() => onPage(page - 1)}
          >
            {t('common.previous')}
          </button>
          <span>{t('common.page', { page, pages })}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page === pages}
            onClick={() => onPage(page + 1)}
          >
            {t('common.next')}
          </button>
        </nav>
      )}
    </>
  );
}

/**
 * Editar, y activar o desactivar (nunca borrar, RN-33). Desactivar pide confirmación.
 * Los botones llevan texto (UX-03), y para el lector de pantalla, también de qué fila son.
 */
export function RowActions({
  name,
  active,
  texts,
  queryKey,
  onEdit,
  setActive,
}: {
  name: string;
  active: boolean;
  texts: { question: string; help: string; deactivated: string; activated: string };
  queryKey: unknown[];
  onEdit(): void;
  setActive(active: boolean): Promise<unknown>;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);

  const change = async (next: boolean) => {
    await setActive(next);
    toast.success(next ? texts.activated : texts.deactivated);
    await queryClient.invalidateQueries({ queryKey });
  };
  const activate = async () => {
    setSending(true);
    await change(true).catch((error: unknown) => toast.error(messageOf(error)));
    setSending(false);
  };

  return (
    <div className="row-actions">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-label={`${t('common.edit')} ${name}`}
        onClick={onEdit}
      >
        <FiEdit2 aria-hidden />
        {t('common.edit')}
      </button>
      {active ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`${t('common.deactivate')} ${name}`}
          onClick={() => setAsking(true)}
        >
          <FiSlash aria-hidden />
          {t('common.deactivate')}
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`${t('common.activate')} ${name}`}
          disabled={sending}
          onClick={activate}
        >
          <FiCheckCircle aria-hidden />
          {t('common.activate')}
        </button>
      )}
      {asking && (
        <ConfirmDialog
          title={texts.question}
          confirm={t('common.deactivate')}
          onConfirm={() => change(false)}
          onClose={() => setAsking(false)}
        >
          {texts.help}
        </ConfirmDialog>
      )}
    </div>
  );
}
