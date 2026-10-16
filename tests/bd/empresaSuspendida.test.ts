/**
 * Empresa suspendida o dada de baja: se cortan solo las membresías de esa empresa,
 * al iniciar sesión y en cada request.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { CONTRASENA, crearEmpresa, crearUsuario, tokenDe } from './escenario';

const app = crearApp();
const login = (email: string) => request(app).post('/api/auth/login').send({ email, contrasena: CONTRASENA });

beforeEach(reiniciarIntentos);
afterAll(desconectarPrisma);

describe('empresa suspendida', () => {
  it('un usuario cuya única empresa está suspendida o de baja no puede iniciar sesión', async () => {
    for (const estado of ['suspendida', 'baja'] as const) {
      const empresa = await crearEmpresa('Cortada', estado);
      const usuario = await crearUsuario(`solo-${estado}`, [{ empresaId: empresa.id, rol: 'conductor' }]);

      const respuesta = await login(usuario.email);
      expect(respuesta.status).toBe(403);
      expect(respuesta.body.codigo).toBe('SIN_EMPRESA_ACTIVA');
    }
  });

  it('suspender la empresa corta las sesiones abiertas en la siguiente request', async () => {
    const empresa = await crearEmpresa('Activa');
    const usuario = await crearUsuario('sesion-abierta', [{ empresaId: empresa.id, rol: 'empresa' }]);
    const sesion = await login(usuario.email);
    expect(sesion.status).toBe(200);
    const autorizacion = `Bearer ${sesion.body.tokenAcceso}`;
    expect((await request(app).get('/api/perfil').set('Authorization', autorizacion)).status).toBe(200);

    await obtenerPrisma().empresa.update({ where: { id: empresa.id }, data: { estado: 'suspendida' } });

    const perfil = await request(app).get('/api/perfil').set('Authorization', autorizacion);
    expect(perfil.status).toBe(401);
    expect(perfil.body.codigo).toBe('SIN_EMPRESA_ACTIVA');

    const renovada = await request(app).post('/api/auth/renovar').send({ tokenRenovacion: sesion.body.tokenRenovacion });
    expect(renovada.status).toBe(401);
    expect(renovada.body.codigo).toBe('SIN_EMPRESA_ACTIVA');
  });

  it('con otra empresa activa sigue entrando y ve solo esa', async () => {
    const activa = await crearEmpresa('Activa');
    const suspendida = await crearEmpresa('Suspendida', 'suspendida');
    const padre = await crearUsuario('padre-dos-empresas', [
      { empresaId: activa.id, rol: 'padre' },
      { empresaId: suspendida.id, rol: 'padre' },
    ]);

    const sesion = await login(padre.email);
    expect(sesion.status).toBe(200);
    expect(sesion.body.usuario.membresias.map((m: { empresa: { id: string } }) => m.empresa.id)).toEqual([activa.id]);

    const perfil = await request(app).get('/api/perfil').set('Authorization', tokenDe(padre));
    expect(perfil.body.membresias).toHaveLength(1);
    expect(perfil.body.membresias[0]).toMatchObject({ empresa: { id: activa.id }, roles: ['padre'] });

    // Sin header usa la única vigente; con el header de la suspendida, 403
    const sinHeader = await request(app).get('/api/pasajeros').set('Authorization', tokenDe(padre));
    expect(sinHeader.status).toBe(200);
    const enSuspendida = await request(app)
      .get('/api/pasajeros')
      .set('Authorization', tokenDe(padre))
      .set(HEADER_EMPRESA, suspendida.id);
    expect(enSuspendida.status).toBe(403);
  });

  it('una membresía desactivada tampoco cuenta', async () => {
    const empresa = await crearEmpresa('Activa');
    const usuario = await crearUsuario('membresia-inactiva', [{ empresaId: empresa.id, rol: 'conductor' }]);
    await obtenerPrisma().membresia.updateMany({ where: { usuarioId: usuario.id }, data: { activa: false } });

    const respuesta = await login(usuario.email);
    expect(respuesta.status).toBe(403);
    expect(respuesta.body.codigo).toBe('SIN_EMPRESA_ACTIVA');
  });

  it('el admin del sistema entra aunque no tenga membresías', async () => {
    const admin = await crearUsuario('admin-sin-empresa', [], { esAdminSistema: true });
    const respuesta = await login(admin.email);

    expect(respuesta.status).toBe(200);
    expect(respuesta.body.usuario.esAdminSistema).toBe(true);
  });
});
