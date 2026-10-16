/**
 * Aislamiento entre empresas: un usuario de la empresa A nunca ve datos de B,
 * y un padre ve solo sus pasajeros y sus viajes.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { desconectarPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, crearUsuario, tokenDe } from './escenario';

const app = crearApp();

let a: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let b: Awaited<ReturnType<typeof crearEmpresaConDatos>>;

beforeAll(async () => {
  a = await crearEmpresaConDatos('EmpresaA');
  b = await crearEmpresaConDatos('EmpresaB');
});

afterAll(desconectarPrisma);

const ids = (lista: { id: string }[]) => lista.map((item) => item.id).sort();

describe('aislamiento entre empresas', () => {
  it.each(['responsable', 'conductor', 'padreUno'] as const)(
    '%s de A con el header de B recibe 403 en todas las rutas de datos',
    async (quien) => {
      for (const ruta of ['/api/pasajeros', '/api/viajes']) {
        const respuesta = await request(app)
          .get(ruta)
          .set('Authorization', tokenDe(a[quien]))
          .set(HEADER_EMPRESA, b.empresa.id);
        expect(respuesta.status).toBe(403);
        expect(respuesta.body.codigo).toBe('EMPRESA_AJENA');
      }
      const invitacion = await request(app)
        .post('/api/invitaciones')
        .set('Authorization', tokenDe(a[quien]))
        .set(HEADER_EMPRESA, b.empresa.id)
        .send({ email: 'x@test.local', rol: 'padre', pasajeroId: b.hijoUno.id });
      expect(invitacion.status).toBe(403);
    },
  );

  it('la empresa A ve sus pasajeros y viajes y ninguno de B', async () => {
    const pasajeros = await request(app).get('/api/pasajeros').set('Authorization', tokenDe(a.responsable));
    const viajes = await request(app).get('/api/viajes').set('Authorization', tokenDe(a.responsable));

    expect(ids(pasajeros.body)).toEqual(ids([a.hijoUno, a.hijoDos]));
    expect(ids(viajes.body)).toEqual(ids([a.viajeUno, a.viajeDos]));
  });

  it('el conductor ve los pasajeros de sus recorridos', async () => {
    const pasajeros = await request(app).get('/api/pasajeros').set('Authorization', tokenDe(b.conductor));
    expect(ids(pasajeros.body)).toEqual(ids([b.hijoUno, b.hijoDos]));
  });

  it('un padre ve solo sus pasajeros y los viajes en los que van', async () => {
    const pasajeros = await request(app).get('/api/pasajeros').set('Authorization', tokenDe(a.padreUno));
    const viajes = await request(app).get('/api/viajes').set('Authorization', tokenDe(a.padreUno));

    expect(ids(pasajeros.body)).toEqual([a.hijoUno.id]);
    expect(ids(viajes.body)).toEqual([a.viajeUno.id]);
  });

  it('el admin del sistema entra a la empresa que indica el header', async () => {
    const admin = await crearUsuario('admin-aislamiento', [], { esAdminSistema: true });
    const pasajeros = await request(app)
      .get('/api/pasajeros')
      .set('Authorization', tokenDe(admin))
      .set(HEADER_EMPRESA, b.empresa.id);

    expect(ids(pasajeros.body)).toEqual(ids([b.hijoUno, b.hijoDos]));
  });

  describe('usuario con membresías en las dos empresas', () => {
    let doble: Awaited<ReturnType<typeof crearUsuario>>;

    beforeAll(async () => {
      doble = await crearUsuario('doble', [
        { empresaId: a.empresa.id, rol: 'padre' },
        { empresaId: b.empresa.id, rol: 'empresa' },
      ]);
    });

    it('sin header tiene que elegir la empresa', async () => {
      const respuesta = await request(app).get('/api/pasajeros').set('Authorization', tokenDe(doble));
      expect(respuesta.status).toBe(400);
      expect(respuesta.body.codigo).toBe('EMPRESA_REQUERIDA');
    });

    it('con cada header ve los datos de esa empresa con el rol que tiene ahí', async () => {
      const enA = await request(app)
        .get('/api/pasajeros')
        .set('Authorization', tokenDe(doble))
        .set(HEADER_EMPRESA, a.empresa.id);
      const enB = await request(app)
        .get('/api/pasajeros')
        .set('Authorization', tokenDe(doble))
        .set(HEADER_EMPRESA, b.empresa.id);

      // En A es padre sin hijos cargados; en B es empresa y ve todo
      expect(enA.body).toEqual([]);
      expect(ids(enB.body)).toEqual(ids([b.hijoUno, b.hijoDos]));
    });
  });
});
