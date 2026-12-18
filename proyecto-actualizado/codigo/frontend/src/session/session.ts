import type { LoginRequest, MeResponse, MyCompany } from '@micros/shared';
import { createContext, useContext } from 'react';

export type Session = {
  /** Si hay una sesión abierta en este navegador. */
  open: boolean;
  me: MeResponse | undefined;
  /** La empresa activa (A-04), o undefined si todavía no eligió. */
  company: MyCompany | undefined;
  error: Error | null;
  retry(): void;
  login(body: LoginRequest): Promise<void>;
  selectCompany(companyId: string): Promise<void>;
  logout(): Promise<void>;
};

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}

/** La empresa activa, en las pantallas que siempre tienen una. */
export function useCompany(): MyCompany {
  const { company } = useSession();
  if (!company) throw new Error('useCompany needs an active company');
  return company;
}
