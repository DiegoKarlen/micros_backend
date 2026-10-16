import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { crearApp } from '../src/app';
import { contextoSolicitud } from '../src/middleware/contextoSolicitud';
import { manejadorErrores } from '../src/middleware/manejadorErrores';
import { validar } from '../src/middleware/validar';
import { ErrorHttp } from '../src/utils/errores';

function appDePrueba() {
  const app = express();
  app.use(contextoSolicitud);
  app.use(express.json());
  app.get('/roto', () => {
    throw new Error('detalle interno con datos sensibles');
  });
  app.get('/prohibido', () => {
    throw new ErrorHttp(403, 'No podés', 'SIN_PERMISO');
  });
  app.post('/validado', validar({ body: z.object({ nombre: z.string().min(2) }) }), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(manejadorErrores);
  return app;
}

describe('manejador de errores', () => {
  let errorConsola: jest.SpyInstance;
  beforeEach(() => {
    errorConsola = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => errorConsola.mockRestore());

  it('responde 5xx genérico con requestId y deja el detalle en el log', async () => {
    const respuesta = await request(appDePrueba()).get('/roto');

    expect(respuesta.status).toBe(500);
    expect(respuesta.body).toEqual({ error: 'Error interno del servidor', requestId: respuesta.headers['x-request-id'] });
    expect(JSON.stringify(respuesta.body)).not.toContain('sensibles');
    const linea = JSON.parse(errorConsola.mock.calls[0][0] as string);
    expect(linea).toMatchObject({ nivel: 'error', requestId: respuesta.body.requestId, mensaje: 'detalle interno con datos sensibles' });
  });

  it('respeta el status y el código de ErrorHttp', async () => {
    const respuesta = await request(appDePrueba()).get('/prohibido');

    expect(respuesta.status).toBe(403);
    expect(respuesta.body).toEqual({ error: 'No podés', codigo: 'SIN_PERMISO' });
  });

  it('devuelve 400 con el detalle de Zod', async () => {
    const respuesta = await request(appDePrueba()).post('/validado').send({ nombre: 'a' });

    expect(respuesta.status).toBe(400);
    expect(respuesta.body.codigo).toBe('DATOS_INVALIDOS');
    expect(respuesta.body.detalles[0].campo).toBe('nombre');
  });

  it('devuelve 400 con JSON mal formado', async () => {
    const respuesta = await request(appDePrueba())
      .post('/validado')
      .set('Content-Type', 'application/json')
      .send('{"nombre":');

    expect(respuesta.status).toBe(400);
  });
});

describe('app', () => {
  it('agrega cabeceras de seguridad y el x-request-id', async () => {
    const respuesta = await request(crearApp()).get('/health');

    expect(respuesta.headers['x-content-type-options']).toBe('nosniff');
    expect(respuesta.headers['x-powered-by']).toBeUndefined();
    expect(respuesta.headers['x-request-id']).toBeDefined();
  });

  it('responde 404 en rutas inexistentes', async () => {
    const respuesta = await request(crearApp()).get('/api/no-existe');

    expect(respuesta.status).toBe(404);
    expect(respuesta.body.codigo).toBe('RUTA_INEXISTENTE');
  });

  it('pide sesión sin tocar la base cuando falta el token', async () => {
    const respuesta = await request(crearApp()).get('/api/perfil');

    expect(respuesta.status).toBe(401);
    expect(respuesta.body.codigo).toBe('NO_AUTENTICADO');
  });

  it('valida el login con Zod antes de buscar el usuario', async () => {
    const respuesta = await request(crearApp()).post('/api/auth/login').send({ email: 'no-es-email', contrasena: '' });

    expect(respuesta.status).toBe(400);
    expect(respuesta.body.codigo).toBe('DATOS_INVALIDOS');
  });
});
