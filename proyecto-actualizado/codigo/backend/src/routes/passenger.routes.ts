import { Router } from 'express';
import {
  absenceListSchema,
  absenceSchema,
  addressByDateListSchema,
  attendanceSchema,
  createAbsenceRequestSchema,
  createAbsenceResponseSchema,
  createAddressByDateRequestSchema,
  createAddressByDateResponseSchema,
  updateAbsenceRequestSchema,
  createPassengerRequestSchema,
  createPassengerResponseSchema,
  familyMemberListSchema,
  passengerDetailSchema,
  passengerListSchema,
  passengerSchema,
  setDocumentRequestSchema,
  setWeeklyPlanRequestSchema,
  updatePassengerRequestSchema,
  weeklyPlanSchema,
} from '@micros/shared';
import { createPassengerController } from '../controllers/passenger.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /passengers (doc 8, módulo 9): los pasajeros de la empresa activa; la familia ve solo los suyos. */
export function createPassengerRouter(services: Services): Router {
  const controller = createPassengerController(services.passengers, services.weeklyPlans, services.absences);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('passenger.list'), controller.list);
  router.post('/', can('passenger.create'), controller.create);
  router.get('/:id', can('passenger.read'), controller.get);
  router.patch('/:id', can('passenger.update'), controller.update);
  router.delete('/:id', can('passenger.deactivate'), controller.deactivate);
  router.post('/:id/activate', can('passenger.activate'), controller.activate);
  router.put('/:id/document', can('passenger.setDocument'), controller.setDocument);
  router.get('/:id/family-members', can('passenger.listFamilyMembers'), controller.listFamilyMembers);
  router.delete('/:id/family-members/:userId', can('passenger.removeFamilyMember'), controller.removeFamilyMember);
  router.get('/:id/weekly-plan', can('passenger.readWeeklyPlan'), controller.getWeeklyPlan);
  router.put('/:id/weekly-plan', can('passenger.setWeeklyPlan'), controller.setWeeklyPlan);
  router.get('/:id/addresses-by-date', can('addressByDate.list'), controller.listAddressesByDate);
  router.post('/:id/addresses-by-date', can('addressByDate.create'), controller.createAddressByDate);
  router.delete('/:id/addresses-by-date/:changeId', can('addressByDate.cancel'), controller.cancelAddressByDate);
  router.get('/:id/absences', can('absence.list'), controller.listAbsences);
  router.get('/:id/attendance', can('passenger.attendance'), controller.attendance);
  router.post('/:id/absences', can('absence.create'), controller.createAbsence);
  router.patch('/:id/absences/:absenceId', can('absence.update'), controller.updateAbsence);
  router.delete('/:id/absences/:absenceId', can('absence.cancel'), controller.cancelAbsence);
  return router;
}

const TAG = 'Pasajeros';
const inactive = 'PASSENGER_INACTIVE: está dado de baja; primero se reactiva';

export const passengerDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/passengers',
    tag: TAG,
    summary:
      'Los pasajeros por apellido, con filtros por estado y destino, paginado. La familia ve solo los suyos (E-12, F-03, RN-26).',
    auth: true,
    responses: { 200: { description: 'Pasajeros', schema: passengerListSchema } },
  },
  {
    method: 'post',
    path: '/passengers',
    tag: TAG,
    summary:
      'Alta: nombre, destino, ida y vuelta, y el contacto de un responsable (familia nueva) o la familia de un hermano. No pide documento ni domicilio: queda esperando a la familia (E-04, E-06).',
    auth: true,
    body: createPassengerRequestSchema,
    responses: {
      201: {
        description: 'El pasajero y, si hay a quién invitar, el link para mandar',
        schema: createPassengerResponseSchema,
      },
    },
  },
  {
    method: 'get',
    path: '/passengers/{id}',
    tag: TAG,
    summary:
      'La ficha: datos, domicilios, familia e invitaciones (E-15). Un autorizado no recibe documento, domicilios ni familia (RN-25).',
    auth: true,
    responses: { 200: { description: 'La ficha', schema: passengerDetailSchema } },
  },
  {
    method: 'patch',
    path: '/passengers/{id}',
    tag: TAG,
    summary: 'Cambia nombre, destino por defecto, ida y vuelta (E-15).',
    auth: true,
    body: updatePassengerRequestSchema,
    responses: {
      200: { description: 'Pasajero actualizado', schema: passengerSchema },
      409: { description: inactive },
    },
  },
  {
    method: 'delete',
    path: '/passengers/{id}',
    tag: TAG,
    summary: 'Baja lógica: sale de sus recorridos y la familia deja de verlo. El historial queda (E-16, RN-14).',
    auth: true,
    responses: { 204: { description: 'Dado de baja' } },
  },
  {
    method: 'post',
    path: '/passengers/{id}/activate',
    tag: TAG,
    summary:
      'Reactiva al mismo pasajero, con su documento, su familia y su historial. No vuelve solo a sus recorridos (E-19).',
    auth: true,
    responses: { 200: { description: 'El pasajero', schema: passengerSchema } },
  },
  {
    method: 'put',
    path: '/passengers/{id}/document',
    tag: TAG,
    summary: 'Carga o cambia el documento, obligatorio y único en la empresa (F-16, E-13, RN-20).',
    auth: true,
    body: setDocumentRequestSchema,
    responses: {
      200: { description: 'Pasajero actualizado', schema: passengerSchema },
      409: { description: `DOCUMENT_TAKEN: ya lo tiene otro pasajero de la empresa. ${inactive}` },
    },
  },
  {
    method: 'get',
    path: '/passengers/{id}/family-members',
    tag: TAG,
    summary: 'Los responsables y autorizados del pasajero (F-14, E-07).',
    auth: true,
    responses: { 200: { description: 'La familia', schema: familyMemberListSchema } },
  },
  {
    method: 'delete',
    path: '/passengers/{id}/family-members/{userId}',
    tag: TAG,
    summary: 'Quita a un autorizado; a un responsable, solo la empresa. Deja de ver al pasajero enseguida (F-14).',
    auth: true,
    responses: { 204: { description: 'Quitado' } },
  },
  {
    method: 'get',
    path: '/passengers/{id}/weekly-plan',
    tag: TAG,
    summary: 'El plan semanal: domicilio y destino por día y sentido (R-09, RN-24).',
    auth: true,
    responses: { 200: { description: 'El plan', schema: weeklyPlanSchema } },
  },
  {
    method: 'put',
    path: '/passengers/{id}/weekly-plan',
    tag: TAG,
    summary:
      'Carga o reemplaza el plan entero, con domicilios ya aceptados de la familia. Sin destinationId vale el destino del pasajero (R-09, F-16, E-13).',
    auth: true,
    body: setWeeklyPlanRequestSchema,
    responses: { 200: { description: 'El plan', schema: weeklyPlanSchema }, 409: { description: inactive } },
  },
  {
    method: 'get',
    path: '/passengers/{id}/addresses-by-date',
    tag: TAG,
    summary: 'Los cambios de domicilio por fecha desde hoy. La familia, la empresa y el conductor del chico (F-19).',
    auth: true,
    responses: { 200: { description: 'Los cambios', schema: addressByDateListSchema } },
  },
  {
    method: 'post',
    path: '/passengers/{id}/addresses-by-date',
    tag: TAG,
    summary:
      'Otro domicilio ya aceptado de la familia para un día (sin endDate) o un rango, de ida, de vuelta o los dos. Sin aprobación; reemplaza lo que hubiera ese día y sentido. Hoy, solo si el viaje no empezó (F-19, RN-27).',
    auth: true,
    body: createAddressByDateRequestSchema,
    responses: {
      201: {
        description: 'Un cambio por día y sentido; con notice si el viaje de hoy ya había empezado',
        schema: createAddressByDateResponseSchema,
      },
      409: { description: `${inactive}. ADDRESS_BY_DATE_TOO_LATE: solo hoy y el viaje ya empezó` },
    },
  },
  {
    method: 'delete',
    path: '/passengers/{id}/addresses-by-date/{changeId}',
    tag: TAG,
    summary: 'Cancela un día y sentido, hasta que empieza el viaje de ese día (F-19).',
    auth: true,
    responses: {
      204: { description: 'Cancelado' },
      409: { description: 'ADDRESS_BY_DATE_TOO_LATE: el viaje de ese día ya empezó' },
    },
  },
  {
    method: 'get',
    path: '/passengers/{id}/absences',
    tag: TAG,
    summary: 'Las ausencias que siguen desde hoy. La familia, la empresa y el conductor del chico (F-11, V-11).',
    auth: true,
    responses: { 200: { description: 'Las ausencias', schema: absenceListSchema } },
  },
  {
    method: 'post',
    path: '/passengers/{id}/absences',
    tag: TAG,
    summary:
      'Avisa que no viaja: un día (sin endDate) o un rango, de ida, de vuelta o todo el día. La familia (FAMILY) o la empresa (COMPANY, R-11). Desde hoy (F-11).',
    auth: true,
    body: createAbsenceRequestSchema,
    responses: {
      201: { description: 'La ausencia; con notice si hoy ya era tarde (RN-46)', schema: createAbsenceResponseSchema },
      409: { description: inactive },
    },
  },
  {
    method: 'patch',
    path: '/passengers/{id}/absences/{absenceId}',
    tag: TAG,
    summary: 'Acorta un rango: una fecha hasta anterior a la que tiene, desde hoy y no antes de la fecha desde (F-11).',
    auth: true,
    body: updateAbsenceRequestSchema,
    responses: { 200: { description: 'La ausencia', schema: absenceSchema } },
  },
  {
    method: 'delete',
    path: '/passengers/{id}/absences/{absenceId}',
    tag: TAG,
    summary: '«Sí viaja»: la cancela. Si ya había empezado, los días que pasaron quedan y termina ayer (F-11, RN-46).',
    auth: true,
    responses: { 204: { description: 'Cancelada' } },
  },
  {
    method: 'get',
    path: '/passengers/{id}/attendance',
    tag: TAG,
    summary:
      'Asistencia en un período (from y to, incluidos): en qué viajes subió, no estaba o no viajaba, sus ausencias y los totales. Solo la empresa (H-03).',
    auth: true,
    responses: { 200: { description: 'La asistencia', schema: attendanceSchema } },
  },
];
