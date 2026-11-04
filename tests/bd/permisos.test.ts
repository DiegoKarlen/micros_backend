/**
 * Matriz de permisos por rol y ruta (estilo routes.permissions.test de MediGest).
 *
 * Cada caso pega contra la app real con un usuario de cada rol de la misma empresa,
 * con ids que no existen y body vacío: así no se modifica nada.
 * - Permitido: la request pasa los middlewares de acceso (no responde 401 ni 403;
 *   después puede dar 400 por el body o 404 por el id).
 * - Prohibido: 403. Sin token: 401.
 * Cada ruta nueva se suma acá.
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { desconectarPrisma } from '../../src/utils/prisma';
import { crearEmpresa, crearUsuario, tokenDe } from './escenario';

const app = crearApp();

type Rol = 'admin' | 'empresa' | 'conductor' | 'padre';
const ROLES: Rol[] = ['admin', 'empresa', 'conductor', 'padre'];
const TODOS = ROLES;
const ADMIN: Rol[] = ['admin'];
const GESTION: Rol[] = ['admin', 'empresa'];
const GESTION_Y_CONDUCTOR: Rol[] = ['admin', 'empresa', 'conductor'];

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';

const id = randomUUID();
const otroId = randomUUID();

// [método, ruta, roles que pasan]
const MATRIZ: [Metodo, string, Rol[]][] = [
  ['get', '/api/perfil', TODOS],
  ['put', '/api/perfil', TODOS],
  ['put', '/api/perfil/contrasena', TODOS],
  ['delete', '/api/perfil', TODOS],
  ['post', '/api/admin/suscripciones/2099-01/cerrar', ADMIN],
  ['get', '/api/viajes/historial', GESTION_Y_CONDUCTOR],
  ['get', '/api/viajes/historial/exportar', GESTION_Y_CONDUCTOR],

  ['get', '/api/admin/empresas', ADMIN],
  ['post', '/api/admin/empresas', ADMIN],
  ['get', `/api/admin/empresas/${id}`, ADMIN],
  ['put', `/api/admin/empresas/${id}`, ADMIN],
  ['post', `/api/admin/empresas/${id}/suspender`, ADMIN],
  ['post', `/api/admin/empresas/${id}/reactivar`, ADMIN],
  ['post', `/api/admin/empresas/${id}/baja`, ADMIN],
  ['post', `/api/admin/empresas/${id}/responsables`, ADMIN],
  ['get', '/api/admin/franjas', ADMIN],
  ['post', '/api/admin/franjas', ADMIN],
  ['put', `/api/admin/franjas/${id}`, ADMIN],
  ['delete', `/api/admin/franjas/${id}`, ADMIN],
  ['get', '/api/admin/suscripciones', ADMIN],
  ['post', `/api/admin/suscripciones/${id}/2026-10/pagar`, ADMIN],

  ['get', '/api/suscripcion', GESTION],

  ['get', '/api/camionetas', GESTION],
  ['get', `/api/camionetas/${id}`, GESTION],
  ['post', '/api/camionetas', GESTION],
  ['put', `/api/camionetas/${id}`, GESTION],
  ['delete', `/api/camionetas/${id}`, GESTION],

  ['get', '/api/destinos', GESTION],
  ['get', `/api/destinos/${id}`, GESTION],
  ['post', '/api/destinos', GESTION],
  ['put', `/api/destinos/${id}`, GESTION],
  ['delete', `/api/destinos/${id}`, GESTION],

  ['get', '/api/geocodificacion?direccion=Av%2018%20de%20Julio%201360', GESTION_Y_CONDUCTOR],
  ['get', '/api/geocodificacion/sugerencias?texto=Escuela%20N%201', GESTION_Y_CONDUCTOR],

  ['get', '/api/conductores', GESTION],
  ['patch', `/api/conductores/${id}`, GESTION],
  ['get', '/api/padres', GESTION_Y_CONDUCTOR],
  ['patch', `/api/padres/${id}`, GESTION],

  ['get', '/api/invitaciones', TODOS],
  ['post', '/api/invitaciones', TODOS],
  ['post', `/api/invitaciones/${id}/link`, TODOS],
  ['delete', `/api/invitaciones/${id}`, TODOS],

  ['get', '/api/recorridos', GESTION_Y_CONDUCTOR],
  ['get', `/api/recorridos/${id}`, GESTION_Y_CONDUCTOR],
  ['post', '/api/recorridos', GESTION],
  ['post', '/api/recorridos/asistente', GESTION],
  ['put', `/api/recorridos/${id}`, GESTION],
  ['delete', `/api/recorridos/${id}`, GESTION],
  ['post', `/api/recorridos/${id}/paradas`, GESTION],
  ['put', `/api/recorridos/${id}/paradas/orden`, GESTION],
  ['put', `/api/recorridos/${id}/paradas/${otroId}`, GESTION],
  ['delete', `/api/recorridos/${id}/paradas/${otroId}`, GESTION],

  ['get', '/api/pasajeros', TODOS],
  ['get', `/api/pasajeros/${id}`, TODOS],
  ['post', '/api/pasajeros', GESTION_Y_CONDUCTOR],
  ['put', `/api/pasajeros/${id}`, GESTION],
  ['delete', `/api/pasajeros/${id}`, GESTION],
  ['post', `/api/pasajeros/${id}/padres`, GESTION],
  ['delete', `/api/pasajeros/${id}/padres/${otroId}`, GESTION],
  ['post', `/api/pasajeros/${id}/recorridos`, GESTION_Y_CONDUCTOR],
  ['put', `/api/pasajeros/${id}/recorridos`, GESTION_Y_CONDUCTOR],
  ['put', `/api/pasajeros/${id}/recorridos/${otroId}`, GESTION],
  ['delete', `/api/pasajeros/${id}/recorridos/${otroId}`, GESTION],

  ['get', '/api/viajes', TODOS],
  ['get', '/api/viajes/en-curso', GESTION],
  ['post', '/api/viajes', ['admin', 'conductor']],
  ['get', `/api/viajes/${id}`, TODOS],
  ['post', `/api/viajes/${id}/llegada`, ['admin', 'conductor']],
  ['post', `/api/viajes/${id}/terminar`, ['admin', 'conductor']],
  ['post', `/api/viajes/${id}/cancelar`, ['admin', 'conductor']],
  ['put', `/api/viajes/${id}/pasajeros/${otroId}`, ['admin', 'conductor']],
  ['post', `/api/viajes/${id}/ubicaciones`, ['admin', 'conductor']],
  ['get', '/api/admin/viajes-en-curso', ADMIN],

  ['get', '/api/ausencias', ['admin', 'padre']],
  ['post', '/api/ausencias', ['admin', 'padre']],
  ['delete', `/api/ausencias/${id}`, ['admin', 'padre']],

  ['get', '/api/avisos', TODOS],
  ['post', '/api/avisos/leidos', TODOS],
  ['get', '/api/avisos/preferencias', TODOS],
  ['put', '/api/avisos/preferencias', TODOS],

  ['get', '/api/mensajes', TODOS],
  ['post', '/api/mensajes', GESTION_Y_CONDUCTOR],
  ['post', '/api/mensajes/a-la-empresa', ['admin', 'padre']],
  ['post', `/api/mensajes/${id}/respuestas`, TODOS],
  ['post', `/api/mensajes/${id}/leido`, TODOS],
  ['get', '/api/mensajes-rapidos', GESTION_Y_CONDUCTOR],
  ['post', '/api/mensajes-rapidos', GESTION],
  ['put', `/api/mensajes-rapidos/${id}`, GESTION],
  ['delete', `/api/mensajes-rapidos/${id}`, GESTION],

  // App del celular
  ['post', '/api/dispositivos', TODOS],
  ['delete', '/api/dispositivos', TODOS],
  ['get', '/api/app/mis-hijos', ['admin', 'padre']],
  ['get', '/api/app/recorridos-del-dia', ['admin', 'conductor']],
  ['get', '/api/app/viajes-en-curso', ['admin', 'padre']],
];

const usuarios = {} as Record<Rol, { id: string; tokenVersion: number }>;
let empresaId: string;

beforeAll(async () => {
  empresaId = (await crearEmpresa('Permisos')).id;
  usuarios.admin = await crearUsuario('admin', [], { esAdminSistema: true });
  usuarios.empresa = await crearUsuario('empresa', [{ empresaId, rol: 'empresa' }]);
  usuarios.conductor = await crearUsuario('conductor', [{ empresaId, rol: 'conductor' }]);
  usuarios.padre = await crearUsuario('padre', [{ empresaId, rol: 'padre' }]);
});

afterAll(desconectarPrisma);

const enviar = (metodo: Metodo, ruta: string, autorizacion?: string) => {
  const req = request(app)[metodo](ruta).set(HEADER_EMPRESA, empresaId);
  return autorizacion ? req.set('Authorization', autorizacion) : req;
};

describe('matriz de permisos por rol', () => {
  const casos = MATRIZ.flatMap(([metodo, ruta, permitidos]) =>
    ROLES.map((rol) => [metodo.toUpperCase(), ruta, rol, permitidos.includes(rol)] as const),
  );

  test.each(casos)('%s %s como %s → pasa: %s', async (metodo, ruta, rol, permitido) => {
    const respuesta = await enviar(metodo.toLowerCase() as Metodo, ruta, tokenDe(usuarios[rol])).send({});

    if (permitido) {
      expect([401, 403]).not.toContain(respuesta.status);
      expect(respuesta.status).toBeLessThan(500);
    } else {
      expect(respuesta.status).toBe(403);
    }
  });

  test('sin token ninguna ruta protegida responde', async () => {
    for (const [metodo, ruta] of [...MATRIZ, ['post', '/api/auth/logout-todas'] as const]) {
      const respuesta = await enviar(metodo as Metodo, ruta);
      expect(respuesta.status).toBe(401);
    }
  });

  test('un token con firma inválida no entra', async () => {
    const respuesta = await request(app).get('/api/perfil').set('Authorization', 'Bearer no-es-un-jwt');
    expect(respuesta.status).toBe(401);
    expect(respuesta.body.codigo).toBe('SESION_INVALIDA');
  });
});
