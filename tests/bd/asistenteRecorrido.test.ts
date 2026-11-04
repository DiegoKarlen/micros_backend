import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { vaciarBandejaDeSalida } from '../../src/services/correoService';
import { reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { CONTRASENA, crearEmpresa, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();
const prisma = () => obtenerPrisma();

let empresa: Awaited<ReturnType<typeof crearEmpresa>>;
let responsable: Awaited<ReturnType<typeof crearUsuario>>;

const asistente = (datos: object) =>
  request(app).post('/api/recorridos/asistente').set('Authorization', tokenDe(responsable)).set(HEADER_EMPRESA, empresa.id).send(datos);
const aceptar = (datos: object) => request(app).post('/api/invitaciones/aceptar').send(datos);
const tokenDelLink = (link: string) => decodeURIComponent(/token=([^&]+)/.exec(link)?.[1] ?? '');

// Tres casas en el orden de la ida; Tomás y Sofía son hermanos (misma casa)
const paradas = [
  { direccion: 'Av. Brasil 3000', lat: -34.9083, lng: -56.149, horaIda: '07:00', horaVuelta: '17:40' },
  { direccion: 'Bulevar Artigas 1250', lat: -34.901, lng: -56.164, horaIda: '07:12', horaVuelta: '17:25' },
  { direccion: 'Av. Italia 2400', lat: -34.8946, lng: -56.1637, horaIda: '07:20', horaVuelta: '17:15' },
];
const datosBase = () => {
  const s = sufijo();
  // Celular único por prueba y solo con dígitos (se comparan los dígitos: el sufijo tiene letras)
  const celular = String(parseInt(s, 16)).padStart(10, '0').slice(-6);
  return {
    destino: { nombre: `Escuela Asistente ${s}`, tipo: 'escuela', direccion: 'Av. 18 de Julio 1360', lat: -34.9055, lng: -56.186 },
    camioneta: { patente: `AS${s.slice(0, 4).toUpperCase()}`, marcaModelo: 'Sprinter', capacidad: 19 },
    conductor: { tipo: 'yo' },
    diasSemana: [1, 2, 3, 4, 5],
    horaIda: '07:00',
    horaLlegada: '07:35',
    horaVuelta: '17:05',
    paradas,
    chicos: [
      { nombre: 'Tomás', apellido: 'López', parada: 0, contacto: { nombre: 'Martín López', telefono: `099 ${celular.slice(0, 3)} ${celular.slice(3)}` } },
      { nombre: 'Sofía', apellido: 'López', parada: 0, contacto: { nombre: 'Martín López', telefono: `099${celular}` } },
      { nombre: 'Valentina', apellido: 'Gómez', parada: 1, viaja: 'ida', contacto: { nombre: 'Lucía Gómez', email: `lucia-${s}@test.local` } },
      { nombre: 'Joaquín', apellido: 'Rodríguez', parada: 2, viaja: 'vuelta' },
    ],
  };
};

beforeAll(async () => {
  empresa = await crearEmpresa('Asistente');
  responsable = await crearUsuario('asis-empresa', [{ empresaId: empresa.id, rol: 'empresa' }]);
});
beforeEach(() => {
  reiniciarIntentos();
  vaciarBandejaDeSalida();
});
afterAll(desconectarPrisma);

describe('asistente de recorridos', () => {
  it('arma ida y vuelta con destino y camioneta nuevos, chicos asignados e invitaciones con link', async () => {
    const respuesta = await asistente(datosBase());
    expect(respuesta.status).toBe(201);

    const [ida, vuelta] = respuesta.body.recorridos;
    expect(ida).toMatchObject({ sentido: 'ida', nombre: expect.stringMatching(/ - Ida$/) });
    expect(vuelta).toMatchObject({ sentido: 'vuelta', nombre: expect.stringMatching(/ - Vuelta$/) });

    const recorridos = await prisma().recorrido.findMany({
      where: { id: { in: [ida.id, vuelta.id] } },
      include: { paradas: { orderBy: { orden: 'asc' }, include: { pasajeros: { include: { pasajero: true } } } }, camioneta: true },
    });
    const enIda = recorridos.find((r) => r.sentido === 'ida')!;
    const enVuelta = recorridos.find((r) => r.sentido === 'vuelta')!;
    // Ida: las casas de los que van (Joaquín solo vuelve) y el destino al final
    expect(enIda.paradas.map((p) => [p.tipo, p.direccion])).toEqual([
      ['casa', 'Av. Brasil 3000'],
      ['casa', 'Bulevar Artigas 1250'],
      ['destino', 'Av. 18 de Julio 1360'],
    ]);
    expect(enIda.paradas[0].pasajeros.map((a) => a.pasajero.nombre).sort()).toEqual(['Sofía', 'Tomás']);
    // Vuelta: el destino primero y las casas al revés (Valentina solo va)
    expect(enVuelta.paradas.map((p) => p.direccion)).toEqual(['Av. 18 de Julio 1360', 'Av. Italia 2400', 'Av. Brasil 3000']);
    expect(enVuelta.paradas[1].horaEstimada?.toISOString().slice(11, 16)).toBe('17:15');
    expect(enIda.horaAproximada.toISOString().slice(11, 16)).toBe('07:00');

    // Quien lo armó maneja: tiene el rol de conductor y es el chofer habitual de la camioneta nueva
    expect(enIda.conductorId).toBe(responsable.id);
    expect(enIda.camioneta?.conductorHabitualId).toBe(responsable.id);
    const membresia = await prisma().membresia.findFirst({ where: { usuarioId: responsable.id, empresaId: empresa.id, rol: 'conductor' } });
    expect(membresia?.activa).toBe(true);

    // Un link por persona: los hermanos comparten el de su papá; Joaquín no tiene contacto
    expect(respuesta.body.invitaciones).toEqual([
      expect.objectContaining({ nombre: 'Martín López', rol: 'padre', chicos: ['Tomás', 'Sofía'], link: expect.stringContaining('/invitacion?token=') }),
      expect.objectContaining({ nombre: 'Lucía Gómez', rol: 'padre', chicos: ['Valentina'] }),
    ]);
  });

  it('el papá acepta un solo link (sin email): elige su email y queda con los dos hermanos', async () => {
    const respuesta = await asistente(datosBase());
    const { link } = respuesta.body.invitaciones[0];
    const token = tokenDelLink(link);

    const consulta = await request(app).get(`/api/invitaciones/${token}`);
    expect(consulta.body).toMatchObject({ rol: 'padre', email: null, pideEmail: true });

    const email = `martin-${sufijo()}@test.local`;
    expect((await aceptar({ token, nombre: 'Martín', apellido: 'López', contrasena: CONTRASENA })).body.codigo).toBe('EMAIL_REQUERIDO');
    const aceptada = await aceptar({ token, email, nombre: 'Martín', apellido: 'López', contrasena: CONTRASENA });
    expect(aceptada.status).toBe(201);

    const padre = await prisma().usuario.findUniqueOrThrow({ where: { email }, include: { hijos: { include: { pasajero: true } } } });
    expect(padre.hijos.map((h) => h.pasajero.nombre).sort()).toEqual(['Sofía', 'Tomás']);
    // La otra invitación (la de Sofía) quedó usada
    const sofia = padre.hijos.find((h) => h.pasajero.nombre === 'Sofía');
    const deSofia = await prisma().invitacion.findFirst({ where: { pasajeroId: sofia?.pasajeroId } });
    expect(deSofia?.aceptadaEn).not.toBeNull();
  });

  it('con un link sin email, sumarse a una cuenta que ya existe pide su contraseña', async () => {
    const respuesta = await asistente(datosBase());
    const token = tokenDelLink(respuesta.body.invitaciones[0].link);
    const existente = await crearUsuario('asis-padre-existente', []);

    const sinClave = await aceptar({ token, email: existente.email, contrasena: 'otra-clave-incorrecta-1' });
    expect(sinClave.status).toBe(401);
    expect(sinClave.body.codigo).toBe('CONTRASENA_INCORRECTA');
    expect((await aceptar({ token, email: existente.email, contrasena: CONTRASENA })).status).toBe(201);
  });

  it('el chofer invitado, al aceptar, queda como conductor de los recorridos y chofer habitual', async () => {
    const datos = { ...datosBase(), conductor: { tipo: 'invitar', contacto: { nombre: 'Carlos Pérez', telefono: '094 555 111' } } };
    const respuesta = await asistente(datos);
    expect(respuesta.status).toBe(201);
    const chofer = respuesta.body.invitaciones.find((i: { rol: string }) => i.rol === 'conductor');
    expect(chofer).toMatchObject({ nombre: 'Carlos Pérez', chicos: [] });

    const email = `carlos-${sufijo()}@test.local`;
    expect((await aceptar({ token: tokenDelLink(chofer.link), email, nombre: 'Carlos', apellido: 'Pérez', contrasena: CONTRASENA })).status).toBe(201);
    const usuario = await prisma().usuario.findUniqueOrThrow({ where: { email } });
    const recorridos = await prisma().recorrido.findMany({ where: { id: { in: respuesta.body.recorridos.map((r: { id: string }) => r.id) } }, include: { camioneta: true } });
    expect(recorridos.map((r) => r.conductorId)).toEqual([usuario.id, usuario.id]);
    expect(recorridos[0].camioneta?.conductorHabitualId).toBe(usuario.id);
  });

  it('usa el destino y la camioneta de la empresa, con su chofer habitual', async () => {
    const primero = await asistente(datosBase());
    const recorrido = await prisma().recorrido.findUniqueOrThrow({ where: { id: primero.body.recorridos[0].id } });

    const segundo = await asistente({
      ...datosBase(),
      destino: { id: recorrido.destinoId },
      camioneta: { id: recorrido.camionetaId },
      conductor: { tipo: 'habitual' },
      horaVuelta: null,
      chicos: [{ nombre: 'Emma', parada: 0, viaja: 'ida' }],
    });
    expect(segundo.status).toBe(201);
    expect(segundo.body.recorridos).toHaveLength(1);
    const nuevo = await prisma().recorrido.findUniqueOrThrow({ where: { id: segundo.body.recorridos[0].id } });
    expect(nuevo).toMatchObject({ destinoId: recorrido.destinoId, camionetaId: recorrido.camionetaId, conductorId: responsable.id });
  });

  it('valida y, si algo falla, no deja nada a medias', async () => {
    const sinVuelta = await asistente({ ...datosBase(), horaVuelta: null });
    expect(sinVuelta.status).toBe(400);

    const destinosAntes = await prisma().destino.count({ where: { empresaId: empresa.id } });
    const camionetaSinChofer = await prisma().camioneta.create({ data: { empresaId: empresa.id, patente: `SC${sufijo().slice(0, 4)}`, capacidad: 10 } });
    const falla = await asistente({ ...datosBase(), camioneta: { id: camionetaSinChofer.id }, conductor: { tipo: 'habitual' } });
    expect(falla.status).toBe(400);
    expect(falla.body.codigo).toBe('SIN_CHOFER_HABITUAL');
    expect(await prisma().destino.count({ where: { empresaId: empresa.id } })).toBe(destinosAntes);

    const otra = await crearEmpresa('Asistente ajena');
    const ajena = await prisma().camioneta.create({ data: { empresaId: otra.id, patente: `AJ${sufijo().slice(0, 4)}`, capacidad: 10 } });
    expect((await asistente({ ...datosBase(), camioneta: { id: ajena.id } })).status).toBe(400);
  });
});

describe('invitaciones por link', () => {
  it('se invita solo con el celular, vuelve el link y se puede pedir uno nuevo', async () => {
    const auth = { Authorization: tokenDe(responsable), [HEADER_EMPRESA]: empresa.id };
    const creada = await request(app).post('/api/invitaciones').set(auth).send({ telefono: '099 111 222', rol: 'conductor' });
    expect(creada.status).toBe(201);
    expect(creada.body).toMatchObject({ email: null, telefono: '099 111 222', link: expect.stringContaining('/invitacion?token=') });
    expect((await request(app).post('/api/invitaciones').set(auth).send({ rol: 'conductor' })).status).toBe(400);

    const nuevo = await request(app).post(`/api/invitaciones/${creada.body.id}/link`).set(auth);
    expect(nuevo.status).toBe(200);
    // El link anterior deja de andar
    expect((await request(app).get(`/api/invitaciones/${tokenDelLink(creada.body.link)}`)).status).toBe(404);
    expect((await request(app).get(`/api/invitaciones/${tokenDelLink(nuevo.body.link)}`)).body.pideEmail).toBe(true);
  });
});
