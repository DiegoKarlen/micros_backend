import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresa, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();
const prisma = () => obtenerPrisma();

let empresa: Awaited<ReturnType<typeof crearEmpresa>>;
let responsable: Awaited<ReturnType<typeof crearUsuario>>;
let padre: Awaited<ReturnType<typeof crearUsuario>>;

const como = (usuario: { id: string; tokenVersion: number }) => ({
  get: (ruta: string) => request(app).get(ruta).set('Authorization', tokenDe(usuario)).set(HEADER_EMPRESA, empresa.id),
  post: (ruta: string, cuerpo?: object) => request(app).post(ruta).set('Authorization', tokenDe(usuario)).set(HEADER_EMPRESA, empresa.id).send(cuerpo),
  put: (ruta: string, cuerpo?: object) => request(app).put(ruta).set('Authorization', tokenDe(usuario)).set(HEADER_EMPRESA, empresa.id).send(cuerpo),
});

const escuela = { lat: -34.9055, lng: -56.186 };
const brasil = { direccion: 'Av. Brasil 3000', lat: -34.9083, lng: -56.149 };
const artigas = { direccion: 'Bulevar Artigas 1250', lat: -34.901, lng: -56.164 };
const rivera = { direccion: 'Rivera 2500', lat: -34.905, lng: -56.157 };

// Ida y vuelta con el destino (la ida lo tiene al final; la vuelta, al principio) y sin casas
async function crearRecorridos() {
  const destino = await prisma().destino.create({ data: { empresaId: empresa.id, nombre: `Escuela ${sufijo()}`, tipo: 'escuela', direccion: 'Av. 18 de Julio 1360', ...escuela } });
  const base = { empresaId: empresa.id, destinoId: destino.id, horaAproximada: new Date('1970-01-01T07:00:00Z'), diasSemana: '1,2,3,4,5' };
  const paradaDestino = { tipo: 'destino' as const, direccion: destino.direccion, ...escuela, orden: 1 };
  const ida = await prisma().recorrido.create({ data: { ...base, nombre: 'Ida', sentido: 'ida', paradas: { create: paradaDestino } } });
  const vuelta = await prisma().recorrido.create({ data: { ...base, nombre: 'Vuelta', sentido: 'vuelta', paradas: { create: paradaDestino } } });
  return { ida, vuelta };
}

const paradasDe = (recorridoId: string) =>
  prisma().parada.findMany({ where: { recorridoId }, orderBy: { orden: 'asc' }, include: { pasajeros: { where: { activo: true }, include: { pasajero: true } } } });
const nombres = (paradas: Awaited<ReturnType<typeof paradasDe>>) =>
  paradas.map((p) => (p.tipo === 'destino' ? 'escuela' : p.pasajeros.map((a) => a.pasajero.nombre).sort().join('+')));

beforeAll(async () => {
  empresa = await crearEmpresa('Casa del chico');
  responsable = await crearUsuario('casa-empresa', [{ empresaId: empresa.id, rol: 'empresa' }]);
  padre = await crearUsuario('casa-padre', [{ empresaId: empresa.id, rol: 'padre' }]);
});
afterAll(desconectarPrisma);

describe('la parada sale de la casa del chico', () => {
  it('al sumarlo a la ida y la vuelta se crean sus paradas; los hermanos comparten la suya', async () => {
    const { ida, vuelta } = await crearRecorridos();
    const tomas = await como(responsable).post('/api/pasajeros', { nombre: 'Tomás', apellido: 'López', casa: brasil, recorridoIds: [ida.id, vuelta.id] });
    expect(tomas.status).toBe(201);
    expect(tomas.body.casa).toEqual(brasil);
    const valentina = await como(responsable).post('/api/pasajeros', { nombre: 'Valentina', casa: artigas, recorridoIds: [ida.id, vuelta.id] });
    // Sofía vive con Tomás: a unos metros, misma parada
    const sofia = await como(responsable).post('/api/pasajeros', { nombre: 'Sofía', apellido: 'López', casa: { ...brasil, lat: brasil.lat + 0.0001 } });
    expect((await como(responsable).put(`/api/pasajeros/${sofia.body.id}/recorridos`, { recorridoIds: [ida.id] })).status).toBe(200);
    expect(valentina.status).toBe(201);

    // Ida: las casas antes de la escuela, en el orden que menos camino agrega
    expect(nombres(await paradasDe(ida.id))).toEqual(['Sofía+Tomás', 'Valentina', 'escuela']);
    // Vuelta: la escuela primero
    expect(nombres(await paradasDe(vuelta.id))).toEqual(['escuela', 'Valentina', 'Tomás']);
  });

  it('una casa nueva entra en el hueco que agrega menos camino', async () => {
    const { ida } = await crearRecorridos();
    for (const [nombre, casa] of [['Tomás', brasil], ['Valentina', artigas], ['Joaquín', rivera]] as const) {
      await como(responsable).post('/api/pasajeros', { nombre, casa, recorridoIds: [ida.id] });
    }
    // Rivera queda entre Av. Brasil y Bulevar Artigas
    expect(nombres(await paradasDe(ida.id))).toEqual(['Tomás', 'Joaquín', 'Valentina', 'escuela']);
  });

  it('si cambia la casa, la parada se mueve con él (y si la compartía, la del hermano queda)', async () => {
    const { ida } = await crearRecorridos();
    const tomas = await como(responsable).post('/api/pasajeros', { nombre: 'Tomás', casa: brasil, recorridoIds: [ida.id] });
    const sofia = await como(responsable).post('/api/pasajeros', { nombre: 'Sofía', casa: brasil, recorridoIds: [ida.id] });

    // Sofía se muda: Tomás sigue en Av. Brasil y ella tiene parada nueva
    const mudada = await como(responsable).put(`/api/pasajeros/${sofia.body.id}`, { nombre: 'Sofía', casa: rivera });
    expect(mudada.status).toBe(200);
    expect(nombres(await paradasDe(ida.id))).toEqual(['Tomás', 'Sofía', 'escuela']);

    // Tomás solo en su parada: la parada misma se mueve (mismo id, nueva dirección)
    const antes = (await paradasDe(ida.id))[0];
    await como(responsable).put(`/api/pasajeros/${tomas.body.id}`, { nombre: 'Tomás', casa: artigas });
    const despues = (await paradasDe(ida.id)).find((p) => p.id === antes.id);
    expect(despues?.direccion).toBe('Bulevar Artigas 1250');
  });

  it('en la vuelta usa la dirección de vuelta si tiene', async () => {
    const { ida, vuelta } = await crearRecorridos();
    await como(responsable).post('/api/pasajeros', { nombre: 'Emma', casa: brasil, casaVuelta: rivera, recorridoIds: [ida.id, vuelta.id] });
    expect((await paradasDe(ida.id))[0].direccion).toBe('Av. Brasil 3000');
    expect((await paradasDe(vuelta.id))[1].direccion).toBe('Rivera 2500');
  });

  it('al sacarlo de un recorrido, su parada vacía se borra; sin casa no se lo puede sumar', async () => {
    const { ida } = await crearRecorridos();
    const tomas = await como(responsable).post('/api/pasajeros', { nombre: 'Tomás', casa: brasil, recorridoIds: [ida.id] });
    const sacado = await como(responsable).put(`/api/pasajeros/${tomas.body.id}/recorridos`, { recorridoIds: [] });
    expect(sacado.body.recorridos).toEqual([]);
    expect(nombres(await paradasDe(ida.id))).toEqual(['escuela']);

    const sinCasa = await como(responsable).post('/api/pasajeros', { nombre: 'Sin casa', recorridoIds: [ida.id] });
    expect(sinCasa.status).toBe(400);
    expect(sinCasa.body.codigo).toBe('CASA_REQUERIDA');
    expect(await prisma().pasajero.count({ where: { empresaId: empresa.id, nombre: 'Sin casa' } })).toBe(0);
  });
});

describe('la familia', () => {
  it('la ficha muestra a quién se invitó y todavía no entró', async () => {
    const chico = await como(responsable).post('/api/pasajeros', { nombre: 'Mateo', casa: brasil });
    const invitada = await como(responsable).post('/api/invitaciones', { rol: 'padre', pasajeroId: chico.body.id, nombre: 'Carolina', telefono: '094 118 902', parentesco: 'Madre' });
    expect(invitada.status).toBe(201);
    const ficha = await como(responsable).get(`/api/pasajeros/${chico.body.id}`);
    expect(ficha.body.familiaPendiente).toEqual([expect.objectContaining({ nombre: 'Carolina', telefono: '094 118 902', parentesco: 'Madre', vencida: false })]);
  });

  it('un padre suma a otro familiar de su hijo (no de otro chico) y le escribe a la empresa', async () => {
    const hijo = await como(responsable).post('/api/pasajeros', { nombre: 'Lucas', casa: brasil });
    const ajeno = await como(responsable).post('/api/pasajeros', { nombre: 'Ajeno', casa: artigas });
    await prisma().padrePasajero.create({ data: { padreId: padre.id, pasajeroId: hijo.body.id } });

    const familiar = await como(padre).post('/api/invitaciones', { rol: 'padre', pasajeroId: hijo.body.id, nombre: 'Abuela', telefono: '099 000 111' });
    expect(familiar.status).toBe(201);
    expect(familiar.body.link).toContain('/invitacion?token=');
    expect((await como(padre).post('/api/invitaciones', { rol: 'padre', pasajeroId: ajeno.body.id, telefono: '099 000 222' })).status).toBe(404);
    expect((await como(padre).post('/api/invitaciones', { rol: 'conductor', telefono: '099 000 333' })).status).toBe(403);

    const aviso = await como(padre).post('/api/mensajes/a-la-empresa', { texto: 'La dirección está mal', pasajeroId: hijo.body.id });
    expect(aviso.status).toBe(201);
    expect(aviso.body.texto).toBe('La dirección está mal (Lucas)');
    const recibidos = await prisma().mensajeDestinatario.findMany({ where: { mensajeId: aviso.body.id } });
    expect(recibidos.map((r) => r.usuarioId)).toEqual([responsable.id]);
    expect((await como(padre).post('/api/mensajes/a-la-empresa', { texto: 'Hola', pasajeroId: ajeno.body.id })).status).toBe(404);
  });
});
