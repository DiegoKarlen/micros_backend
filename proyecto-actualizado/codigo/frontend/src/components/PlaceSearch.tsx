import type { Place } from '@micros/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { placesApi, type Point } from '../api/destinations';
import { messageOf } from '../lib/use-form';

const MIN_LETTERS = 3;
const WAIT_MS = 400;

/** Busca un lugar por nombre o dirección mientras se escribe (R-14). Se maneja también con el teclado. */
export function PlaceSearch({ near, onPick }: { near?: Point; onPick(place: Place): void }) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const typed = text.trim();

  // Espera a que deje de escribir, para no pedir una búsqueda por letra.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed), WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const found = useQuery({
    queryKey: ['places', search, near?.lat, near?.lng],
    queryFn: () => placesApi.search(search, near),
    // Elegido el lugar no se busca más: cada búsqueda cuenta en el proveedor de mapas.
    enabled: open && search.length >= MIN_LETTERS,
  });
  const places = typed === search ? (found.data?.data ?? []) : [];
  const showing = open && typed.length >= MIN_LETTERS;

  const pick = (place: Place) => {
    setText(place.name);
    setOpen(false);
    onPick(place);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      // Elige el lugar marcado en vez de mandar el formulario.
      event.preventDefault();
      if (showing && places[current]) pick(places[current]);
    } else if (event.key === 'Escape' && showing) {
      // Cierra la lista, no el diálogo.
      event.stopPropagation();
      setOpen(false);
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && places.length > 0) {
      event.preventDefault();
      setCurrent((current + (event.key === 'ArrowDown' ? 1 : places.length - 1)) % places.length);
    }
  };

  const status = () => {
    if (found.isError && typed === search) return messageOf(found.error);
    return typed === search && found.isSuccess ? t('places.none') : t('places.searching');
  };

  return (
    <div className="form-group place-search">
      <label className="form-label" htmlFor={id}>
        {t('places.label')}
      </label>
      <input
        id={id}
        className="form-control"
        role="combobox"
        aria-expanded={showing}
        aria-controls={`${id}-list`}
        aria-activedescendant={showing && places.length > 0 ? `${id}-${current}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={t('places.example')}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setCurrent(0);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showing && places.length === 0 && (
        <p className="place-list place-status" role="status">
          {status()}
        </p>
      )}
      <ul
        className="place-list"
        id={`${id}-list`}
        role="listbox"
        aria-label={t('places.label')}
        hidden={!showing || places.length === 0}
      >
        {places.map((place, index) => (
          <li
            key={`${place.lat},${place.lng},${place.name}`}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === current}
            // mousedown y no click: llega antes de que el campo pierda el foco y se cierre la lista.
            onMouseDown={(event) => {
              event.preventDefault();
              pick(place);
            }}
          >
            <strong>{place.name}</strong>
            <small>{place.addressLine}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
