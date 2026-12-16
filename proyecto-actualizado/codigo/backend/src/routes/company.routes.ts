import { Router } from 'express';
import {
  companySchema,
  companySessionResponseSchema,
  registerCompanyRequestSchema,
  updateCompanyRequestSchema,
} from '@micros/shared';
import { createCompanyController } from '../controllers/company.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /companies (doc 8, módulo 4). */
export function createCompanyRouter(services: Services): Router {
  const controller = createCompanyController(services.companies);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.post('/', controller.register);
  router.get('/current', authorize(services.permissions, 'company.read'), controller.getCurrent);
  router.patch('/current', authorize(services.permissions, 'company.update'), controller.updateCurrent);
  return router;
}

const TAG = 'Empresas';

export const companyDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/companies',
    tag: TAG,
    summary:
      'Registra una empresa. Quien la registra queda como su primer administrador, la empresa arranca en prueba gratis y pasa a ser la empresa activa (P-01, P-14, RN-01, D-42).',
    auth: true,
    body: registerCompanyRequestSchema,
    responses: { 201: { description: 'Empresa creada, con tokens nuevos', schema: companySessionResponseSchema } },
  },
  {
    method: 'get',
    path: '/companies/current',
    tag: TAG,
    summary: 'Datos de la empresa activa (E-01). Administrador y conductor.',
    auth: true,
    responses: {
      200: { description: 'La empresa', schema: companySchema },
      409: { description: 'Todavía no eligió empresa (COMPANY_REQUIRED)' },
    },
  },
  {
    method: 'patch',
    path: '/companies/current',
    tag: TAG,
    summary: 'Cambia nombre, contacto, país y zona horaria de la empresa activa (E-01). Solo administradores.',
    auth: true,
    body: updateCompanyRequestSchema,
    responses: { 200: { description: 'Empresa actualizada', schema: companySchema } },
  },
];
