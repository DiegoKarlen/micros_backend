import { z } from 'zod';
import { errorResponseSchema } from '@micros/shared';

export interface RouteDoc {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Ruta relativa a /api/v1, con parámetros como `{id}`. */
  path: string;
  tag: string;
  summary: string;
  /** Necesita sesión (`Authorization: Bearer <token de acceso>`). */
  auth?: boolean;
  body?: z.ZodType;
  responses: Record<number, { description: string; schema?: z.ZodType }>;
}

type JsonSchema = Record<string, unknown>;

/**
 * Pasa un esquema Zod a JSON Schema (OpenAPI 3.1 usa JSON Schema 2020-12).
 * Los esquemas con `.meta({ id })` quedan como componentes reutilizables.
 */
function toSchema(
  schema: z.ZodType,
  components: Record<string, JsonSchema>,
  io: 'input' | 'output' = 'output',
): JsonSchema {
  const id = z.globalRegistry.get(schema)?.id;
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', unrepresentable: 'any', io }) as JsonSchema;
  delete json.$schema;
  if (!id) return json;
  delete json.id;
  components[id] = json;
  return { $ref: `#/components/schemas/${id}` };
}

/** Arma el documento OpenAPI de la API a partir de los esquemas Zod de @micros/shared. */
export function buildOpenApiDocument(routes: RouteDoc[], version: string) {
  const components: Record<string, JsonSchema> = {};
  const paths: Record<string, Record<string, unknown>> = {};
  const errorSchema = toSchema(errorResponseSchema, components);

  for (const route of routes) {
    const responses: Record<string, unknown> = {};
    for (const [status, response] of Object.entries(route.responses)) {
      responses[status] = {
        description: response.description,
        ...(response.schema && { content: { 'application/json': { schema: toSchema(response.schema, components) } } }),
      };
    }
    responses.default = {
      description: 'Error con el formato del doc 8',
      content: { 'application/json': { schema: errorSchema } },
    };
    paths[route.path] ??= {};
    paths[route.path]![route.method] = {
      tags: [route.tag],
      summary: route.summary,
      ...(route.auth && { security: [{ bearerAuth: [] }] }),
      ...(route.body && {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: toSchema(route.body, components, 'input') } },
        },
      }),
      responses,
    };
  }

  return {
    openapi: '3.1.0',
    info: { title: 'MICROS API', version },
    servers: [{ url: '/api/v1' }],
    paths,
    components: {
      schemas: components,
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
  };
}
