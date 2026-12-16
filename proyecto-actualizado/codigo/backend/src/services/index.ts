import type { Config } from '../config/env';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { Mailer } from '../lib/mailer';
import { createAccessTokens } from '../lib/tokens';
import type { Repositories } from '../repositories';
import { createAccountService, type AccountService } from './account.service';
import { createAuthService, type AuthService } from './auth.service';
import { createHealthService, type HealthService } from './health.service';
import { createSessionService, type SessionService } from './session.service';

/** Todos los services. Reciben los repositories; nunca el cliente de Prisma. */
export interface Services {
  health: HealthService;
  sessions: SessionService;
  accounts: AccountService;
  auth: AuthService;
}

export interface ServiceDeps {
  config: Pick<Config, 'JWT_SECRET' | 'PASSWORD_RESET_URL'>;
  mailer: Mailer;
  logger: Logger;
  clock: Clock;
}

export function createServices(repositories: Repositories, deps: ServiceDeps): Services {
  const { users, memberships, loginAttempts, passwordResets } = repositories;
  const sessions = createSessionService({
    sessions: repositories.sessions,
    users,
    accessTokens: createAccessTokens(deps.config.JWT_SECRET),
    clock: deps.clock,
  });
  const accounts = createAccountService({ users, memberships, sessions: repositories.sessions, clock: deps.clock });
  const auth = createAuthService({
    users,
    loginAttempts,
    passwordResets,
    sessions,
    accounts,
    mailer: deps.mailer,
    logger: deps.logger,
    clock: deps.clock,
    passwordResetUrl: deps.config.PASSWORD_RESET_URL,
  });
  return { health: createHealthService(repositories.health), sessions, accounts, auth };
}
