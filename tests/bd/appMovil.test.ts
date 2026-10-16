/**
 * Rutas de la app del celular: dispositivos, hijos del padre y recorridos del día del conductor.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();
let datos: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let otra: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let paradaHijoDos: { id: string };

type Quien = { id: string; tokenVersion: number };
const como = (quien: Quien, empresaId = datos.empresa.id) => ({
  get: (ruta: string) => request(app).get(ruta).set('Authorization', tokenDe(quien)).set(HEADER_EMPRESA, empresaId),
  post: (ruta: string, cuerpo: object) => request(app).post(ruta).set('Authorization', tokenDe(quien)).send(cuerpo),
  delete: (ruta: string, cuerpo: object) => request(app).delete(ruta).set('Authorization', tokenDe(quien)).send(cuerpo),
});

// 2026-10-16 es viernes (5); el recorrido del escenario va de lunes a viernes
const VIERNES = '2026-10-16';
const SABADO = '2026-10-17';

beforeAll(async () => {
  datos = await crearEmpresaConDatos('AppMovil');
  otra = await crearEmpresaConDatos('AppOtra');
  // El segundo hijo sube en otra parada del mismo recorrido
  const prisma = obtenerPrisma();
  paradaHijoDos = await prisma.parada.create({
    data: { recorridoId: datos.recorrido.id, orden: 2, tipo: 'casa', direccion: 'Casa Valentina 999', lat: '-34.62', lng: '-58.42' },
  });
  await prisma.pasajeroRecorrido.updateMany({ where: { pasajeroId: datos.hijoDos.id }, data: { paradaId: paradaHijoDos.id } });
});

afterAll(desconectarPrisma);

describe('padre: mis hijos', () => {
  it('ve solo a sus hijos, cada uno con su parada y sin las de otros chicos', async () => {
    const respuesta = await como(datos.padreUno).get('/api/app/mis-hijos');

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toHaveLength(1);
    const [hijo] = respuesta.body;
    expect(hijo).toMatchObject({ id: datos.hijoUno.id });
    expect(hijo.recorridos).toEqual([
      expect.objectContaining({
        id: datos.recorrido.id,
        diasSemana: [1, 2, 3, 4, 5],
        parada: expect.objectContaining({ orden: 1, direccion: 'Casa 1' }),
        conductor: expect.objectContaining({ nombre: datos.conductor.nombre }),
      }),
    ]);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toContain('Casa Valentina 999');
    expect(texto).not.toContain(datos.hijoDos.id);
    expect(texto).not.toContain('paradas');
  });

  it('el otro padre ve su hijo con su propia parada', async () => {
    const respuesta = await como(datos.padreDos).get('/api/app/mis-hijos');
    expect(respuesta.body.map((h: { id: string }) => h.id)).toEqual([datos.hijoDos.id]);
    expect(respuesta.body[0].recorridos[0].parada.direccion).toBe('Casa Valentina 999');
  });

  it('un padre de otra empresa no ve nada de esta', async () => {
    const respuesta = await como(otra.padreUno, datos.empresa.id).get('/api/app/mis-hijos');
    expect(respuesta.status).toBe(403);
    const propia = await como(otra.padreUno, otra.empresa.id).get('/api/app/mis-hijos');
    expect(JSON.stringify(propia.body)).not.toContain(datos.hijoUno.id);
  });
});

describe('conductor: recorridos del día', () => {
  it('trae sus recorridos del día con las paradas en orden y los pasajeros de cada una', async () => {
    const respuesta = await como(datos.conductor).get(`/api/app/recorridos-del-dia?fecha=${VIERNES}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.fecha).toBe(VIERNES);
    expect(respuesta.body.recorridos).toHaveLength(1);
    const [recorrido] = respuesta.body.recorridos;
    expect(recorrido.cantidadPasajeros).toBe(2);
    expect(recorrido.paradas.map((p: { orden: number }) => p.orden)).toEqual([1, 2]);
    expect(recorrido.paradas[0].pasajeros).toEqual([
      expect.objectContaining({ id: datos.hijoUno.id, ausente: false, padres: [expect.objectContaining({ nombre: datos.padreUno.nombre })] }),
    ]);
    expect(recorrido.paradas[1].pasajeros[0].id).toBe(datos.hijoDos.id);
  });

  it('un día que el recorrido no se hace no trae nada', async () => {
    const respuesta = await como(datos.conductor).get(`/api/app/recorridos-del-dia?fecha=${SABADO}`);
    expect(respuesta.body.recorridos).toEqual([]);
  });

  it('marca como ausente al pasajero con una ausencia ese día', async () => {
    await obtenerPrisma().ausencia.create({
      data: { pasajeroId: datos.hijoDos.id, recorridoId: null, fecha: new Date(`${VIERNES}T00:00:00Z`), avisadaPorId: datos.padreDos.id },
    });
    const respuesta = await como(datos.conductor).get(`/api/app/recorridos-del-dia?fecha=${VIERNES}`);
    const pasajeros = respuesta.body.recorridos[0].paradas.flatMap((p: { pasajeros: object[] }) => p.pasajeros);
    expect(pasajeros).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: datos.hijoDos.id, ausente: true }),
        expect.objectContaining({ id: datos.hijoUno.id, ausente: false }),
      ]),
    );
  });

  it('otro conductor de la misma empresa no ve recorridos ajenos', async () => {
    const otroConductor = await crearUsuario('otro-conductor', [{ empresaId: datos.empresa.id, rol: 'conductor' }]);
    const respuesta = await como(otroConductor).get(`/api/app/recorridos-del-dia?fecha=${VIERNES}`);
    expect(respuesta.body.recorridos).toEqual([]);
  });

  it('valida la fecha', async () => {
    expect((await como(datos.conductor).get('/api/app/recorridos-del-dia?fecha=16-10-2026')).status).toBe(400);
  });
});

describe('dispositivos', () => {
  it('registra el token, lo pasa al último usuario que lo usa y solo su dueño lo borra', async () => {
    const tokenPush = `ExponentPushToken[${sufijo()}${sufijo()}]`;

    const alta = await como(datos.padreUno).post('/api/dispositivos', { plataforma: 'android', tokenPush });
    expect(alta.status).toBe(201);
    expect((await obtenerPrisma().dispositivo.findUniqueOrThrow({ where: { tokenPush } })).usuarioId).toBe(datos.padreUno.id);

    // El mismo celular, ahora con otro usuario
    await como(datos.padreDos).post('/api/dispositivos', { plataforma: 'android', tokenPush });
    expect((await obtenerPrisma().dispositivo.findUniqueOrThrow({ where: { tokenPush } })).usuarioId).toBe(datos.padreDos.id);

    expect((await como(datos.padreUno).delete('/api/dispositivos', { tokenPush })).status).toBe(404);
    expect((await como(datos.padreDos).delete('/api/dispositivos', { tokenPush })).status).toBe(204);
    expect(await obtenerPrisma().dispositivo.findUnique({ where: { tokenPush } })).toBeNull();
  });

  it('valida la plataforma y el token', async () => {
    expect((await como(datos.padreUno).post('/api/dispositivos', { plataforma: 'windows', tokenPush: 'x'.repeat(20) })).status).toBe(400);
    expect((await como(datos.padreUno).post('/api/dispositivos', { plataforma: 'android', tokenPush: 'corto' })).status).toBe(400);
  });
});
