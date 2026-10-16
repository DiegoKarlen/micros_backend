/**
 * Matriz de permisos por rol y ruta (estilo routes.permissions.test de MediGest).
 *
 * Cada caso pega contra la app real con un usuario de cada rol de la misma empresa.
 * Permitido = la request pasa los middlewares (2xx); prohibido = 403; sin token = 401.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { vaciarBandejaDeSalida } from '../../src/services/correoService';
import { desconectarPrisma } from '../../src/utils/prisma';
import { crearEmpresa, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();

type Rol = 'admin' | 'empresa' | 'conductor' | 'padre';
const ROLES: Rol[] = ['admin', 'empresa', 'conductor', 'padre'];
const TODOS = ROLES;
const GESTION: Rol[] = ['admin', 'empresa'];
const INVITAN_PADRES: Rol[] = ['admin', 'empresa', 'conductor'];

type Caso = { metodo: 'get' | 'post'; ruta: string; cuerpo?: () => object; permitidos: Rol[] };

const invitar = (rol: string) => () => ({ email: `invitado-${sufijo()}@test.local`, rol });

const MATRIZ: Caso[] = [
  { metodo: 'get', ruta: '/api/perfil', permitidos: TODOS },
  { metodo: 'get', ruta: '/api/pasajeros', permitidos: TODOS },
  { metodo: 'get', ruta: '/api/viajes', permitidos: TODOS },
  { metodo: 'post', ruta: '/api/invitaciones', cuerpo: invitar('padre'), permitidos: INVITAN_PADRES },
  { metodo: 'post', ruta: '/api/invitaciones', cuerpo: invitar('conductor'), permitidos: GESTION },
  { metodo: 'post', ruta: '/api/invitaciones', cuerpo: invitar('empresa'), permitidos: GESTION },
];

const usuarios = {} as Record<Rol, { id: string; tokenVersion: number }>;
let empresaId: string;

beforeAll(async () => {
  const empresa = await crearEmpresa('Permisos');
  empresaId = empresa.id;
  usuarios.admin = await crearUsuario('admin', [], { esAdminSistema: true });
  usuarios.empresa = await crearUsuario('empresa', [{ empresaId, rol: 'empresa' }]);
  usuarios.conductor = await crearUsuario('conductor', [{ empresaId, rol: 'conductor' }]);
  usuarios.padre = await crearUsuario('padre', [{ empresaId, rol: 'padre' }]);
});

afterAll(async () => {
  vaciarBandejaDeSalida();
  await desconectarPrisma();
});

const enviar = (caso: Caso, autorizacion?: string) => {
  let req = request(app)[caso.metodo](caso.ruta).set(HEADER_EMPRESA, empresaId);
  if (autorizacion) req = req.set('Authorization', autorizacion);
  return caso.cuerpo ? req.send(caso.cuerpo()) : req;
};

const etiqueta = (caso: Caso) => `${caso.metodo.toUpperCase()} ${caso.ruta}${caso.cuerpo ? ` (rol ${String((caso.cuerpo() as { rol: string }).rol)})` : ''}`;

describe('matriz de permisos por rol', () => {
  const casos = MATRIZ.flatMap((caso) => ROLES.map((rol) => [etiqueta(caso), rol, caso.permitidos.includes(rol), caso] as const));

  test.each(casos)('%s como %s → permitido: %s', async (_etiqueta, rol, permitido, caso) => {
    const respuesta = await enviar(caso, tokenDe(usuarios[rol]));

    if (permitido) {
      expect(respuesta.status).toBeGreaterThanOrEqual(200);
      expect(respuesta.status).toBeLessThan(300);
    } else {
      expect(respuesta.status).toBe(403);
    }
  });

  test('sin token ninguna ruta protegida responde', async () => {
    for (const caso of [...MATRIZ, { metodo: 'post', ruta: '/api/auth/logout-todas', permitidos: [] } as Caso]) {
      const respuesta = await enviar(caso);
      expect(respuesta.status).toBe(401);
    }
  });

  test('un token con firma inválida no entra', async () => {
    const respuesta = await request(app).get('/api/perfil').set('Authorization', 'Bearer no-es-un-jwt');
    expect(respuesta.status).toBe(401);
    expect(respuesta.body.codigo).toBe('SESION_INVALIDA');
  });
});
