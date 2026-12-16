import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorResponseSchema } from '@micros/shared';
import '../src/lib/zod';
import { AppError, messages, notFound } from '../src/lib/errors';
import { errorHandler, notFoundHandler, zodFields } from '../src/middleware/error-handler';
import { requestContext } from '../src/middleware/request-context';
import { memoryLogger } from './helpers/app';

const bodySchema = z.object({ name: z.string().min(1), age: z.number().int() });

function appWith(route: express.RequestHandler) {
  const { logger, lines } = memoryLogger();
  const app = express();
  app.use(requestContext(logger));
  app.use(express.json({ limit: '1kb' }));
  app.post('/thing', route);
  app.get('/thing', route);
  app.use(notFoundHandler);
  app.use(errorHandler(logger));
  return { app, lines };
}

describe('AppError', () => {
  it('keeps status, code, message and fields', () => {
    const error = new AppError(409, 'TRIP_IN_PROGRESS', 'Ya hay un viaje en curso.', { routeId: 'En curso' });
    expect(error).toBeInstanceOf(Error);
    // El nombre sale en el log de los errores inesperados.
    expect(error.name).toBe('AppError');
    expect(error).toMatchObject({ status: 409, code: 'TRIP_IN_PROGRESS', message: 'Ya hay un viaje en curso.' });
    expect(error.fields).toEqual({ routeId: 'En curso' });
  });

  it('has a shortcut for 404', () => {
    expect(notFound()).toMatchObject({ status: 404, code: 'NOT_FOUND', message: messages.notFound });
  });
});

describe('error handler', () => {
  it('[UX-09] answers an AppError with the doc 8 format and its message for the user', async () => {
    const { app } = appWith(() => {
      throw new AppError(409, 'TRIP_IN_PROGRESS', 'Ya hay un viaje en curso para este recorrido.');
    });
    const response = await request(app).get('/thing');

    expect(response.status).toBe(409);
    expect(errorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'TRIP_IN_PROGRESS', message: 'Ya hay un viaje en curso para este recorrido.' },
    });
  });

  it('[UX-09] answers a Zod error with 400 VALIDATION_ERROR and one message per field', async () => {
    const { app } = appWith((req, res) => {
      res.json(bodySchema.parse(req.body));
    });
    const response = await request(app).post('/thing').send({ name: '', age: 'ten' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.message).toBe(messages.validation);
    expect(Object.keys(response.body.error.fields)).toEqual(['name', 'age']);
  });

  it('answers malformed JSON with 400 INVALID_JSON', async () => {
    const { app } = appWith((_req, res) => {
      res.json({});
    });
    const response = await request(app).post('/thing').set('Content-Type', 'application/json').send('{"name":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code: 'INVALID_JSON', message: messages.invalidJson } });
  });

  it('answers a body over the limit with 413 PAYLOAD_TOO_LARGE', async () => {
    const { app } = appWith((_req, res) => {
      res.json({});
    });
    const response = await request(app)
      .post('/thing')
      .send({ name: 'x'.repeat(2000) });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('answers an unexpected error with a generic 500 and the requestId, and logs the detail', async () => {
    const { app, lines } = appWith(() => {
      throw new Error('database password is wrong');
    });
    const response = await request(app).get('/thing');

    expect(response.status).toBe(500);
    const requestId = response.headers['x-request-id'];
    expect(response.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: messages.internal, requestId } });
    expect(JSON.stringify(response.body)).not.toContain('password');
    const logged = lines.find((line) => line.msg === 'unhandled error');
    expect(logged).toMatchObject({ requestId, err: { message: 'database password is wrong' } });
  });

  it('treats an AppError with a 5xx status as a server error', async () => {
    const { app } = appWith(() => {
      throw new AppError(503, 'MAPS_DOWN', 'detalle interno');
    });
    const response = await request(app).get('/thing');

    expect(response.status).toBe(503);
    expect(response.body.error).toMatchObject({ code: 'MAPS_DOWN', message: messages.internal });
  });

  it('[UX-09] answers an unknown route with 404 NOT_FOUND', async () => {
    const { app } = appWith((_req, res) => {
      res.json({});
    });
    const response = await request(app).get('/nothing-here');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'NOT_FOUND', message: messages.notFound } });
  });
});

describe('zodFields', () => {
  it('keeps the first message of each field and uses "_" for the whole object', () => {
    const schema = z.object({ a: z.string().min(3).max(1) }).refine(() => false, { message: 'Todo mal' });
    const result = schema.safeParse({ a: 'xy' });
    expect(result.success).toBe(false);

    const fields = zodFields(result.error!);
    expect(Object.keys(fields)).toEqual(['a', '_']);
    expect(fields.a).toBe(result.error!.issues[0]!.message);
    expect(fields._).toBe('Todo mal');
  });
});
