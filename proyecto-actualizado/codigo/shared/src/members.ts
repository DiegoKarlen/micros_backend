import { z } from 'zod';

/** Rol de un miembro de la empresa: administrador o conductor (tabla company_member, A-03). */
export const memberRoleSchema = z.enum(['ADMIN', 'DRIVER']);
export const memberStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const pageSchema = z.coerce.number({ error: 'La página tiene que ser un número.' }).int().min(1).default(1);
export const pageSizeSchema = z.coerce
  .number({ error: 'El tamaño de página tiene que ser un número.' })
  .int()
  .min(1)
  .max(100, 'Pedí como mucho 100 por página.')
  .default(50);

/** GET /members: filtros por rol y estado, paginado (E-02, doc 8). */
export const listMembersQuerySchema = z
  .object({
    role: memberRoleSchema.optional(),
    status: memberStatusSchema.optional(),
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .meta({ id: 'ListMembersQuery' });

/** Un miembro de la empresa: un rol de una persona en ella. */
export const memberSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string().nullable().describe('Nulo si la persona borró su cuenta'),
    phone: z.string(),
    role: memberRoleSchema,
    status: memberStatusSchema,
    deactivatedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'Member' });

/** Un recorrido asignado a un conductor. */
export const memberRouteSchema = z.object({
  id: z.string(),
  name: z.string(),
  direction: z.enum(['OUTBOUND', 'RETURN']),
  status: z.enum(['DRAFT', 'ACTIVE', 'INACTIVE']),
});

/** GET /members/:id: el miembro con sus recorridos asignados (E-02). */
export const memberDetailSchema = memberSchema
  .extend({ routes: z.array(memberRouteSchema) })
  .meta({ id: 'MemberDetail' });

/** GET /members: cada conductor con sus recorridos, para ver cuáles quedan sin conductor si se lo da de baja (E-02, RN-09); un administrador, vacío. */
export const memberListSchema = z
  .object({ data: z.array(memberDetailSchema), total: z.number().int() })
  .meta({ id: 'MemberList' });

/** PATCH /members/:id: cambia el rol o lo activa y desactiva (E-02, RN-07, RN-09). */
export const updateMemberRequestSchema = z
  .object({ role: memberRoleSchema.optional(), status: memberStatusSchema.optional() })
  .refine((body) => body.role !== undefined || body.status !== undefined, {
    message: 'Mandá el rol o el estado para cambiar.',
  })
  .meta({ id: 'UpdateMemberRequest' });

export type MemberRole = z.infer<typeof memberRoleSchema>;
export type MemberStatus = z.infer<typeof memberStatusSchema>;
export type ListMembersQuery = z.infer<typeof listMembersQuerySchema>;
export type Member = z.infer<typeof memberSchema>;
export type MemberRoute = z.infer<typeof memberRouteSchema>;
export type MemberDetail = z.infer<typeof memberDetailSchema>;
export type MemberList = z.infer<typeof memberListSchema>;
export type UpdateMemberRequest = z.infer<typeof updateMemberRequestSchema>;
