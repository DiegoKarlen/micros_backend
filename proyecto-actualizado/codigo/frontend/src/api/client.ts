import { authTokensSchema, errorResponseSchema, type AuthTokens } from '@micros/shared';
import type { z } from 'zod';
import { config } from '../config';
import { t } from '../i18n';
import { companyIdOf, getTokens, setTokens } from './tokens';

/** Un error para mostrar: `message` dice qué hacer (UX-09) y `fields`, qué revisar en cada campo. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Options<S extends z.ZodType> = { body?: unknown; schema?: S; public?: boolean };

async function send(method: Method, path: string, body: unknown, tokens: AuthTokens | null): Promise<Response> {
  try {
    return await fetch(`${config.apiUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(tokens && { Authorization: `Bearer ${tokens.accessToken}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', t('errors.network'));
  }
}

async function errorOf(response: Response): Promise<ApiError> {
  const body = errorResponseSchema.safeParse(await response.json().catch(() => null));
  if (!body.success) return new ApiError(response.status, 'UNKNOWN', t('errors.server'));
  const { code, message, fields } = body.data.error;
  return new ApiError(response.status, code, message, fields);
}

let refreshing: Promise<AuthTokens> | null = null;

/** Renueva la sesión una sola vez, aunque varios pedidos venzan juntos (A-06). */
function refresh(expired: AuthTokens): Promise<AuthTokens> {
  refreshing ??= (async () => {
    const response = await send('POST', '/auth/refresh', { refreshToken: expired.refreshToken }, null);
    if (!response.ok) throw await errorOf(response);
    const tokens = authTokensSchema.parse(await response.json());
    setTokens(tokens);
    return tokens;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/**
 * Un pedido a la API. Si el token de acceso venció, renueva la sesión y lo repite. Si la sesión ya
 * no sirve, borra los tokens y la web vuelve al ingreso.
 */
async function exchange(method: Method, path: string, options: Options<z.ZodType>): Promise<Response> {
  const sent = options.public ? null : getTokens();
  let response = await send(method, path, options.body, sent);

  if (response.status === 401 && sent) {
    let error = await errorOf(response);
    if (error.code === 'TOKEN_EXPIRED') {
      try {
        // Si otra pestaña ya la renovó, alcanza con repetir el pedido.
        const current = getTokens();
        const renewed = current && current.accessToken !== sent.accessToken ? current : await refresh(sent);
        // Eligió otra empresa en otro lado: repetirlo lo haría en esa, sin que se dé cuenta (A-04).
        if (companyIdOf(renewed) !== companyIdOf(sent)) {
          throw new ApiError(409, 'COMPANY_CHANGED', t('errors.companyChanged'));
        }
        response = await send(method, path, options.body, renewed);
        if (response.status === 401) error = await errorOf(response);
      } catch (failure) {
        if (!(failure instanceof ApiError) || failure.status !== 401) throw failure;
        error = failure;
      }
    }
    if (response.status === 401) {
      setTokens(null);
      throw error;
    }
  }

  if (!response.ok) throw await errorOf(response);
  return response;
}

/** Un pedido con su sesión; la respuesta se valida con `schema`. */
export async function request<S extends z.ZodType>(
  method: Method,
  path: string,
  options: Options<S> = {},
): Promise<z.output<S>> {
  const response = await exchange(method, path, options);
  if (!options.schema) return undefined as z.output<S>;
  return options.schema.parse(await response.json());
}

/** Un archivo de la API, por ejemplo un Excel. */
export const download = async (path: string): Promise<Blob> => (await exchange('GET', path, {})).blob();

/** Arma la query sin los filtros vacíos. */
export function query(params: Record<string, string | number | boolean | undefined>): string {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== '');
  return entries.length === 0 ? '' : `?${new URLSearchParams(entries.map(([key, value]) => [key, String(value)]))}`;
}
