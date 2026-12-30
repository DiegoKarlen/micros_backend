import {
  createPassengerResponseSchema,
  invitationLinkResponseSchema,
  invitationListSchema,
  passengerDetailSchema,
  passengerListSchema,
  passengerSchema,
  weeklyPlanSchema,
  type CreateInvitationRequest,
  type CreatePassengerRequest,
  type InvitationStatus,
  type PassengerStatus,
  type SetDocumentRequest,
  type SetWeeklyPlanRequest,
  type UpdatePassengerRequest,
} from '@micros/shared';
import { query, request } from './client';

type Filters = { status?: PassengerStatus; destinationId?: string; page?: number; pageSize?: number };

const list = (filters: Filters) => request('GET', `/passengers${query(filters)}`, { schema: passengerListSchema });

export const passengersApi = {
  list,
  /** Cuántos hay en cada estado, para los filtros. */
  counts: async (destinationId: string) => {
    const count = async (status: PassengerStatus) => (await list({ status, destinationId, pageSize: 1 })).total;
    const [waiting, ready, inactive] = await Promise.all([
      count('WAITING_FOR_FAMILY'),
      count('READY'),
      count('INACTIVE'),
    ]);
    return { WAITING_FOR_FAMILY: waiting, READY: ready, INACTIVE: inactive };
  },
  get: (id: string) => request('GET', `/passengers/${id}`, { schema: passengerDetailSchema }),
  create: (body: CreatePassengerRequest) =>
    request('POST', '/passengers', { body, schema: createPassengerResponseSchema }),
  update: (id: string, body: UpdatePassengerRequest) =>
    request('PATCH', `/passengers/${id}`, { body, schema: passengerSchema }),
  deactivate: (id: string) => request('DELETE', `/passengers/${id}`),
  activate: (id: string) => request('POST', `/passengers/${id}/activate`, { schema: passengerSchema }),
  setDocument: (id: string, body: SetDocumentRequest) =>
    request('PUT', `/passengers/${id}/document`, { body, schema: passengerSchema }),
  weeklyPlan: (id: string) => request('GET', `/passengers/${id}/weekly-plan`, { schema: weeklyPlanSchema }),
  /** Reemplaza el plan entero (R-09). */
  setWeeklyPlan: (id: string, body: SetWeeklyPlanRequest) =>
    request('PUT', `/passengers/${id}/weekly-plan`, { body, schema: weeklyPlanSchema }),
  removeFamilyMember: (id: string, userId: string) => request('DELETE', `/passengers/${id}/family-members/${userId}`),
};

export const invitationsApi = {
  /** Las invitaciones de la empresa en un estado (E-08). */
  list: (filters: { status: InvitationStatus; page: number }) =>
    request('GET', `/invitations${query(filters)}`, { schema: invitationListSchema }),
  create: (body: CreateInvitationRequest) =>
    request('POST', '/invitations', { body, schema: invitationLinkResponseSchema }),
  /** Da un link nuevo: el anterior deja de servir (RN-02). */
  resend: (id: string) => request('POST', `/invitations/${id}/resend`, { schema: invitationLinkResponseSchema }),
  cancel: (id: string) => request('DELETE', `/invitations/${id}`),
};
