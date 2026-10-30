/**
 * Viaje en vivo: iniciar, marcar pasajeros, posiciones, llegada y fin; ausencias de los
 * padres; qué ve cada uno (aislamiento entre empresas y entre padres) y Socket.IO.
 */
import type { AddressInfo } from 'node:net';
import { io as conectar, type Socket } from 'socket.io-client';
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { crearServidor } from '../../src/servidor';
import { diaIso, hoyEnZona } from '../../src/utils/fechas';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, crearUsuario, tokenDe } from './escenario';

const app = crearApp();
const HOY = hoyEnZona();
const prisma = () => obtenerPrisma();

type Quien = { id: string; tokenVersion: number };
type Datos = Awaited<ReturnType<typeof crearEmpresaConDatos>>;

const como = (quien: Quien, empresaId: string) => {
  const con = <T extends request.Test>(req: T) => req.set('Authorization', tokenDe(quien)).set(HEADER_EMPRESA, empresaId);
  return {
    get: (ruta: string) => con(request(app).get(ruta)),
    post: (ruta: string, cuerpo: object = {}) => con(request(app).post(ruta)).send(cuerpo),
    put: (ruta: string, cuerpo: object) => con(request(app).put(ruta)).send(cuerpo),
    delete: (ruta: string) => con(request(app).delete(ruta)),
  };
};

/**
 * Además del escenario base, un recorrido que se hace todos los días (así el test no depende
 * del día en que corre) con dos paradas: el hijo del padre 1 en la A, el del padre 2 en la B
 * y un segundo hijo del padre 1, también en la A, con ausencia hoy.
 */
async function prepararEmpresa(nombre: string) {
  const datos = await crearEmpresaConDatos(nombre);
  const camioneta = await prisma().camioneta.create({
    data: { empresaId: datos.empresa.id, patente: `AB${Math.floor(Math.random() * 900 + 100)}CD`, capacidad: 15 },
  });
  const recorrido = await prisma().recorrido.create({
    data: {
      empresaId: datos.empresa.id,
      nombre: 'Diario',
      sentido: 'ida',
      destinoId: datos.destino.id,
      conductorId: datos.conductor.id,
      camionetaId: camioneta.id,
      horaAproximada: new Date('1970-01-01T07:30:00Z'),
      diasSemana: '1,2,3,4,5,6,7',
    },
  });
  const crearParada = (orden: number, direccion: string) =>
    prisma().parada.create({ data: { recorridoId: recorrido.id, orden, tipo: 'casa', direccion, lat: '-34.6', lng: '-58.4' } });
  const paradaA = await crearParada(1, `Casa A ${nombre}`);
  const paradaB = await crearParada(2, `Casa B ${nombre}`);
  await prisma().pasajeroRecorrido.createMany({
    data: [
      { pasajeroId: datos.hijoUno.id, recorridoId: recorrido.id, paradaId: paradaA.id },
      { pasajeroId: datos.hijoDos.id, recorridoId: recorrido.id, paradaId: paradaB.id },
    ],
  });
  const hijoTres = await prisma().pasajero.create({
    data: {
      empresaId: datos.empresa.id,
      nombre: `Hijo3-${nombre}`,
      apellido: nombre,
      padres: { create: { padreId: datos.padreUno.id } },
      recorridos: { create: { recorridoId: recorrido.id, paradaId: paradaA.id } },
    },
  });
  await prisma().ausencia.create({
    data: { pasajeroId: hijoTres.id, recorridoId: null, fecha: new Date(`${HOY}T00:00:00Z`), avisadaPorId: datos.padreUno.id },
  });
  return { ...datos, camioneta, recorridoDiario: recorrido, paradaA, paradaB, hijoTres };
}

let a: Awaited<ReturnType<typeof prepararEmpresa>>;
let b: Datos;
let admin: Quien;
let viajeId: string;

beforeAll(async () => {
  a = await prepararEmpresa('VivoA');
  b = await crearEmpresaConDatos('VivoB');
  admin = await crearUsuario('admin-vivo', [], { esAdminSistema: true });
});

afterAll(desconectarPrisma);

describe('iniciar viaje', () => {
  it('no se puede iniciar un recorrido que no se hace hoy', async () => {
    const otroDia = (diaIso(HOY) % 7) + 1;
    const recorrido = await prisma().recorrido.create({
      data: {
        empresaId: a.empresa.id,
        nombre: 'Otro día',
        sentido: 'vuelta',
        destinoId: a.destino.id,
        conductorId: a.conductor.id,
        horaAproximada: new Date('1970-01-01T17:00:00Z'),
        diasSemana: String(otroDia),
      },
    });
    const respuesta = await como(a.conductor, a.empresa.id).post('/api/viajes', { recorridoId: recorrido.id });
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.codigo).toBe('RECORRIDO_NO_ES_HOY');
  });

  it('otro conductor de la misma empresa no puede iniciar un recorrido ajeno', async () => {
    const otro = await crearUsuario('otro-conductor', [{ empresaId: a.empresa.id, rol: 'conductor' }]);
    const respuesta = await como(otro, a.empresa.id).post('/api/viajes', { recorridoId: a.recorridoDiario.id });
    expect(respuesta.status).toBe(404);
  });

  it('el conductor inicia el viaje: copia camioneta y arma la lista con los ausentes como no_viaja', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).post('/api/viajes', { recorridoId: a.recorridoDiario.id });

    expect(respuesta.status).toBe(201);
    viajeId = respuesta.body.id;
    expect(respuesta.body).toMatchObject({ estado: 'en_curso', fecha: HOY, camioneta: { patente: a.camioneta.patente } });
    const viaje = await prisma().viaje.findUniqueOrThrow({ where: { id: viajeId }, include: { pasajeros: true } });
    expect(viaje).toMatchObject({ conductorId: a.conductor.id, camionetaId: a.camioneta.id });
    const estados = Object.fromEntries(viaje.pasajeros.map((p) => [p.pasajeroId, [p.estado, p.paradaId]]));
    expect(estados).toEqual({
      [a.hijoUno.id]: ['pendiente', a.paradaA.id],
      [a.hijoDos.id]: ['pendiente', a.paradaB.id],
      [a.hijoTres.id]: ['no_viaja', a.paradaA.id],
    });
  });

  it('un recorrido tiene como mucho un viaje en curso', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).post('/api/viajes', { recorridoId: a.recorridoDiario.id });
    expect(respuesta.status).toBe(409);
    expect(respuesta.body.codigo).toBe('VIAJE_EN_CURSO');
  });

  it('recorridos del día trae el viaje en curso', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).get(`/api/app/recorridos-del-dia?fecha=${HOY}`);
    const diario = respuesta.body.recorridos.find((r: { id: string }) => r.id === a.recorridoDiario.id);
    expect(diario.viaje).toMatchObject({ id: viajeId, estado: 'en_curso' });
  });
});

describe('qué ve cada uno', () => {
  it('la empresa ve el detalle completo con direcciones y todos los pasajeros', async () => {
    const respuesta = await como(a.responsable, a.empresa.id).get(`/api/viajes/${viajeId}`);
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.pasajeros).toHaveLength(3);
    expect(respuesta.body.paradas[0]).toMatchObject({ direccion: 'Casa A VivoA' });
  });

  it('un padre ve el recorrido sin direcciones ajenas, su parada marcada con su dirección y solo a sus hijos', async () => {
    const respuesta = await como(a.padreDos, a.empresa.id).get(`/api/viajes/${viajeId}`);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.pasajeros.map((p: { id: string }) => p.id)).toEqual([a.hijoDos.id]);
    expect(respuesta.body.paradas).toEqual([
      expect.objectContaining({ orden: 1, propia: false }),
      expect.objectContaining({ orden: 2, propia: true, direccion: 'Casa B VivoA' }),
    ]);
    const texto = JSON.stringify(respuesta.body);
    expect(texto).not.toContain('Casa A');
    expect(texto).not.toContain(a.hijoUno.id);
    expect(texto).not.toContain('observaciones');
  });

  it('un padre sin hijos en el viaje no lo ve', async () => {
    const ajeno = await crearUsuario('padre-ajeno', [{ empresaId: a.empresa.id, rol: 'padre' }]);
    expect((await como(ajeno, a.empresa.id).get(`/api/viajes/${viajeId}`)).status).toBe(404);
    expect((await como(ajeno, a.empresa.id).get('/api/app/viajes-en-curso')).body).toEqual([]);
  });

  it('otra empresa no ve el viaje ni lo tiene en su lista en curso', async () => {
    expect((await como(b.responsable, b.empresa.id).get(`/api/viajes/${viajeId}`)).status).toBe(404);
    const enCurso = await como(b.responsable, b.empresa.id).get('/api/viajes/en-curso');
    expect(enCurso.status).toBe(200);
    expect(enCurso.body.map((v: { id: string }) => v.id)).not.toContain(viajeId);
    // Y su conductor no puede tocarlo
    expect((await como(b.conductor, b.empresa.id).post(`/api/viajes/${viajeId}/terminar`)).status).toBe(404);
  });

  it('la empresa ve sus viajes en curso y el admin del sistema los de todas', async () => {
    const enCurso = await como(a.responsable, a.empresa.id).get('/api/viajes/en-curso');
    const propio = enCurso.body.find((v: { id: string }) => v.id === viajeId);
    expect(propio).toMatchObject({
      recorrido: { nombre: 'Diario' },
      pasajeros: { total: 3, pendiente: 2, noViaja: 1 },
    });

    const todas = await request(app).get('/api/admin/viajes-en-curso').set('Authorization', tokenDe(admin));
    const ids = todas.body.map((v: { id: string }) => v.id);
    expect(ids).toContain(viajeId);
    expect(ids).toContain(b.viajeUno.id);
  });

  it('el padre ve los viajes en curso de sus hijos', async () => {
    const respuesta = await como(a.padreUno, a.empresa.id).get('/api/app/viajes-en-curso');
    const viaje = respuesta.body.find((v: { id: string }) => v.id === viajeId);
    expect(viaje.pasajeros.map((p: { id: string }) => p.id).sort()).toEqual([a.hijoUno.id, a.hijoTres.id].sort());
    expect(viaje.paradas).toEqual([expect.objectContaining({ propia: true }), expect.objectContaining({ propia: false })]);
  });
});

describe('durante el viaje', () => {
  it('marca pasajeros con la hora', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).put(`/api/viajes/${viajeId}/pasajeros/${a.hijoUno.id}`, {
      estado: 'subio',
    });
    expect(respuesta.status).toBe(200);
    const hijo = respuesta.body.pasajeros.find((p: { id: string }) => p.id === a.hijoUno.id);
    expect(hijo).toMatchObject({ estado: 'subio', marcadoEn: expect.any(String) });
  });

  it('el otro padre ve que el micro ya atendió esa parada, sin saber quién sube ahí', async () => {
    const respuesta = await como(a.padreDos, a.empresa.id).get(`/api/viajes/${viajeId}`);

    // Parada 1: Hijo1 subió y Hijo3 no viaja; parada 2 (la suya): Hijo2 sigue pendiente
    expect(respuesta.body.paradas).toEqual([
      expect.objectContaining({ orden: 1, propia: false, atendida: true, atendidaEn: expect.any(String) }),
      expect.objectContaining({ orden: 2, propia: true, atendida: false, atendidaEn: null }),
    ]);
    expect(JSON.stringify(respuesta.body)).not.toContain(a.hijoUno.id);
  });

  it('valida el estado y que el pasajero sea del viaje', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    expect((await conductor.put(`/api/viajes/${viajeId}/pasajeros/${a.hijoUno.id}`, { estado: 'pendiente' })).status).toBe(400);
    expect((await conductor.put(`/api/viajes/${viajeId}/pasajeros/${b.hijoUno.id}`, { estado: 'subio' })).status).toBe(404);
  });

  it('el padre no puede marcar ni mandar posiciones', async () => {
    const padre = como(a.padreUno, a.empresa.id);
    expect((await padre.put(`/api/viajes/${viajeId}/pasajeros/${a.hijoUno.id}`, { estado: 'bajo' })).status).toBe(403);
    expect((await padre.post(`/api/viajes/${viajeId}/ubicaciones`, { puntos: [] })).status).toBe(403);
  });

  it('guarda el lote de posiciones y la última queda en el detalle', async () => {
    const puntos = [
      { lat: -34.6, lng: -58.4, velocidad: 20, rumbo: 90, registradaEn: '2026-10-16T10:00:00Z' },
      { lat: -34.601, lng: -58.401, velocidad: 25.5, rumbo: 95.4, registradaEn: '2026-10-16T10:00:10Z' },
    ];
    const respuesta = await como(a.conductor, a.empresa.id).post(`/api/viajes/${viajeId}/ubicaciones`, { puntos });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ guardadas: 2 });
    expect(await prisma().ubicacion.count({ where: { viajeId } })).toBe(2);
    const detalle = await como(a.padreUno, a.empresa.id).get(`/api/viajes/${viajeId}`);
    expect(detalle.body.posicion).toMatchObject({ lat: -34.601, lng: -58.401, rumbo: 95 });
  });

  it('rechaza posiciones inválidas', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).post(`/api/viajes/${viajeId}/ubicaciones`, {
      puntos: [{ lat: 200, lng: 0, registradaEn: 'ayer' }],
    });
    expect(respuesta.status).toBe(400);
  });
});

describe('ausencias', () => {
  const manana = () => {
    const fecha = new Date(`${HOY}T12:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    return fecha.toISOString().slice(0, 10);
  };

  it('con el viaje en curso, avisar que no viaja lo marca no_viaja; y ya no se puede cancelar', async () => {
    const padre = como(a.padreDos, a.empresa.id);
    const creada = await padre.post('/api/ausencias', { pasajeroId: a.hijoDos.id, fecha: HOY, recorridoId: a.recorridoDiario.id });

    expect(creada.status).toBe(201);
    const vp = await prisma().viajePasajero.findFirstOrThrow({ where: { viajeId, pasajeroId: a.hijoDos.id } });
    expect(vp.estado).toBe('no_viaja');

    const cancelada = await padre.delete(`/api/ausencias/${creada.body.id}`);
    expect(cancelada.status).toBe(409);
    expect(cancelada.body.codigo).toBe('VIAJE_INICIADO');
  });

  it('para un día que viene: se crea, se lista, no se duplica y se cancela', async () => {
    const padre = como(a.padreUno, a.empresa.id);
    const creada = await padre.post('/api/ausencias', { pasajeroId: a.hijoUno.id, fecha: manana(), motivo: 'Turno médico' });
    expect(creada.status).toBe(201);
    expect(creada.body).toMatchObject({ recorridoId: null, fecha: manana(), motivo: 'Turno médico' });

    const repetida = await padre.post('/api/ausencias', { pasajeroId: a.hijoUno.id, fecha: manana(), recorridoId: a.recorridoDiario.id });
    expect(repetida.status).toBe(409);

    const lista = await padre.get('/api/ausencias');
    expect(lista.body.map((x: { id: string }) => x.id)).toContain(creada.body.id);

    expect((await padre.delete(`/api/ausencias/${creada.body.id}`)).status).toBe(204);
    expect(await prisma().ausencia.count({ where: { id: creada.body.id } })).toBe(0);
  });

  it('solo para sus hijos, sus recorridos y desde hoy', async () => {
    const padre = como(a.padreUno, a.empresa.id);
    expect((await padre.post('/api/ausencias', { pasajeroId: a.hijoDos.id, fecha: manana() })).status).toBe(404);
    expect((await padre.post('/api/ausencias', { pasajeroId: b.hijoUno.id, fecha: manana() })).status).toBe(404);
    expect(
      (await padre.post('/api/ausencias', { pasajeroId: a.hijoUno.id, fecha: manana(), recorridoId: b.recorrido.id })).status,
    ).toBe(404);
    expect((await padre.post('/api/ausencias', { pasajeroId: a.hijoUno.id, fecha: '2020-01-01' })).status).toBe(400);
  });

  it('un padre no ve ni cancela las ausencias de otro', async () => {
    const [ajena] = await prisma().ausencia.findMany({ where: { pasajeroId: a.hijoDos.id } });
    expect((await como(a.padreUno, a.empresa.id).delete(`/api/ausencias/${ajena.id}`)).status).toBe(404);
    const lista = await como(a.padreUno, a.empresa.id).get('/api/ausencias');
    expect(lista.body.map((x: { id: string }) => x.id)).not.toContain(ajena.id);
  });
});

describe('Socket.IO', () => {
  let servidor: ReturnType<typeof crearServidor>;
  let url: string;
  const abiertos: Socket[] = [];

  beforeAll(async () => {
    servidor = crearServidor();
    await new Promise<void>((listo) => servidor.servidorHttp.listen(0, listo));
    url = `http://127.0.0.1:${(servidor.servidorHttp.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    abiertos.forEach((s) => s.close());
    await servidor.io.close();
  });

  const socketDe = (token?: string) => {
    const socket = conectar(url, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
    abiertos.push(socket);
    return socket;
  };
  const tokenSolo = (quien: Quien) => tokenDe(quien).replace('Bearer ', '');
  const conectado = (socket: Socket) =>
    new Promise<void>((listo, falla) => {
      socket.once('connect', () => listo());
      socket.once('connect_error', falla);
    });
  const emitir = (socket: Socket, evento: string, datos: object) =>
    new Promise<{ ok: boolean; error?: string; posicion?: unknown }>((listo) => socket.emit(evento, datos, listo));

  it('sin token válido no conecta', async () => {
    await expect(conectado(socketDe())).rejects.toThrow('NO_AUTENTICADO');
    await expect(conectado(socketDe('no-es-un-jwt'))).rejects.toThrow('NO_AUTENTICADO');
  });

  it('un padre entra solo a los viajes de sus hijos y recibe la posición en vivo', async () => {
    const padre = socketDe(tokenSolo(a.padreUno));
    await conectado(padre);
    const union = await emitir(padre, 'unirse', { viajeId });
    expect(union).toMatchObject({ ok: true, posicion: expect.objectContaining({ lat: -34.601 }) });

    const ajeno = socketDe(tokenSolo(b.padreUno));
    await conectado(ajeno);
    expect(await emitir(ajeno, 'unirse', { viajeId })).toEqual({ ok: false, error: 'SIN_PERMISO' });

    const recibida = new Promise((listo) => padre.once('posicion', listo));
    await como(a.conductor, a.empresa.id)
      .post(`/api/viajes/${viajeId}/ubicaciones`, { puntos: [{ lat: -34.602, lng: -58.402, registradaEn: '2026-10-16T10:00:20Z' }] })
      .expect(200);
    expect(await recibida).toMatchObject({ viajeId, lat: -34.602, lng: -58.402 });
  });

  it('la sala de la empresa es solo para su rol empresa y el admin', async () => {
    const empresaB = socketDe(tokenSolo(b.responsable));
    await conectado(empresaB);
    expect(await emitir(empresaB, 'unirseEmpresa', { empresaId: a.empresa.id })).toEqual({ ok: false, error: 'SIN_PERMISO' });

    const padreA = socketDe(tokenSolo(a.padreUno));
    await conectado(padreA);
    expect(await emitir(padreA, 'unirseEmpresa', { empresaId: a.empresa.id })).toEqual({ ok: false, error: 'SIN_PERMISO' });

    const empresaA = socketDe(tokenSolo(a.responsable));
    await conectado(empresaA);
    expect(await emitir(empresaA, 'unirseEmpresa', { empresaId: a.empresa.id })).toEqual({ ok: true });

    const administrador = socketDe(tokenSolo(admin));
    await conectado(administrador);
    expect(await emitir(administrador, 'unirseEmpresa', {})).toEqual({ ok: true });

    const cambios = Promise.all([
      new Promise((listo) => empresaA.once('viaje', listo)),
      new Promise((listo) => administrador.once('viaje', listo)),
    ]);
    await como(a.conductor, a.empresa.id).post(`/api/viajes/${viajeId}/llegada`).expect(200);
    const [paraEmpresa, paraAdmin] = await cambios;
    expect(paraEmpresa).toMatchObject({ viajeId, llegadaDestinoEn: expect.any(String) });
    expect(paraAdmin).toMatchObject({ viajeId });
  });
});

describe('fin del viaje', () => {
  it('terminar lo cierra; después no se marca más, pero acepta posiciones atrasadas de la cola', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    const terminado = await conductor.post(`/api/viajes/${viajeId}/terminar`);
    expect(terminado.status).toBe(200);
    expect(terminado.body).toMatchObject({ estado: 'finalizado', finalizadoEn: expect.any(String), llegadaDestinoEn: expect.any(String) });

    expect((await conductor.put(`/api/viajes/${viajeId}/pasajeros/${a.hijoUno.id}`, { estado: 'bajo' })).status).toBe(409);
    expect((await conductor.post(`/api/viajes/${viajeId}/terminar`)).status).toBe(409);
    const atrasadas = await conductor.post(`/api/viajes/${viajeId}/ubicaciones`, {
      puntos: [{ lat: -34.603, lng: -58.403, registradaEn: '2026-10-16T10:00:30Z' }],
    });
    expect(atrasadas.status).toBe(200);
    const enCurso = await como(a.padreUno, a.empresa.id).get('/api/app/viajes-en-curso');
    expect(enCurso.body.map((v: { id: string }) => v.id)).not.toContain(viajeId);
  });

  it('terminado el viaje, se puede iniciar otro y cancelarlo', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    const nuevo = await conductor.post('/api/viajes', { recorridoId: a.recorridoDiario.id });
    expect(nuevo.status).toBe(201);
    const cancelado = await conductor.post(`/api/viajes/${nuevo.body.id}/cancelar`);
    expect(cancelado.body.estado).toBe('cancelado');
    expect(
      (await conductor.post(`/api/viajes/${nuevo.body.id}/ubicaciones`, { puntos: [{ lat: 1, lng: 1, registradaEn: '2026-10-16T11:00:00Z' }] }))
        .status,
    ).toBe(409);
  });
});
