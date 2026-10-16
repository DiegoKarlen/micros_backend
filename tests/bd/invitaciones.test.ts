import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { correosEnviados, vaciarBandejaDeSalida } from '../../src/services/correoService';
import { reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { hashearToken } from '../../src/utils/tokens';
import { CONTRASENA, crearEmpresa, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();

let empresa: Awaited<ReturnType<typeof crearEmpresa>>;
let responsable: Awaited<ReturnType<typeof crearUsuario>>;
let conductor: Awaited<ReturnType<typeof crearUsuario>>;

const invitar = (quien: { id: string; tokenVersion: number }, datos: object, empresaId = empresa.id) =>
  request(app).post('/api/invitaciones').set('Authorization', tokenDe(quien)).set(HEADER_EMPRESA, empresaId).send(datos);

// El token viaja solo en el email: se saca del link del último correo
function tokenDelUltimoCorreo(para: string) {
  const correo = [...correosEnviados()].reverse().find((c) => c.para === para);
  if (!correo) throw new Error(`No hay correo para ${para}`);
  const token = /token=([^\s&]+)/.exec(correo.texto)?.[1];
  if (!token) throw new Error('El correo no tiene link');
  return decodeURIComponent(token);
}

const aceptar = (datos: object) => request(app).post('/api/invitaciones/aceptar').send(datos);
const emailNuevo = () => `invitado-${sufijo()}@test.local`;

beforeAll(async () => {
  empresa = await crearEmpresa('Invitaciones');
  responsable = await crearUsuario('inv-empresa', [{ empresaId: empresa.id, rol: 'empresa' }]);
  conductor = await crearUsuario('inv-conductor', [{ empresaId: empresa.id, rol: 'conductor' }]);
});
beforeEach(() => {
  reiniciarIntentos();
  vaciarBandejaDeSalida();
});
afterAll(desconectarPrisma);

describe('invitaciones', () => {
  it('la empresa invita a un email nuevo, que acepta creando su usuario y entra', async () => {
    const email = emailNuevo();
    const creada = await invitar(responsable, { email, rol: 'conductor' });
    expect(creada.status).toBe(201);
    expect(creada.body).not.toHaveProperty('token');

    const token = tokenDelUltimoCorreo(email);
    const guardada = await obtenerPrisma().invitacion.findUniqueOrThrow({ where: { id: creada.body.id } });
    expect(guardada.token).toBe(hashearToken(token));

    const consulta = await request(app).get(`/api/invitaciones/${token}`);
    expect(consulta.body).toMatchObject({ empresa: empresa.razonSocial, rol: 'conductor', vencida: false, aceptada: false, usuarioExistente: false });

    const corta = await aceptar({ token, nombre: 'Ana', apellido: 'Ruiz', contrasena: '1234567' });
    expect(corta.status).toBe(400);
    const incompleta = await aceptar({ token });
    expect(incompleta.body.codigo).toBe('DATOS_INCOMPLETOS');

    const aceptada = await aceptar({ token, nombre: 'Ana', apellido: 'Ruiz', contrasena: 'clave-nueva-123' });
    expect(aceptada.status).toBe(201);
    expect(aceptada.body.usuarioNuevo).toBe(true);

    const login = await request(app).post('/api/auth/login').send({ email, contrasena: 'clave-nueva-123' });
    expect(login.status).toBe(200);
    expect(login.body.usuario.membresias).toEqual([{ empresa: { id: empresa.id, razonSocial: empresa.razonSocial }, roles: ['conductor'] }]);

    const otraVez = await aceptar({ token, nombre: 'Ana', apellido: 'Ruiz', contrasena: 'clave-nueva-123' });
    expect(otraVez.status).toBe(409);
    expect(otraVez.body.codigo).toBe('INVITACION_USADA');
  });

  it('si el email ya tiene usuario, aceptar le suma la membresía sin tocar su contraseña', async () => {
    const otraEmpresa = await crearEmpresa('Otra');
    const existente = await crearUsuario('ya-existe', [{ empresaId: otraEmpresa.id, rol: 'padre' }]);

    await invitar(conductor, { email: existente.email, rol: 'padre' });
    const token = tokenDelUltimoCorreo(existente.email);
    expect((await request(app).get(`/api/invitaciones/${token}`)).body.usuarioExistente).toBe(true);

    const aceptada = await aceptar({ token, contrasena: 'no-se-usa-123' });
    expect(aceptada.status).toBe(201);
    expect(aceptada.body.usuarioNuevo).toBe(false);

    const login = await request(app).post('/api/auth/login').send({ email: existente.email, contrasena: CONTRASENA });
    expect(login.status).toBe(200);
    const empresas = login.body.usuario.membresias.map((m: { empresa: { id: string } }) => m.empresa.id).sort();
    expect(empresas).toEqual([empresa.id, otraEmpresa.id].sort());
  });

  it('el conductor solo puede invitar padres', async () => {
    expect((await invitar(conductor, { email: emailNuevo(), rol: 'padre' })).status).toBe(201);
    for (const rol of ['conductor', 'empresa']) {
      const respuesta = await invitar(conductor, { email: emailNuevo(), rol });
      expect(respuesta.status).toBe(403);
      expect(respuesta.body.codigo).toBe('ROL_NO_PERMITIDO');
    }
  });

  it('el admin del sistema invita en cualquier empresa con el header', async () => {
    const admin = await crearUsuario('inv-admin', [], { esAdminSistema: true });
    const respuesta = await invitar(admin, { email: emailNuevo(), rol: 'empresa' });

    expect(respuesta.status).toBe(201);
    const guardada = await obtenerPrisma().invitacion.findUniqueOrThrow({ where: { id: respuesta.body.id } });
    expect(guardada).toMatchObject({ empresaId: empresa.id, invitadoPorId: admin.id });
  });

  it('una invitación vencida no se puede aceptar', async () => {
    const email = emailNuevo();
    const creada = await invitar(responsable, { email, rol: 'padre' });
    const token = tokenDelUltimoCorreo(email);
    await obtenerPrisma().invitacion.update({ where: { id: creada.body.id }, data: { venceEn: new Date(Date.now() - 1000) } });

    expect((await request(app).get(`/api/invitaciones/${token}`)).body.vencida).toBe(true);
    const respuesta = await aceptar({ token, nombre: 'Luis', apellido: 'Paz', contrasena: 'clave-nueva-123' });
    expect(respuesta.status).toBe(410);
    expect(respuesta.body.codigo).toBe('INVITACION_VENCIDA');
  });

  it('un token inexistente responde 404 y los datos inválidos 400', async () => {
    expect((await request(app).get('/api/invitaciones/no-existe')).status).toBe(404);
    expect((await invitar(responsable, { email: 'no-es-email', rol: 'padre' })).status).toBe(400);
    expect((await invitar(responsable, { email: emailNuevo(), rol: 'admin' })).status).toBe(400);
  });
});
