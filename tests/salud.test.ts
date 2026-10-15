import request from 'supertest';
import { crearApp } from '../src/app';

describe('GET /health', () => {
  it('responde estado ok', async () => {
    const respuesta = await request(crearApp()).get('/health');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.estado).toBe('ok');
    expect(typeof respuesta.body.fecha).toBe('string');
  });
});
