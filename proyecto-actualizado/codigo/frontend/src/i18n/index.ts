import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import es from './es.json';

/** Todos los textos de la web salen de acá (RNF-02): otro idioma es otro archivo como es.json. */
void i18next.use(initReactI18next).init({
  lng: 'es',
  fallbackLng: 'es',
  resources: { es: { translation: es } },
  interpolation: { escapeValue: false },
});

export const t = i18next.t.bind(i18next);
