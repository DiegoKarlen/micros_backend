import type { PrismaClient } from '../generated/prisma/client';
import { createHealthRepository, type HealthRepository } from './health.repository';
import { createLoginAttemptRepository, type LoginAttemptRepository } from './login-attempt.repository';
import { createMembershipRepository, type MembershipRepository } from './membership.repository';
import { createPasswordResetRepository, type PasswordResetRepository } from './password-reset.repository';
import { createSessionRepository, type SessionRepository } from './session.repository';
import { createUserRepository, type UserRepository } from './user.repository';

/** Todos los repositories, armados con el cliente único de Prisma. */
export interface Repositories {
  health: HealthRepository;
  users: UserRepository;
  memberships: MembershipRepository;
  sessions: SessionRepository;
  loginAttempts: LoginAttemptRepository;
  passwordResets: PasswordResetRepository;
}

export function createRepositories(prisma: PrismaClient): Repositories {
  return {
    health: createHealthRepository(prisma),
    users: createUserRepository(prisma),
    memberships: createMembershipRepository(prisma),
    sessions: createSessionRepository(prisma),
    loginAttempts: createLoginAttemptRepository(prisma),
    passwordResets: createPasswordResetRepository(prisma),
  };
}
