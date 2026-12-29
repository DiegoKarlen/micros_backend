import { updateCompanyRequestSchema, type Company } from '@micros/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { companyApi } from '../../api/company';
import { ErrorAlert, LoadError, Loading } from '../../components/Feedback';
import { SelectField, TextField } from '../../components/Field';
import { countryOptions, timeZoneFor, timeZoneOptions } from '../../lib/countries';
import { useForm } from '../../lib/use-form';
import { useCompany } from '../../session/session';

/** Los datos de la empresa: nombre, contacto, país y zona horaria (E-01). */
export function CompanyData() {
  const { t } = useTranslation();
  const queryKey = [useCompany().id, 'company'];
  const company = useQuery({ queryKey, queryFn: companyApi.get });
  const content = () => {
    if (company.isPending) return <Loading />;
    if (company.isError) return <LoadError error={company.error} onRetry={() => void company.refetch()} />;
    return <CompanyForm company={company.data} queryKey={queryKey} />;
  };
  return (
    <>
      <header className="page-header">
        <h1>{t('companyData.title')}</h1>
      </header>
      {content()}
    </>
  );
}

type Editable = Pick<Company, 'name' | 'contactName' | 'contactPhone' | 'contactEmail' | 'country' | 'timeZone'>;

function CompanyForm({ company, queryKey }: { company: Company; queryKey: string[] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // Solo lo que se tocó: el resto es lo que está guardado.
  const [edits, setEdits] = useState<Partial<Editable>>({});
  // Se manda solo lo que cambió, así el registro de cambios no se llena de datos iguales (RN-71).
  const changes = Object.fromEntries(
    Object.entries(edits).filter(([field, value]) => value.trim() !== company[field as keyof Editable]),
  );
  const country = edits.country ?? company.country;
  const timeZone = edits.timeZone ?? company.timeZone;
  // Si cambia el país, va también la zona: la API revisa que sea de ese país (D-49).
  if (changes.country) changes.timeZone = timeZone;
  const form = useForm(updateCompanyRequestSchema, async (body) => {
    queryClient.setQueryData(queryKey, await companyApi.update(body));
    setEdits({});
    toast.success(t('companyData.saved'));
    // El nombre también está en el menú y al elegir empresa.
    await queryClient.invalidateQueries({ queryKey: ['me'] });
  });
  const field = (name: keyof Editable) => ({
    value: edits[name] ?? company[name],
    onChange: (event: { target: { value: string } }) => setEdits({ ...edits, [name]: event.target.value }),
    error: form.errors[name],
  });

  return (
    <form className="card form-card" noValidate onSubmit={form.submit(changes)}>
      <ErrorAlert>{form.message}</ErrorAlert>
      <TextField label={t('companyData.name')} autoComplete="organization" {...field('name')} />
      <div className="form-row">
        <TextField label={t('companyData.contactName')} autoComplete="off" {...field('contactName')} />
        <TextField label={t('companyData.contactPhone')} type="tel" autoComplete="off" {...field('contactPhone')} />
      </div>
      <TextField label={t('companyData.contactEmail')} type="email" autoComplete="off" {...field('contactEmail')} />
      <div className="form-row">
        <SelectField
          label={t('companyData.country')}
          value={country}
          onChange={(event) => {
            const chosen = event.target.value;
            setEdits({ ...edits, country: chosen, timeZone: timeZoneFor(chosen, company) });
          }}
          error={form.errors.country}
        >
          {countryOptions(company.country).map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('companyData.timeZone')} help={t('companyData.timeZoneHelp')} {...field('timeZone')}>
          {timeZone === '' && (
            <option value="" disabled>
              {t('companyData.chooseTimeZone')}
            </option>
          )}
          {timeZoneOptions(country, country === company.country ? company.timeZone : undefined).map((option) => (
            <option key={option.timeZone} value={option.timeZone}>
              {option.city}
            </option>
          ))}
        </SelectField>
      </div>
      <footer className="form-card-footer">
        <button type="submit" className="btn btn-primary" disabled={form.sending || Object.keys(changes).length === 0}>
          {form.sending ? t('common.saving') : t('common.save')}
        </button>
      </footer>
    </form>
  );
}
