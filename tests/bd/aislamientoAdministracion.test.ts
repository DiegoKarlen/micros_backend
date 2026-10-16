/**
 * Aislamiento de la administración: la empresa A no ve, edita ni referencia nada de B,
 * aunque conozca sus ids.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, tokenDe } from './escenario';

const app = crearApp();

let a: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let b: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let camionetaB: { id: string };
let invitacionB: { id: string };

beforeAll(async () => {
  a = await crearEmpresaConDatos('AisA');
  b = await crearEmpresaConDatos('AisB');
  camionetaB = await obtenerPrisma().camioneta.create({ data: { empresaId: b.empresa.id, patente: 'BB111BB', capacidad: 10 } });
  invitacionB = await obtenerPrisma().invitacion.create({
    data: {
      empresaId: b.empresa.id,
      email: 'pendiente@test.local',
      rol: 'padre',
      token: `hash-${b.empresa.id}`,
      invitadoPorId: b.responsable.id,
      venceEn: new Date(Date.now() + 86_400_000),
    },
  });
});

afterAll(desconectarPrisma);

const comoA = (metodo: 'get' | 'post' | 'put' | 'patch' | 'delete', ruta: string, cuerpo: object = {}) =>
  request(app)[metodo](ruta).set('Authorization', tokenDe(a.responsable)).send(cuerpo);

describe('aislamiento de la administración entre empresas', () => {
  it('los ids de B no existen para A', async () => {
    const asignacionB = await obtenerPrisma().pasajeroRecorrido.findFirstOrThrow({ where: { pasajeroId: b.hijoUno.id } });
    const casos: [Parameters<typeof comoA>[0], string, object?][] = [
      ['get', `/api/camionetas/${camionetaB.id}`],
      ['put', `/api/camionetas/${camionetaB.id}`, { patente: 'AA000AA', capacidad: 5 }],
      ['delete', `/api/camionetas/${camionetaB.id}`],
      ['get', `/api/destinos/${b.destino.id}`],
      ['put', `/api/destinos/${b.destino.id}`, { nombre: 'Otro', tipo: 'otro', direccion: 'Calle 1', lat: 1, lng: 1 }],
      ['delete', `/api/destinos/${b.destino.id}`],
      ['get', `/api/recorridos/${b.recorrido.id}`],
      ['put', `/api/recorridos/${b.recorrido.id}`, { nombre: 'Otro', sentido: 'ida', destinoId: a.destino.id, horaAproximada: '07:00', diasSemana: [1] }],
      ['delete', `/api/recorridos/${b.recorrido.id}`],
      ['post', `/api/recorridos/${b.recorrido.id}/paradas`, { tipo: 'casa', direccion: 'Calle 1', lat: 1, lng: 1 }],
      ['put', `/api/recorridos/${b.recorrido.id}/paradas/orden`, { paradaIds: [b.parada.id] }],
      ['put', `/api/recorridos/${b.recorrido.id}/paradas/${b.parada.id}`, { tipo: 'casa', direccion: 'Calle 1', lat: 1, lng: 1 }],
      ['delete', `/api/recorridos/${b.recorrido.id}/paradas/${b.parada.id}`],
      // Recorrido propio con parada de B
      ['put', `/api/recorridos/${a.recorrido.id}/paradas/${b.parada.id}`, { tipo: 'casa', direccion: 'Calle 1', lat: 1, lng: 1 }],
      ['get', `/api/pasajeros/${b.hijoUno.id}`],
      ['put', `/api/pasajeros/${b.hijoUno.id}`, { nombre: 'X', apellido: 'Y' }],
      ['delete', `/api/pasajeros/${b.hijoUno.id}`],
      ['post', `/api/pasajeros/${b.hijoUno.id}/padres`, { padreId: a.padreUno.id }],
      ['delete', `/api/pasajeros/${b.hijoUno.id}/padres/${b.padreUno.id}`],
      ['post', `/api/pasajeros/${b.hijoUno.id}/recorridos`, { recorridoId: a.recorrido.id, paradaId: a.parada.id }],
      ['put', `/api/pasajeros/${b.hijoUno.id}/recorridos/${asignacionB.id}`, { paradaId: b.parada.id }],
      ['delete', `/api/pasajeros/${b.hijoUno.id}/recorridos/${asignacionB.id}`],
      ['patch', `/api/conductores/${b.conductor.id}`, { activa: false }],
      ['patch', `/api/padres/${b.padreUno.id}`, { activa: false }],
      ['delete', `/api/invitaciones/${invitacionB.id}`],
    ];

    for (const [metodo, ruta, cuerpo] of casos) {
      const respuesta = await comoA(metodo, ruta, cuerpo);
      expect({ ruta, metodo, status: respuesta.status }).toEqual({ ruta, metodo, status: 404 });
    }
  });

  it('A no puede usar referencias de B en sus propios datos', async () => {
    const recorrido = await comoA('post', '/api/recorridos', {
      nombre: 'Mezcla',
      sentido: 'ida',
      destinoId: a.destino.id,
      camionetaId: camionetaB.id,
      horaAproximada: '07:00',
      diasSemana: [1],
    });
    expect(recorrido.status).toBe(400);

    const asignacion = await comoA('post', `/api/pasajeros/${a.hijoUno.id}/recorridos`, { recorridoId: b.recorrido.id, paradaId: b.parada.id });
    expect(asignacion.status).toBe(404);

    const vinculo = await comoA('post', `/api/pasajeros/${a.hijoUno.id}/padres`, { padreId: b.padreUno.id });
    expect(vinculo.status).toBe(400);

    const invitacion = await comoA('post', '/api/invitaciones', { email: 'x@test.local', rol: 'padre', pasajeroId: b.hijoUno.id });
    expect(invitacion.status).toBe(404);
  });

  it('los listados de A no traen nada de B', async () => {
    const listados = await Promise.all(
      ['/api/camionetas', '/api/destinos', '/api/recorridos', '/api/pasajeros', '/api/conductores', '/api/padres', '/api/invitaciones'].map(
        (ruta) => comoA('get', ruta),
      ),
    );
    const idsDeB = [camionetaB.id, b.destino.id, b.recorrido.id, b.hijoUno.id, b.hijoDos.id, b.conductor.id, b.padreUno.id, b.padreDos.id, invitacionB.id];
    const texto = JSON.stringify(listados.map((r) => r.body));
    for (const id of idsDeB) expect(texto).not.toContain(id);
    expect(texto).toContain(a.recorrido.id);
  });

  it('nada de B cambió', async () => {
    expect(await obtenerPrisma().camioneta.findUnique({ where: { id: camionetaB.id } })).not.toBeNull();
    expect((await obtenerPrisma().pasajero.findUniqueOrThrow({ where: { id: b.hijoUno.id } })).activo).toBe(true);
    expect(await obtenerPrisma().membresia.count({ where: { empresaId: b.empresa.id, activa: false } })).toBe(0);
  });
});
