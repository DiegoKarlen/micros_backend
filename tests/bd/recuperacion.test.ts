import request from 'supertest';
import { crearApp } from '../../src/app';
import { correosEnviados, vaciarBandejaDeSalida } from '../../src/services/correoService';
import { reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { hashearToken } from '../../src/utils/tokens';
import { CONTRASENA, crearEmpresa, crearUsuario } from './escenario';

const app = crearApp();
let empresaId: string;

const pedir = (email: string) => request(app).post('/api/auth/recuperar-contrasena').send({ email });
const restablecer = (token: string, contrasenaNueva: string) =>
  request(app).post('/api/auth/restablecer-contrasena').send({ token, contrasenaNueva });
const login = (email: string, contrasena: string) => request(app).post('/api/auth/login').send({ email, contrasena });

function tokenDelCorreo(para: string) {
  const correo = [...correosEnviados()].reverse().find((c) => c.para === para);
  const token = correo && /token=([^\s&]+)/.exec(correo.texto)?.[1];
  if (!token) throw new Error(`No hay link de recuperación para ${para}`);
  return decodeURIComponent(token);
}

beforeAll(async () => {
  empresaId = (await crearEmpresa('Recuperacion')).id;
});
beforeEach(() => {
  reiniciarIntentos();
  vaciarBandejaDeSalida();
});
afterAll(desconectarPrisma);

describe('recuperación de contraseña', () => {
  it('responde igual exista o no el email, y solo manda correo si existe', async () => {
    const usuario = await crearUsuario('recupera', [{ empresaId, rol: 'padre' }]);

    const existe = await pedir(usuario.email);
    const noExiste = await pedir('nadie-recupera@test.local');

    expect(existe.status).toBe(200);
    expect(existe.body).toEqual(noExiste.body);
    expect(correosEnviados().map((c) => c.para)).toEqual([usuario.email]);
  });

  it('el token cambia la contraseña una sola vez y cierra las sesiones abiertas', async () => {
    const usuario = await crearUsuario('recupera-ok', [{ empresaId, rol: 'padre' }]);
    const sesion = (await login(usuario.email, CONTRASENA)).body;

    await pedir(usuario.email);
    const token = tokenDelCorreo(usuario.email);
    const guardado = await obtenerPrisma().recuperacionContrasena.findFirstOrThrow({ where: { usuarioId: usuario.id } });
    expect(guardado.tokenHash).toBe(hashearToken(token));

    expect((await restablecer(token, 'corta')).status).toBe(400);

    const respuesta = await restablecer(token, 'nueva-clave-segura');
    expect(respuesta.status).toBe(200);

    expect((await login(usuario.email, CONTRASENA)).status).toBe(401);
    expect((await login(usuario.email, 'nueva-clave-segura')).status).toBe(200);

    // Un solo uso
    const reuso = await restablecer(token, 'otra-clave-segura');
    expect(reuso.status).toBe(400);
    expect(reuso.body.codigo).toBe('TOKEN_INVALIDO');

    // Las sesiones previas quedaron revocadas
    expect((await request(app).get('/api/perfil').set('Authorization', `Bearer ${sesion.tokenAcceso}`)).status).toBe(401);
    expect((await request(app).post('/api/auth/renovar').send({ tokenRenovacion: sesion.tokenRenovacion })).status).toBe(401);
  });

  it('un pedido nuevo anula el anterior y un token vencido no sirve', async () => {
    const usuario = await crearUsuario('recupera-vence', [{ empresaId, rol: 'padre' }]);

    await pedir(usuario.email);
    const primero = tokenDelCorreo(usuario.email);
    await pedir(usuario.email);
    const segundo = tokenDelCorreo(usuario.email);

    expect((await restablecer(primero, 'nueva-clave-segura')).body.codigo).toBe('TOKEN_INVALIDO');

    await obtenerPrisma().recuperacionContrasena.update({
      where: { tokenHash: hashearToken(segundo) },
      data: { venceEn: new Date(Date.now() - 1000) },
    });
    expect((await restablecer(segundo, 'nueva-clave-segura')).body.codigo).toBe('TOKEN_INVALIDO');
  });

  it('limita los pedidos repetidos del mismo email', async () => {
    const usuario = await crearUsuario('recupera-limite', [{ empresaId, rol: 'padre' }]);
    for (let i = 0; i < 5; i++) await pedir(usuario.email);

    expect(correosEnviados().filter((c) => c.para === usuario.email)).toHaveLength(3);
  });
});
