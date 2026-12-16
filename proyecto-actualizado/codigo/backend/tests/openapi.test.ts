import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildOpenApiDocument } from '../src/lib/openapi';

describe('buildOpenApiDocument', () => {
  it('documents the body, inline schemas and the shared error format', () => {
    const body = z.object({ name: z.string() });
    const document = buildOpenApiDocument(
      [
        {
          method: 'post',
          path: '/things',
          tag: 'Things',
          summary: 'Crea una cosa',
          body,
          responses: {
            201: { description: 'Creada', schema: z.object({ id: z.string() }) },
            204: { description: 'Nada' },
          },
        },
      ],
      '1.0.0',
    );

    const operation = document.paths['/things']!.post;
    expect(operation).toMatchObject({
      tags: ['Things'],
      requestBody: { content: { 'application/json': { schema: { properties: { name: { type: 'string' } } } } } },
      responses: {
        201: { content: { 'application/json': { schema: { type: 'object' } } } },
        204: { description: 'Nada' },
        default: { content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
      },
    });
    expect(operation).not.toHaveProperty(['responses', '204', 'content']);
  });
});
