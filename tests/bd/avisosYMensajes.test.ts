/**
 * Avisos (salió, llegando, subió/bajó/no estaba, llegó, ausencia), su historial y preferencias,
 * mensajes a los padres con mensajes rápidos y respuestas, y la limpieza de los 30 días.
 */
import type { AddressInfo } from 'node:net';
import { io as conectar, type Socket } from 'socket.io-client';
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { pushEnviados, vaciarPushEnviados } from '../../src/services/pushService';
import { limpiar } from '../../src/services/limpiezaService';
import { crearServidor } from '../../src/servidor';
import { hoyEnZona } from '../../src/utils/fechas';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();
const HOY = hoyEnZona();
const prisma = () => obtenerPrisma();

type Quien = { id: string; tokenVersion: number };
const como = (quien: Quien, empresaId?: string) => {
  const con = <T extends request.Test>(req: T) => {
    const conToken = req.set('Authorization', tokenDe(quien));
    return empresaId ? conToken.set(HEADER_EMPRESA, empresaId) : conToken;
  };
  return {
    get: (ruta: string) => con(request(app).get(ruta)),
    post: (ruta: string, cuerpo: object = {}) => con(request(app).post(ruta)).send(cuerpo),
    put: (ruta: string, cuerpo: object) => con(request(app).put(ruta)).send(cuerpo),
    delete: (ruta: string) => con(request(app).delete(ruta)),
  };
};

const avisosDe = (usuarioId: string, tipo?: string) =>
  prisma().notificacion.findMany({ where: { usuarioId, ...(tipo ? { tipoAviso: tipo as never } : {}) }, orderBy: { enviadaEn: 'asc' } });

/**
 * Escenario: un recorrido de todos los días con dos paradas.
 * Parada A (-34.60, -58.40): Tomás (padre 1). Parada B (-34.65, -58.45, ~7 km): Lola (padre 2).
 * Juan (padre 1) también va en A pero avisó que hoy no viaja.
 */
async function prepararEmpresa(nombre: string) {
  const datos = await crearEmpresaConDatos(nombre);
  const recorrido = await prisma().recorrido.create({
    data: {
      empresaId: datos.empresa.id,
      nombre: `Diario ${nombre}`,
      sentido: 'ida',
      destinoId: datos.destino.id,
      conductorId: datos.conductor.id,
      horaAproximada: new Date('1970-01-01T07:30:00Z'),
      diasSemana: '1,2,3,4,5,6,7',
    },
  });
  const crearParada = (orden: number, lat: string, lng: string) =>
    prisma().parada.create({ data: { recorridoId: recorrido.id, orden, tipo: 'casa', direccion: `Casa ${orden}`, lat, lng } });
  const paradaA = await crearParada(1, '-34.6000000', '-58.4000000');
  const paradaB = await crearParada(2, '-34.6500000', '-58.4500000');
  const crearHijo = (nombreHijo: string, padreId: string, paradaId: string) =>
    prisma().pasajero.create({
      data: {
        empresaId: datos.empresa.id,
        nombre: nombreHijo,
        apellido: nombre,
        padres: { create: { padreId } },
        recorridos: { create: { recorridoId: recorrido.id, paradaId } },
      },
    });
  const tomas = await crearHijo('Tomás', datos.padreUno.id, paradaA.id);
  const lola = await crearHijo('Lola', datos.padreDos.id, paradaB.id);
  const juan = await crearHijo('Juan', datos.padreUno.id, paradaA.id);
  await prisma().ausencia.create({
    data: { pasajeroId: juan.id, recorridoId: null, fecha: new Date(`${HOY}T00:00:00Z`), avisadaPorId: datos.padreUno.id },
  });
  await prisma().dispositivo.create({
    data: { usuarioId: datos.padreUno.id, plataforma: 'android', tokenPush: `ExponentPushToken[padre1-${nombre}-${sufijo()}]` },
  });
  return { ...datos, recorridoDiario: recorrido, paradaA, paradaB, tomas, lola, juan };
}

let a: Awaited<ReturnType<typeof prepararEmpresa>>;
let b: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let viajeId: string;

beforeAll(async () => {
  a = await prepararEmpresa('AvisosA');
  b = await crearEmpresaConDatos('AvisosB');
});

beforeEach(() => vaciarPushEnviados());

afterAll(desconectarPrisma);

describe('avisos del viaje a los padres', () => {
  it('al iniciar avisa a los padres de los que viajan (no por el que no viaja) y manda el push', async () => {
    const respuesta = await como(a.conductor, a.empresa.id).post('/api/viajes', { recorridoId: a.recorridoDiario.id });
    expect(respuesta.status).toBe(201);
    viajeId = respuesta.body.id;

    const [delPadre1] = await avisosDe(a.padreUno.id, 'viaje_iniciado');
    expect(delPadre1).toMatchObject({ viajeId, pasajeroId: a.tomas.id });
    expect(delPadre1.texto).toContain('Tomás');
    expect(delPadre1.texto).not.toContain('Juan');
    expect(await avisosDe(a.padreDos.id, 'viaje_iniciado')).toHaveLength(1);
    expect(pushEnviados()).toEqual([
      expect.objectContaining({
        para: expect.stringMatching(/^ExponentPushToken\[padre1-AvisosA-/),
        titulo: 'Salió el micro',
        datos: expect.objectContaining({ tipo: 'viaje_iniciado', viajeId }),
      }),
    ]);
  });

  it('"llegando": avisa una sola vez cuando el micro está cerca de la parada, y no a los lejanos', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    const punto = (lat: number, lng: number, segundo: number) => ({
      lat,
      lng,
      velocidad: 30,
      registradaEn: `${HOY}T10:00:${String(segundo).padStart(2, '0')}Z`,
    });
    // Lejos de todo (a ~11 km de A)
    await conductor.post(`/api/viajes/${viajeId}/ubicaciones`, { puntos: [punto(-34.7, -58.4, 1)] }).expect(200);
    expect(await avisosDe(a.padreUno.id, 'llegando')).toHaveLength(0);

    // A ~1,1 km de A: a 30 km/h son 2 minutos (el padre avisa con 5)
    await conductor.post(`/api/viajes/${viajeId}/ubicaciones`, { puntos: [punto(-34.61, -58.4, 2)] }).expect(200);
    await conductor.post(`/api/viajes/${viajeId}/ubicaciones`, { puntos: [punto(-34.605, -58.4, 3)] }).expect(200);

    const llegando = await avisosDe(a.padreUno.id, 'llegando');
    expect(llegando).toHaveLength(1);
    expect(llegando[0]).toMatchObject({ pasajeroId: a.tomas.id });
    expect(llegando[0].texto).toMatch(/llegando a la parada de Tomás/);
    // Lola está a ~6 km: todavía no
    expect(await avisosDe(a.padreDos.id, 'llegando')).toHaveLength(0);
    const vp = await prisma().viajePasajero.findFirstOrThrow({ where: { viajeId, pasajeroId: a.tomas.id } });
    expect(vp.avisoLlegandoEn).not.toBeNull();
  });

  it('respeta los minutos de anticipación que eligió el padre', async () => {
    await como(a.padreDos)
      .put('/api/avisos/preferencias', { preferencias: [{ tipo: 'llegando', activo: true, minutosAnticipacion: 15 }] })
      .expect(200);
    // A ~5,5 km de B: a 30 km/h son unos 11 minutos (menos que 15)
    await como(a.conductor, a.empresa.id)
      .post(`/api/viajes/${viajeId}/ubicaciones`, {
        puntos: [{ lat: -34.6, lng: -58.45, velocidad: 30, registradaEn: `${HOY}T10:00:04Z` }],
      })
      .expect(200);
    const [aviso] = await avisosDe(a.padreDos.id, 'llegando');
    expect(aviso.texto).toMatch(/faltan unos 1\d minutos/);
  });

  it('subió, no estaba y bajó: avisa al padre de ese chico, y un segundo toque no repite', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    await conductor.put(`/api/viajes/${viajeId}/pasajeros/${a.tomas.id}`, { estado: 'subio' }).expect(200);
    await conductor.put(`/api/viajes/${viajeId}/pasajeros/${a.tomas.id}`, { estado: 'subio' }).expect(200);
    await conductor.put(`/api/viajes/${viajeId}/pasajeros/${a.lola.id}`, { estado: 'no_estaba' }).expect(200);

    expect(await avisosDe(a.padreUno.id, 'subio')).toEqual([expect.objectContaining({ pasajeroId: a.tomas.id })]);
    const [noEstaba] = await avisosDe(a.padreDos.id, 'no_estaba');
    expect(noEstaba.texto).toContain('Lola no estaba en la parada');
    expect(await avisosDe(a.padreDos.id, 'subio')).toHaveLength(0);
  });

  it('al llegar a destino avisa a los padres de los que van arriba', async () => {
    await como(a.conductor, a.empresa.id).post(`/api/viajes/${viajeId}/llegada`).expect(200);
    const [llego] = await avisosDe(a.padreUno.id, 'llego_destino');
    expect(llego.texto).toContain('llegó a Escuela con Tomás');
    // Lola no estaba: su madre no recibe "llegó"
    expect(await avisosDe(a.padreDos.id, 'llego_destino')).toHaveLength(0);
  });

  it('un tipo desactivado no se avisa', async () => {
    await como(a.padreUno).put('/api/avisos/preferencias', { preferencias: [{ tipo: 'bajo', activo: false }] }).expect(200);
    await como(a.conductor, a.empresa.id).put(`/api/viajes/${viajeId}/pasajeros/${a.tomas.id}`, { estado: 'bajo' }).expect(200);
    expect(await avisosDe(a.padreUno.id, 'bajo')).toHaveLength(0);
  });
});

describe('aviso de ausencia al conductor', () => {
  it('cuando un padre avisa que no viaja, le llega al conductor del recorrido', async () => {
    const manana = new Date(`${HOY}T12:00:00Z`);
    manana.setUTCDate(manana.getUTCDate() + 1);
    const fecha = manana.toISOString().slice(0, 10);
    await como(a.padreDos, a.empresa.id)
      .post('/api/ausencias', { pasajeroId: a.lola.id, fecha, recorridoId: a.recorridoDiario.id, motivo: 'Turno médico' })
      .expect(201);

    const [aviso] = await avisosDe(a.conductor.id, 'ausencia');
    expect(aviso).toMatchObject({ pasajeroId: a.lola.id });
    expect(aviso.texto).toContain(`Lola AvisosA no viaja el ${fecha.slice(8, 10)}/${fecha.slice(5, 7)} en Diario AvisosA`);
    expect(aviso.texto).toContain('Motivo: Turno médico');
  });
});

describe('historial de avisos y preferencias', () => {
  it('lista los suyos (nuevos primero) con los no leídos, y los marca leídos', async () => {
    const padre = como(a.padreUno);
    const lista = await padre.get('/api/avisos');
    expect(lista.status).toBe(200);
    const tipos = lista.body.avisos.map((x: { tipo: string }) => x.tipo);
    expect(tipos).toEqual(expect.arrayContaining(['viaje_iniciado', 'llegando', 'subio', 'llego_destino']));
    expect(lista.body.noLeidos).toBe(lista.body.avisos.length);
    expect(lista.body.avisos[0]).toMatchObject({ titulo: expect.any(String), leidaEn: null });

    const [primero] = lista.body.avisos;
    expect((await padre.post('/api/avisos/leidos', { ids: [primero.id] })).body).toEqual({ marcados: 1 });
    expect((await padre.get('/api/avisos')).body.noLeidos).toBe(lista.body.avisos.length - 1);
    await padre.post('/api/avisos/leidos', {}).expect(200);
    expect((await padre.get('/api/avisos')).body.noLeidos).toBe(0);

    // No ve los de otros
    const ajenos = await como(b.padreUno).get('/api/avisos');
    expect(ajenos.body.avisos.map((x: { id: string }) => x.id)).not.toContain(primero.id);
  });

  it('las preferencias muestran todos los tipos con lo elegido', async () => {
    const respuesta = await como(a.padreUno).get('/api/avisos/preferencias');
    expect(respuesta.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tipo: 'bajo', activo: false }),
        expect.objectContaining({ tipo: 'llegando', activo: true, minutosAnticipacion: 5 }),
      ]),
    );
    expect((await como(a.padreUno).put('/api/avisos/preferencias', { preferencias: [{ tipo: 'llegando', activo: true, minutosAnticipacion: 90 }] })).status).toBe(400);
  });
});

describe('mensajes', () => {
  let mensajeId: string;

  it('el conductor manda un mensaje rápido a los padres de su recorrido', async () => {
    const rapidos = await como(a.conductor, a.empresa.id).get('/api/mensajes-rapidos');
    expect(rapidos.status).toBe(200);
    const general = rapidos.body.find((r: { general: boolean }) => r.general);
    expect(general).toBeTruthy();

    const respuesta = await como(a.conductor, a.empresa.id).post('/api/mensajes', {
      recorridoId: a.recorridoDiario.id,
      mensajeRapidoId: general.id,
    });
    expect(respuesta.status).toBe(201);
    mensajeId = respuesta.body.id;
    expect(respuesta.body).toMatchObject({ texto: general.texto, destinatarios: 2 });

    const [aviso] = await avisosDe(a.padreDos.id, 'mensaje');
    expect(aviso).toMatchObject({ mensajeId });
    expect(aviso.texto).toContain(general.texto);
    // Otra empresa no recibe nada
    expect(await avisosDe(b.padreUno.id, 'mensaje')).toHaveLength(0);
  });

  it('el conductor no le escribe a recorridos ajenos ni a todos', async () => {
    const conductor = como(a.conductor, a.empresa.id);
    expect((await conductor.post('/api/mensajes', { recorridoId: b.recorrido.id, texto: 'Hola' })).status).toBe(404);
    expect((await conductor.post('/api/mensajes', { texto: 'Hola' })).body.codigo).toBe('RECORRIDO_REQUERIDO');
    expect((await conductor.post('/api/mensajes', { recorridoId: a.recorridoDiario.id })).status).toBe(400);
  });

  it('la empresa escribe a todos los padres de la empresa', async () => {
    const respuesta = await como(a.responsable, a.empresa.id).post('/api/mensajes', { texto: 'Mañana no hay clases' });
    expect(respuesta.status).toBe(201);
    expect(respuesta.body.destinatarios).toBe(2);
  });

  it('el padre lo ve, lo marca leído y responde solo a quien le escribió', async () => {
    const padre = como(a.padreDos, a.empresa.id);
    const lista = await padre.get('/api/mensajes');
    const recibido = lista.body.find((m: { id: string }) => m.id === mensajeId);
    expect(recibido).toMatchObject({ enviado: false, leidoEn: null, autor: { id: a.conductor.id }, recorrido: { nombre: 'Diario AvisosA' } });

    await padre.post(`/api/mensajes/${mensajeId}/leido`).expect(204);
    const respuesta = await padre.post(`/api/mensajes/${mensajeId}/respuestas`, { texto: 'Gracias, ya bajamos' });
    expect(respuesta.status).toBe(201);

    const [avisoAlConductor] = await avisosDe(a.conductor.id, 'mensaje');
    expect(avisoAlConductor.texto).toContain('respondió: Gracias, ya bajamos');

    const delConductor = await como(a.conductor, a.empresa.id).get('/api/mensajes');
    const enviado = delConductor.body.find((m: { id: string }) => m.id === mensajeId);
    expect(enviado).toMatchObject({ enviado: true, destinatarios: 2, leidos: 1 });
    expect(delConductor.body.find((m: { respuestaA?: { id: string } }) => m.respuestaA?.id === mensajeId)).toMatchObject({
      texto: 'Gracias, ya bajamos',
      enviado: false,
    });
  });

  it('un padre que no lo recibió no lo ve ni responde', async () => {
    const ajeno = await crearUsuario('padre-sin-hijos', [{ empresaId: a.empresa.id, rol: 'padre' }]);
    const padre = como(ajeno, a.empresa.id);
    expect((await padre.get('/api/mensajes')).body).toEqual([]);
    expect((await padre.post(`/api/mensajes/${mensajeId}/respuestas`, { texto: 'Hola' })).status).toBe(404);
    expect((await padre.post(`/api/mensajes/${mensajeId}/leido`)).status).toBe(404);
    expect((await como(b.padreUno, b.empresa.id).post(`/api/mensajes/${mensajeId}/respuestas`, { texto: 'Hola' })).status).toBe(404);
  });

  it('mensajes rápidos propios: la empresa los maneja; los generales y los de otra empresa no se tocan', async () => {
    const empresa = como(a.responsable, a.empresa.id);
    const creado = await empresa.post('/api/mensajes-rapidos', { texto: 'Hoy salimos 15 minutos antes', orden: 1 });
    expect(creado.status).toBe(201);
    expect((await empresa.put(`/api/mensajes-rapidos/${creado.body.id}`, { texto: 'Hoy salimos antes', orden: 1 })).body.texto).toBe(
      'Hoy salimos antes',
    );
    expect((await como(b.conductor, b.empresa.id).get('/api/mensajes-rapidos')).body.map((r: { id: string }) => r.id)).not.toContain(
      creado.body.id,
    );
    expect((await como(b.responsable, b.empresa.id).delete(`/api/mensajes-rapidos/${creado.body.id}`)).status).toBe(404);

    const general = (await empresa.get('/api/mensajes-rapidos')).body.find((r: { general: boolean }) => r.general);
    expect((await empresa.put(`/api/mensajes-rapidos/${general.id}`, { texto: 'Cambiado', orden: 0 })).status).toBe(404);
    expect((await empresa.delete(`/api/mensajes-rapidos/${creado.body.id}`)).status).toBe(204);
  });
});

describe('Socket.IO: avisos en vivo', () => {
  let servidor: ReturnType<typeof crearServidor>;
  let socket: Socket;

  beforeAll(async () => {
    servidor = crearServidor();
    await new Promise<void>((listo) => servidor.servidorHttp.listen(0, listo));
  });

  afterAll(async () => {
    socket?.close();
    await servidor.io.close();
  });

  it('cada usuario recibe sus avisos en su sala', async () => {
    const url = `http://127.0.0.1:${(servidor.servidorHttp.address() as AddressInfo).port}`;
    socket = conectar(url, { auth: { token: tokenDe(a.padreDos).replace('Bearer ', '') }, transports: ['websocket'], reconnection: false });
    await new Promise<void>((listo) => socket.once('connect', () => listo()));

    const recibido = new Promise((listo) => socket.once('aviso', listo));
    await como(a.responsable, a.empresa.id).post('/api/mensajes', { recorridoId: a.recorridoDiario.id, texto: 'Prueba en vivo' }).expect(201);
    expect(await recibido).toMatchObject({ tipo: 'mensaje', titulo: 'Mensaje nuevo', texto: expect.stringContaining('Prueba en vivo') });
  });
});

describe('limpieza de 30 días', () => {
  it('borra ubicaciones, avisos y viajes viejos, cierra viajes olvidados y nunca borra mensajes', async () => {
    const hace40 = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    const viejo = await prisma().viaje.create({
      data: {
        recorridoId: a.recorridoDiario.id,
        conductorId: a.conductor.id,
        fecha: new Date(`${hoyEnZona(hace40)}T00:00:00Z`),
        estado: 'finalizado',
        ubicaciones: { create: { lat: '-34.6', lng: '-58.4', registradaEn: hace40 } },
      },
    });
    const avisoViejo = await prisma().notificacion.create({
      data: { usuarioId: a.padreUno.id, tipoAviso: 'subio', texto: 'viejo', viajeId: viejo.id, enviadaEn: hace40 },
    });
    const mensajeViejo = await prisma().mensaje.create({
      data: { empresaId: a.empresa.id, autorId: a.responsable.id, texto: 'Del año pasado', enviadoEn: hace40 },
    });
    const ayer = new Date(`${HOY}T12:00:00Z`);
    // De hace dos días: en ninguna zona horaria puede seguir en curso
    ayer.setUTCDate(ayer.getUTCDate() - 2);
    const olvidado = await prisma().viaje.create({
      data: { recorridoId: a.recorridoDiario.id, conductorId: a.conductor.id, fecha: new Date(`${ayer.toISOString().slice(0, 10)}T00:00:00Z`) },
    });

    const resultado = await limpiar();

    expect(resultado.viajes).toBeGreaterThanOrEqual(1);
    expect(await prisma().viaje.findUnique({ where: { id: viejo.id } })).toBeNull();
    expect(await prisma().ubicacion.count({ where: { viajeId: viejo.id } })).toBe(0);
    expect(await prisma().notificacion.findUnique({ where: { id: avisoViejo.id } })).toBeNull();
    expect(await prisma().mensaje.findUnique({ where: { id: mensajeViejo.id } })).not.toBeNull();
    expect((await prisma().viaje.findUniqueOrThrow({ where: { id: olvidado.id } })).estado).toBe('finalizado');
    // El de hoy sigue en curso y sus avisos quedan
    expect((await prisma().viaje.findUniqueOrThrow({ where: { id: viajeId } })).estado).toBe('en_curso');
    expect(await avisosDe(a.padreUno.id, 'viaje_iniciado')).toHaveLength(1);
  });
});
