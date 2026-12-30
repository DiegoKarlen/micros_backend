import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import '../i18n';

// findBy y waitFor esperan hasta 1 s por defecto: con la PC ocupada, un mapa o una lista tardan más en aparecer.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});
