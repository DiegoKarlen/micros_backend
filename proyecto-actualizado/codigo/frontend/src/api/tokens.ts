import { authTokensSchema, type AuthTokens } from '@micros/shared';

const KEY = 'micros.session';
const listeners = new Set<() => void>();
// Sin localStorage (modo privado), la sesión dura lo que dure la pestaña.
let memory: string | null = null;

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return memory;
  }
}

/** Los tokens de la sesión (A-06), o null si no hay. */
export function getTokens(): AuthTokens | null {
  const saved = read();
  if (!saved) return null;
  try {
    return authTokensSchema.safeParse(JSON.parse(saved)).data ?? null;
  } catch {
    return null;
  }
}

/** Guarda los tokens, o los borra con null, y avisa a quien esté escuchando. */
export function setTokens(tokens: AuthTokens | null): void {
  memory = tokens && JSON.stringify(tokens);
  try {
    if (memory) localStorage.setItem(KEY, memory);
    else localStorage.removeItem(KEY);
  } catch {
    // Queda en memoria.
  }
  listeners.forEach((listener) => listener());
}

/** Avisa cuando cambian los tokens, acá o en otra pestaña. Devuelve cómo dejar de escuchar. */
export function onTokensChange(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Lo que dice el token de acceso. Solo para mostrar: quien decide qué puede hacer es la API. */
function claimsOf(tokens: AuthTokens | null): { sub?: unknown; cid?: unknown } {
  const payload = tokens?.accessToken.split('.')[1];
  if (!payload) return {};
  try {
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return {};
  }
}

const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

export const userIdOf = (tokens: AuthTokens | null) => textOrNull(claimsOf(tokens).sub);

/**
 * La empresa activa (A-04) es la del token, que es la que usa la API. No sale de `GET /me`:
 * ahí viene la última que eligió la persona, quizás en otro dispositivo.
 */
export const companyIdOf = (tokens: AuthTokens | null) => textOrNull(claimsOf(tokens).cid);
