import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';

type Common = { label: string; error?: string; help?: string };
type Control = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

function FieldFrame({ label, error, help, children }: Common & { children: (control: Control) => ReactNode }) {
  const id = useId();
  const described = [error && `${id}-error`, help && `${id}-help`].filter(Boolean).join(' ');
  return (
    <div className="form-group">
      <label className="form-label" htmlFor={id}>
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': described || undefined })}
      {error && (
        <p className="form-error" id={`${id}-error`}>
          {error}
        </p>
      )}
      {help && (
        <p className="form-help" id={`${id}-help`}>
          {help}
        </p>
      )}
    </div>
  );
}

type InputProps = Common & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'>;

export function TextField({ label, error, help, ...input }: InputProps) {
  return (
    <FieldFrame label={label} error={error} help={help}>
      {(control) => <input className="form-control" {...input} {...control} />}
    </FieldFrame>
  );
}

export function PasswordField(props: InputProps) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <>
      <TextField {...props} type={visible ? 'text' : 'password'} />
      <label className="form-check">
        <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
        {t('login.showPassword')}
      </label>
    </>
  );
}

export function SelectField({
  label,
  error,
  help,
  ...select
}: Common & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'className'>) {
  return (
    <FieldFrame label={label} error={error} help={help}>
      {(control) => <select className="form-control" {...select} {...control} />}
    </FieldFrame>
  );
}
