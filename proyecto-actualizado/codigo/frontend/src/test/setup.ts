import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import '../i18n';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});
