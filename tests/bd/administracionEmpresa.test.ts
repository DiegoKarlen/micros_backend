/**
 * Administración de la empresa: camionetas, destinos, recorridos con paradas, pasajeros,
 * padres, asignaciones, conductores; y lo que puede hacer el conductor.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { vaciarBandejaDeSalida } from '../../src/services/correoService';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresaConDatos, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();

let datos: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
type Quien = { id: string; tokenVersion: number };

const llamar = (quien: Quien) => {
  const conSesion = <T extends request.Test>(req: T) =>
    req.set('Authorization', tokenDe(quien)).set(HEADER_EMPRESA, datos.empresa.id);
  return {
    get: (ruta: string) => conSesion(request(app).get(ruta)),
    post: (ruta: string, cuerpo: object = {}) => conSesion(request(app).post(ruta)).send(cuerpo),
    put: (ruta: string, cuerpo: object = {}) => conSesion(request(app).put(ruta)).send(cuerpo),
    patch: (ruta: string, cuerpo: object = {}) => conSesion(request(app).patch(ruta)).send(cuerpo),
    delete: (ruta: string) => conSesion(request(app).delete(ruta)),
  };
};

const empresa = () => llamar(datos.responsable);
const conductor = () => llamar(datos.conductor);
const ubicacion = { lat: -34.6, lng: -58.4 };

beforeAll(async () => {
  datos = await crearEmpresaConDatos('Administra');
});
beforeEach(vaciarBandejaDeSalida);
afterAll(desconectarPrisma);

describe('camionetas', () => {
  it('normaliza la patente, no la deja repetir y no borra una camioneta en uso', async () => {
    const patente = `ab ${sufijo().slice(0, 3)} cd`;
    const alta = await empresa().post('/api/camionetas', { patente, marcaModelo: 'Sprinter', capacidad: 19 });
    expect(alta.status).toBe(201);
    expect(alta.body.patente).toBe(patente.replace(/\s/g, '').toUpperCase());

    expect((await empresa().post('/api/camionetas', { patente, capacidad: 10 })).status).toBe(409);
    expect((await empresa().post('/api/camionetas', { patente: 'x', capacidad: 0 })).status).toBe(400);

    const editada = await empresa().put(`/api/camionetas/${alta.body.id}`, { patente, capacidad: 15, activa: false });
    expect(editada.body).toMatchObject({ capacidad: 15, activa: false });

    await obtenerPrisma().recorrido.update({ where: { id: datos.recorrido.id }, data: { camionetaId: alta.body.id } });
    expect((await empresa().delete(`/api/camionetas/${alta.body.id}`)).status).toBe(409);
    await obtenerPrisma().recorrido.update({ where: { id: datos.recorrido.id }, data: { camionetaId: null } });
    expect((await empresa().delete(`/api/camionetas/${alta.body.id}`)).status).toBe(204);
  });
});

describe('destinos', () => {
  it('sin clave de Google exige lat/lng; con lat/lng los guarda', async () => {
    const sinUbicacion = await empresa().post('/api/destinos', { nombre: 'Club', tipo: 'club', direccion: 'Av. Siempreviva 742' });
    expect(sinUbicacion.status).toBe(400);
    expect(sinUbicacion.body.codigo).toBe('UBICACION_REQUERIDA');

    const alta = await empresa().post('/api/destinos', { nombre: 'Club', tipo: 'club', direccion: 'Av. Siempreviva 742', ...ubicacion });
    expect(alta.status).toBe(201);
    expect(alta.body).toMatchObject({ nombre: 'Club', ...ubicacion });

    // Misma dirección sin coordenadas: se mantienen
    const editada = await empresa().put(`/api/destinos/${alta.body.id}`, { nombre: 'Club Social', tipo: 'club', direccion: 'Av. Siempreviva 742' });
    expect(editada.body).toMatchObject({ nombre: 'Club Social', ...ubicacion });

    expect((await empresa().delete(`/api/destinos/${datos.destino.id}`)).status).toBe(409);
    expect((await empresa().delete(`/api/destinos/${alta.body.id}`)).status).toBe(204);
  });

  it('la búsqueda de direcciones avisa que no hay geocodificación', async () => {
    const respuesta = await empresa().get('/api/geocodificacion?direccion=18%20de%20Julio%201360');
    expect(respuesta.body).toEqual({ disponible: false, proveedor: 'nominatim', resultado: null });
  });
});

describe('recorridos y paradas', () => {
  const nuevoRecorrido = (extra: object = {}) =>
    empresa().post('/api/recorridos', {
      nombre: `Vuelta ${sufijo()}`,
      sentido: 'vuelta',
      destinoId: datos.destino.id,
      conductorId: datos.conductor.id,
      horaAproximada: '17:30',
      diasSemana: [5, 1, 3, 1],
      ...extra,
    });

  it('crea el recorrido con el destino como primera parada y valida las referencias', async () => {
    const alta = await nuevoRecorrido();
    expect(alta.status).toBe(201);
    expect(alta.body).toMatchObject({ sentido: 'vuelta', horaAproximada: '17:30', diasSemana: [1, 3, 5] });
    expect(alta.body.paradas).toEqual([expect.objectContaining({ orden: 1, tipo: 'destino' })]);

    const otraEmpresa = await crearEmpresaConDatos('Ajena');
    expect((await nuevoRecorrido({ destinoId: otraEmpresa.destino.id })).status).toBe(400);
    expect((await nuevoRecorrido({ conductorId: otraEmpresa.conductor.id })).status).toBe(400);
    expect((await nuevoRecorrido({ horaAproximada: '25:00' })).status).toBe(400);
    expect((await nuevoRecorrido({ diasSemana: [] })).status).toBe(400);
  });

  it('agrega, edita, reordena y borra paradas manteniendo la numeración', async () => {
    const recorrido = (await nuevoRecorrido()).body;
    const ruta = `/api/recorridos/${recorrido.id}/paradas`;

    await empresa().post(ruta, { tipo: 'casa', direccion: 'Casa A', ...ubicacion, horaEstimada: '17:45' });
    const conDos = await empresa().post(ruta, { tipo: 'casa', direccion: 'Casa B', ...ubicacion });
    expect(conDos.status).toBe(201);
    expect(conDos.body.map((p: { orden: number; direccion: string }) => [p.orden, p.direccion])).toEqual([
      [1, datos.destino.direccion],
      [2, 'Casa A'],
      [3, 'Casa B'],
    ]);
    expect((await empresa().post(ruta, { tipo: 'casa', direccion: 'Sin coordenadas' })).status).toBe(400);

    const [destino, casaA, casaB] = conDos.body;
    const reordenadas = await empresa().put(`${ruta}/orden`, { paradaIds: [destino.id, casaB.id, casaA.id] });
    expect(reordenadas.body.map((p: { direccion: string }) => p.direccion)).toEqual([datos.destino.direccion, 'Casa B', 'Casa A']);
    expect((await empresa().put(`${ruta}/orden`, { paradaIds: [destino.id, casaB.id] })).status).toBe(400);

    const editada = await empresa().put(`${ruta}/${casaA.id}`, { tipo: 'casa', direccion: 'Casa A', horaEstimada: '18:00' });
    expect(editada.body.find((p: { id: string }) => p.id === casaA.id).horaEstimada).toBe('18:00');

    const borrada = await empresa().delete(`${ruta}/${casaB.id}`);
    expect(borrada.body.map((p: { orden: number; direccion: string }) => [p.orden, p.direccion])).toEqual([
      [1, datos.destino.direccion],
      [2, 'Casa A'],
    ]);
  });

  it('no borra una parada con pasajeros ni un recorrido con viajes', async () => {
    expect((await empresa().delete(`/api/recorridos/${datos.recorrido.id}/paradas/${datos.parada.id}`)).status).toBe(409);
    expect((await empresa().delete(`/api/recorridos/${datos.recorrido.id}`)).status).toBe(409);

    const sinViajes = (await nuevoRecorrido()).body;
    expect((await empresa().delete(`/api/recorridos/${sinViajes.id}`)).status).toBe(204);
  });

  it('el conductor ve solo sus recorridos y no los edita', async () => {
    const ajeno = (await nuevoRecorrido({ conductorId: null })).body;
    const lista = await conductor().get('/api/recorridos');
    const ids = lista.body.map((r: { id: string }) => r.id);

    expect(ids).toContain(datos.recorrido.id);
    expect(ids).not.toContain(ajeno.id);
    expect((await conductor().get(`/api/recorridos/${ajeno.id}`)).status).toBe(404);
    expect((await conductor().put(`/api/recorridos/${datos.recorrido.id}`, {})).status).toBe(403);
  });
});

describe('pasajeros, padres y asignaciones', () => {
  it('alta con asignación, edición, búsqueda y baja que cierra las asignaciones', async () => {
    const alta = await empresa().post('/api/pasajeros', {
      nombre: 'Lola',
      apellido: `Mena${sufijo()}`,
      fechaNacimiento: '2018-04-02',
      asignacion: { recorridoId: datos.recorrido.id, paradaId: datos.parada.id },
    });
    expect(alta.status).toBe(201);
    expect(alta.body.recorridos[0]).toMatchObject({ activo: true, recorrido: { id: datos.recorrido.id } });

    const editado = await empresa().put(`/api/pasajeros/${alta.body.id}`, { nombre: 'Lola', apellido: alta.body.apellido, observaciones: 'Celíaca' });
    expect(editado.body.observaciones).toBe('Celíaca');

    const busqueda = await empresa().get(`/api/pasajeros?busqueda=${alta.body.apellido}`);
    expect(busqueda.body.map((p: { id: string }) => p.id)).toEqual([alta.body.id]);

    const baja = await empresa().delete(`/api/pasajeros/${alta.body.id}`);
    expect(baja.body.activo).toBe(false);
    expect(baja.body.recorridos[0].activo).toBe(false);
  });

  it('la parada tiene que ser del recorrido y no se asigna dos veces', async () => {
    const otro = (await empresa().post('/api/recorridos', {
      nombre: `Otro ${sufijo()}`,
      sentido: 'ida',
      destinoId: datos.destino.id,
      horaAproximada: '07:00',
      diasSemana: [1],
    })).body;
    const pasajero = (await empresa().post('/api/pasajeros', { nombre: 'Tito', apellido: 'Paz' })).body;

    const paradaAjena = await empresa().post(`/api/pasajeros/${pasajero.id}/recorridos`, { recorridoId: otro.id, paradaId: datos.parada.id });
    expect(paradaAjena.status).toBe(400);

    const asignado = await empresa().post(`/api/pasajeros/${pasajero.id}/recorridos`, { recorridoId: otro.id, paradaId: otro.paradas[0].id });
    expect(asignado.status).toBe(201);
    const repetido = await empresa().post(`/api/pasajeros/${pasajero.id}/recorridos`, { recorridoId: otro.id, paradaId: otro.paradas[0].id });
    expect(repetido.status).toBe(409);

    const asignacionId = asignado.body.recorridos[0].asignacionId;
    const cerrada = await empresa().put(`/api/pasajeros/${pasajero.id}/recorridos/${asignacionId}`, {
      paradaId: otro.paradas[0].id,
      activo: false,
      hasta: '2026-12-31',
    });
    expect(cerrada.body.recorridos[0]).toMatchObject({ activo: false, hasta: '2026-12-31' });
    const quitada = await empresa().delete(`/api/pasajeros/${pasajero.id}/recorridos/${asignacionId}`);
    expect(quitada.body.recorridos).toEqual([]);
  });

  it('vincula y desvincula padres; el padre vinculado ve a su hijo', async () => {
    const pasajero = (await empresa().post('/api/pasajeros', { nombre: 'Nico', apellido: 'Ruiz' })).body;
    const noEsPadre = await empresa().post(`/api/pasajeros/${pasajero.id}/padres`, { padreId: datos.conductor.id });
    expect(noEsPadre.status).toBe(400);

    const vinculado = await empresa().post(`/api/pasajeros/${pasajero.id}/padres`, { padreId: datos.padreDos.id, parentesco: 'tía' });
    expect(vinculado.body.padres).toEqual([expect.objectContaining({ id: datos.padreDos.id, parentesco: 'tía' })]);
    const visto = await llamar(datos.padreDos).get(`/api/pasajeros/${pasajero.id}`);
    expect(visto.status).toBe(200);

    const padres = await empresa().get('/api/padres');
    const padreDos = padres.body.find((p: { id: string }) => p.id === datos.padreDos.id);
    expect(padreDos.hijos.map((h: { id: string }) => h.id).sort()).toEqual([datos.hijoDos.id, pasajero.id].sort());

    await empresa().delete(`/api/pasajeros/${pasajero.id}/padres/${datos.padreDos.id}`);
    expect((await llamar(datos.padreDos).get(`/api/pasajeros/${pasajero.id}`)).status).toBe(404);
  });

  it('el conductor da de alta pasajeros solo en sus recorridos y ve solo a sus padres', async () => {
    const sinAsignacion = await conductor().post('/api/pasajeros', { nombre: 'Ana', apellido: 'Gil' });
    expect(sinAsignacion.body.codigo).toBe('ASIGNACION_REQUERIDA');

    const ajeno = (await empresa().post('/api/recorridos', {
      nombre: `Ajeno ${sufijo()}`,
      sentido: 'ida',
      destinoId: datos.destino.id,
      horaAproximada: '07:00',
      diasSemana: [1],
    })).body;
    const enAjeno = await conductor().post('/api/pasajeros', {
      nombre: 'Ana',
      apellido: 'Gil',
      asignacion: { recorridoId: ajeno.id, paradaId: ajeno.paradas[0].id },
    });
    expect(enAjeno.status).toBe(404);

    const enElSuyo = await conductor().post('/api/pasajeros', {
      nombre: 'Ana',
      apellido: 'Gil',
      asignacion: { recorridoId: datos.recorrido.id, paradaId: datos.parada.id },
    });
    expect(enElSuyo.status).toBe(201);
    expect((await conductor().put(`/api/pasajeros/${enElSuyo.body.id}`, { nombre: 'X', apellido: 'Y' })).status).toBe(403);

    const padres = await conductor().get('/api/padres');
    expect(padres.body.map((p: { id: string }) => p.id).sort()).toEqual([datos.padreUno.id, datos.padreDos.id].sort());
  });
});

describe('conductores', () => {
  it('lista los conductores con sus recorridos y desactivarlo le corta el acceso', async () => {
    const lista = await empresa().get('/api/conductores');
    expect(lista.body).toEqual([
      expect.objectContaining({
        id: datos.conductor.id,
        activa: true,
        recorridos: expect.arrayContaining([expect.objectContaining({ id: datos.recorrido.id })]),
      }),
    ]);

    const otro = await crearUsuario('conductor-baja', [{ empresaId: datos.empresa.id, rol: 'conductor' }]);
    const baja = await empresa().patch(`/api/conductores/${otro.id}`, { activa: false });
    expect(baja.body).toMatchObject({ activa: false });
    expect((await llamar(otro).get('/api/perfil')).status).toBe(401);

    expect((await empresa().patch(`/api/conductores/${datos.padreUno.id}`, { activa: false })).status).toBe(404);
  });
});
