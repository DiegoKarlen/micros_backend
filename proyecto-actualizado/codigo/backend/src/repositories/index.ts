import type { PrismaClient } from '../generated/prisma/client';
import { createChangeLogRepository, type ChangeLogRepository } from './change-log.repository';
import { createCompanyRepository, type CompanyRepository } from './company.repository';
import { createHealthRepository, type HealthRepository } from './health.repository';
import { createLoginAttemptRepository, type LoginAttemptRepository } from './login-attempt.repository';
import { createMemberRepository, type MemberRepository } from './member.repository';
import { createCompanyAccessRepository, type CompanyAccessRepository } from './company-access.repository';
import { createParameterRepository, type ParameterRepository } from './parameter.repository';
import { createPasswordResetRepository, type PasswordResetRepository } from './password-reset.repository';
import { createSessionRepository, type SessionRepository } from './session.repository';
import { createTransactions, type Transactions } from './transaction';
import { createUserRepository, type UserRepository } from './user.repository';

/** Todos los repositories, armados con el cliente único de Prisma. */
export interface Repositories {
  health: HealthRepository;
  users: UserRepository;
  companyAccess: CompanyAccessRepository;
  sessions: SessionRepository;
  loginAttempts: LoginAttemptRepository;
  passwordResets: PasswordResetRepository;
  companies: CompanyRepository;
  members: MemberRepository;
  changeLog: ChangeLogRepository;
  parameters: ParameterRepository;
  /** Para que un service junte varias escrituras en una transacción. */
  transactions: Transactions;
}

export function createRepositories(prisma: PrismaClient): Repositories {
  return {
    health: createHealthRepository(prisma),
    users: createUserRepository(prisma),
    companyAccess: createCompanyAccessRepository(prisma),
    sessions: createSessionRepository(prisma),
    loginAttempts: createLoginAttemptRepository(prisma),
    passwordResets: createPasswordResetRepository(prisma),
    companies: createCompanyRepository(prisma),
    members: createMemberRepository(prisma),
    changeLog: createChangeLogRepository(prisma),
    parameters: createParameterRepository(prisma),
    transactions: createTransactions(prisma),
  };
}
