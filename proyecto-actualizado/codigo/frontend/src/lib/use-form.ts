import { useState, type FormEvent } from 'react';
import type { z } from 'zod';
import { ApiError } from '../api/client';
import { t } from '../i18n';

/**
 * Un formulario con el mismo esquema Zod que usa la API: revisa antes de mandar y muestra en cada
 * campo lo que hay que corregir, lo diga el esquema o la API.
 */
export function useForm<S extends z.ZodType>(schema: S, save: (body: z.output<S>) => Promise<void>) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [sending, setSending] = useState(false);

  const submit = (values: unknown) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    if (sending) return;
    setMessage(undefined);
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) found[issue.path.join('.')] ??= issue.message;
      setErrors(found);
      focusFirstError(element);
      return;
    }
    setErrors({});
    setSending(true);
    try {
      await save(parsed.data);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setMessage(messageOf(error));
      focusFirstError(element);
    } finally {
      setSending(false);
    }
  };
  return { errors, message, sending, submit };
}

/** El foco va al primer campo con un error: quien usa lector de pantalla se entera de cuál es. */
const focusFirstError = (form: HTMLFormElement) =>
  // Cuando React ya marcó los campos.
  setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

/** El mensaje para mostrar de cualquier error. */
export const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : t('errors.server'));
