/**
 * Login, bloqueo por intentos, rotación y reuso del token de renovación, logout.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { VENTANA_REUSO_MS } from '../../src/services/sesionService';
import { MAXIMO_POR_EMAIL, reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { hashearToken } from '../../src/utils/tokens';
import { CONTRASENA, crearEmpresa, crearUsuario } from './escenario';

const app = crearApp();
let empresaId: string;

const nuevoUsuario = async (etiqueta: string) => crearUsuario(etiqueta, [{ empresaId, rol: 'empresa' }]);
const login = (email: string, contrasena = CONTRASENA) => request(app).post('/api/auth/login').send({ email, contrasena });
const renovar = (tokenRenovacion: string) => request(app).post('/api/auth/renovar').send({ tokenRenovacion });
const perfil = (tokenAcceso: string) => request(app).get('/api/perfil').set('Authorization', `Bearer ${tokenAcceso}`);

// Simula que el token se rotó hace más tiempo que la ventana de gracia
const envejecerRotacion = (token: string) =>
  obtenerPrisma().tokenRenovacion.update({
    where: { tokenHash: hashearToken(token) },
    data: { rotadoEn: new Date(Date.now() - VENTANA_REUSO_MS - 1000) },
  });

beforeAll(async () => {
  empresaId = (await crearEmpresa('Sesiones')).id;
});
beforeEach(reiniciarIntentos);
afterAll(desconectarPrisma);

describe('login', () => {
  it('devuelve el usuario, el token de acceso y el de renovación', async () => {
    const usuario = await nuevoUsuario('login-ok');
    const respuesta = await login(usuario.email.toUpperCase());

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.usuario).toMatchObject({ id: usuario.id, email: usuario.email });
    expect(respuesta.body.usuario.membresias[0].roles).toEqual(['empresa']);
    expect(typeof respuesta.body.tokenAcceso).toBe('string');
    expect(typeof respuesta.body.tokenRenovacion).toBe('string');
    expect((await perfil(respuesta.body.tokenAcceso)).status).toBe(200);

    // Solo se guarda el hash del token de renovación
    const guardado = await obtenerPrisma().tokenRenovacion.findFirstOrThrow({ where: { usuarioId: usuario.id } });
    expect(guardado.tokenHash).toBe(hashearToken(respuesta.body.tokenRenovacion));
  });

  it('rechaza la contraseña incorrecta y el email inexistente con el mismo mensaje', async () => {
    const usuario = await nuevoUsuario('login-mal');
    const mala = await login(usuario.email, 'otra-clave-123');
    const inexistente = await login('nadie@test.local');

    expect(mala.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(mala.body).toEqual(inexistente.body);
  });

  it(`bloquea el email después de ${MAXIMO_POR_EMAIL} fallos, aunque después llegue la contraseña correcta`, async () => {
    const usuario = await nuevoUsuario('login-bloqueo');
    for (let i = 0; i < MAXIMO_POR_EMAIL; i++) {
      expect((await login(usuario.email, 'incorrecta-123')).status).toBe(401);
    }

    const respuesta = await login(usuario.email);
    expect(respuesta.status).toBe(429);
    expect(respuesta.body.codigo).toBe('LOGIN_BLOQUEADO');
    expect(respuesta.body.segundosRestantes).toBeGreaterThan(0);
  });

  it('un usuario desactivado no entra', async () => {
    const usuario = await nuevoUsuario('login-inactivo');
    await obtenerPrisma().usuario.update({ where: { id: usuario.id }, data: { activo: false } });

    const respuesta = await login(usuario.email);
    expect(respuesta.status).toBe(403);
    expect(respuesta.body.codigo).toBe('USUARIO_INACTIVO');
  });
});

describe('token de renovación', () => {
  it('rota en cada uso: el nuevo par sirve y el viejo queda revocado', async () => {
    const usuario = await nuevoUsuario('rotacion');
    const sesion = (await login(usuario.email)).body;

    const renovada = await renovar(sesion.tokenRenovacion);
    expect(renovada.status).toBe(200);
    expect(renovada.body.tokenRenovacion).not.toBe(sesion.tokenRenovacion);
    expect((await perfil(renovada.body.tokenAcceso)).status).toBe(200);

    const viejo = await obtenerPrisma().tokenRenovacion.findUniqueOrThrow({
      where: { tokenHash: hashearToken(sesion.tokenRenovacion) },
    });
    expect(viejo.revocadoEn).not.toBeNull();
    expect(viejo.rotadoEn).not.toBeNull();
  });

  it('dentro de la ventana de gracia, reusar el token (dos pestañas) no cierra las sesiones', async () => {
    const usuario = await nuevoUsuario('gracia');
    const sesion = (await login(usuario.email)).body;

    const primera = await renovar(sesion.tokenRenovacion);
    const segunda = await renovar(sesion.tokenRenovacion);

    expect(primera.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect((await renovar(primera.body.tokenRenovacion)).status).toBe(200);
  });

  it('reusar un token ya rotado fuera de la ventana cierra todas las sesiones del usuario', async () => {
    const usuario = await nuevoUsuario('reuso');
    const sesion = (await login(usuario.email)).body;
    const otraSesion = (await login(usuario.email)).body;
    const renovada = (await renovar(sesion.tokenRenovacion)).body;
    await envejecerRotacion(sesion.tokenRenovacion);

    const reuso = await renovar(sesion.tokenRenovacion);
    expect(reuso.status).toBe(401);
    expect(reuso.body.codigo).toBe('TOKEN_REUSADO');

    // Se cayeron el par nuevo y la otra sesión, incluidos sus tokens de acceso
    expect((await renovar(renovada.tokenRenovacion)).status).toBe(401);
    expect((await renovar(otraSesion.tokenRenovacion)).status).toBe(401);
    const acceso = await perfil(otraSesion.tokenAcceso);
    expect(acceso.status).toBe(401);
    expect(acceso.body.codigo).toBe('SESION_REVOCADA');
  });

  it('un token inexistente o vencido no renueva', async () => {
    const usuario = await nuevoUsuario('vencido');
    const sesion = (await login(usuario.email)).body;
    await obtenerPrisma().tokenRenovacion.update({
      where: { tokenHash: hashearToken(sesion.tokenRenovacion) },
      data: { venceEn: new Date(Date.now() - 1000) },
    });

    expect((await renovar('cualquier-cosa')).body.codigo).toBe('SESION_INVALIDA');
    const vencido = await renovar(sesion.tokenRenovacion);
    expect(vencido.status).toBe(401);
    expect(vencido.body.codigo).toBe('SESION_VENCIDA');
  });
});

describe('logout', () => {
  it('logout revoca solo ese token de renovación', async () => {
    const usuario = await nuevoUsuario('logout');
    const sesion = (await login(usuario.email)).body;
    const otra = (await login(usuario.email)).body;

    const respuesta = await request(app).post('/api/auth/logout').send({ tokenRenovacion: sesion.tokenRenovacion });
    expect(respuesta.status).toBe(204);

    const revocado = await renovar(sesion.tokenRenovacion);
    expect(revocado.status).toBe(401);
    expect(revocado.body.codigo).toBe('SESION_INVALIDA');
    expect((await renovar(otra.tokenRenovacion)).status).toBe(200);
  });

  it('logout de todas invalida los tokens de acceso y de renovación de todas las sesiones', async () => {
    const usuario = await nuevoUsuario('logout-todas');
    const sesion = (await login(usuario.email)).body;
    const otra = (await login(usuario.email)).body;

    const respuesta = await request(app)
      .post('/api/auth/logout-todas')
      .set('Authorization', `Bearer ${sesion.tokenAcceso}`);
    expect(respuesta.status).toBe(204);

    expect((await perfil(sesion.tokenAcceso)).body.codigo).toBe('SESION_REVOCADA');
    expect((await perfil(otra.tokenAcceso)).status).toBe(401);
    expect((await renovar(otra.tokenRenovacion)).status).toBe(401);
    // Puede volver a entrar
    expect((await login(usuario.email)).status).toBe(200);
  });
});
