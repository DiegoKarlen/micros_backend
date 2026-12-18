import { Router } from 'express';
import {
  createVehicleRequestSchema,
  updateVehicleRequestSchema,
  vehicleListSchema,
  vehicleSchema,
} from '@micros/shared';
import { createVehicleController } from '../controllers/vehicle.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /vehicles (doc 8, módulo 7): los vehículos de la empresa activa (E-03). */
export function createVehicleRouter(services: Services): Router {
  const controller = createVehicleController(services.vehicles);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('vehicle.list'), controller.list);
  router.post('/', can('vehicle.create'), controller.create);
  router.get('/:id', can('vehicle.read'), controller.get);
  router.patch('/:id', can('vehicle.update'), controller.update);
  router.post('/:id/deactivate', can('vehicle.deactivate'), controller.deactivate);
  router.post('/:id/activate', can('vehicle.activate'), controller.activate);
  return router;
}

const TAG = 'Vehículos';
const plateTaken = { 409: { description: 'LICENSE_PLATE_TAKEN: ya hay un vehículo con esa matrícula en la empresa' } };

export const vehicleDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/vehicles',
    tag: TAG,
    summary: 'Los vehículos de la empresa, por matrícula, con filtro de activos y paginado (E-03).',
    auth: true,
    responses: { 200: { description: 'Vehículos', schema: vehicleListSchema } },
  },
  {
    method: 'post',
    path: '/vehicles',
    tag: TAG,
    summary:
      'Crea un vehículo con matrícula, lugares y conductor habitual (un conductor activo de la empresa). También desde el asistente de recorrido (E-03).',
    auth: true,
    body: createVehicleRequestSchema,
    responses: { 201: { description: 'Vehículo creado', schema: vehicleSchema }, ...plateTaken },
  },
  {
    method: 'get',
    path: '/vehicles/{id}',
    tag: TAG,
    summary: 'Un vehículo (E-03). Uno de otra empresa responde 404 (RN-08).',
    auth: true,
    responses: { 200: { description: 'El vehículo', schema: vehicleSchema } },
  },
  {
    method: 'patch',
    path: '/vehicles/{id}',
    tag: TAG,
    summary: 'Cambia matrícula, lugares o conductor habitual; regularDriverId null lo saca (E-03).',
    auth: true,
    body: updateVehicleRequestSchema,
    responses: { 200: { description: 'Vehículo actualizado', schema: vehicleSchema }, ...plateTaken },
  },
  {
    method: 'post',
    path: '/vehicles/{id}/deactivate',
    tag: TAG,
    summary: 'Lo desactiva: un vehículo nunca se borra (RN-33).',
    auth: true,
    responses: { 200: { description: 'Vehículo desactivado', schema: vehicleSchema } },
  },
  {
    method: 'post',
    path: '/vehicles/{id}/activate',
    tag: TAG,
    summary: 'Lo vuelve a activar (E-03).',
    auth: true,
    responses: { 200: { description: 'Vehículo activo', schema: vehicleSchema } },
  },
];
