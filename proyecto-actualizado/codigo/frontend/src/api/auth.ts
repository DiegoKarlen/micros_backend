import {
  companySessionResponseSchema,
  meResponseSchema,
  sessionResponseSchema,
  type ForgotPasswordRequest,
  type LoginRequest,
  type ResetPasswordRequest,
} from '@micros/shared';
import { request } from './client';

export const authApi = {
  me: () => request('GET', '/me', { schema: meResponseSchema }),
  login: (body: LoginRequest) => request('POST', '/auth/login', { body, schema: sessionResponseSchema, public: true }),
  logout: () => request('POST', '/auth/logout'),
  selectCompany: (companyId: string) =>
    request('POST', '/auth/active-company', { body: { companyId }, schema: companySessionResponseSchema }),
  forgotPassword: (body: ForgotPasswordRequest) => request('POST', '/auth/forgot-password', { body, public: true }),
  resetPassword: (body: ResetPasswordRequest) => request('POST', '/auth/reset-password', { body, public: true }),
};
