import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { authApi } from '../api/auth';
import { companyIdOf, getTokens, onTokensChange, setTokens, userIdOf } from '../api/tokens';
import { SessionContext, type Session } from './session';

/** La sesión sale de los tokens guardados: si cambian, acá o en otra pestaña, cambia toda la web. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const open = useSyncExternalStore(onTokensChange, () => getTokens() !== null);
  const userId = useSyncExternalStore(onTokensChange, () => userIdOf(getTokens()));
  const companyId = useSyncExternalStore(onTokensChange, () => companyIdOf(getTokens()));
  const me = useQuery({ queryKey: ['me', userId], queryFn: authApi.me, enabled: open });

  // Al salir no queda en memoria nada de lo que vio esa persona.
  useEffect(() => {
    if (!open) queryClient.clear();
  }, [open, queryClient]);

  const session: Session = {
    open,
    me: open ? me.data : undefined,
    company: open ? me.data?.companies.find((company) => company.id === companyId) : undefined,
    error: me.error,
    retry: () => void me.refetch(),
    async login(body) {
      const { tokens, me: mine } = await authApi.login(body);
      queryClient.setQueryData(['me', userIdOf(tokens)], mine);
      setTokens(tokens);
    },
    async selectCompany(id) {
      const { tokens, me: mine } = await authApi.selectCompany(id);
      queryClient.setQueryData(['me', userIdOf(tokens)], mine);
      setTokens(tokens);
    },
    async logout() {
      // Aunque la API no conteste, en este navegador la sesión se cierra igual.
      await authApi.logout().catch(() => undefined);
      setTokens(null);
    },
  };
  return <SessionContext value={session}>{children}</SessionContext>;
}
