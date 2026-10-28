/**
 * Admin del sistema: empresas, franjas de precio y suscripciones.
 */
import { randomInt } from 'node:crypto';
import request from 'supertest';
import { crearApp } from '../../src/app';
import { correosEnviados, vaciarBandejaDeSalida } from '../../src/services/correoService';
import { franjaVigente, periodoActual } from '../../src/services/suscripcionService';
import { reiniciarIntentos } from '../../src/utils/intentosAcceso';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresa, crearUsuario, sufijo, tokenDe } from './escenario';

const app = crearApp();
let admin: Awaited<ReturnType<typeof crearUsuario>>;

const comoAdmin = () => tokenDe(admin);
// RUT uruguayo de ejemplo (12 dígitos); el sistema acepta la identificación fiscal de cualquier país
const rutAlAzar = () => `21${String(randomInt(1_000_000_000, 9_999_999_999))}`;
const uruguay = { pais: 'UY', zonaHoraria: 'America/Montevideo' };

function tokenDelCorreo(para: string) {
  const correo = [...correosEnviados()].reverse().find((c) => c.para === para);
  const token = correo && /token=([^\s&]+)/.exec(correo.texto)?.[1];
  if (!token) throw new Error(`No hay correo para ${para}`);
  return decodeURIComponent(token);
}

beforeAll(async () => {
  admin = await crearUsuario('admin-sistema', [], { esAdminSistema: true });
});
beforeEach(() => {
  reiniciarIntentos();
  vaciarBandejaDeSalida();
});
afterAll(desconectarPrisma);

describe('empresas', () => {
  it('el alta crea la empresa e invita al responsable, que entra como empresa', async () => {
    const emailResponsable = `responsable-${sufijo()}@test.local`;
    const rut = rutAlAzar();
    const alta = await request(app)
      .post('/api/admin/empresas')
      .set('Authorization', comoAdmin())
      .send({ razonSocial: `Micros ${sufijo()} SRL`, identificacionFiscal: ` ${rut} `, ...uruguay, emailResponsable, telefono: '' });

    expect(alta.status).toBe(201);
    expect(alta.body).toMatchObject({ estado: 'activa', identificacionFiscal: rut, pais: 'UY', zonaHoraria: 'America/Montevideo', telefono: null });

    const detalle = await request(app).get(`/api/admin/empresas/${alta.body.id}`).set('Authorization', comoAdmin());
    expect(detalle.body.invitacionesPendientes).toHaveLength(1);
    expect(detalle.body.suscripcion.pasajerosActivos).toBe(0);

    const aceptada = await request(app)
      .post('/api/invitaciones/aceptar')
      .send({ token: tokenDelCorreo(emailResponsable), nombre: 'Rita', apellido: 'Paz', contrasena: 'clave-segura-1' });
    expect(aceptada.body).toMatchObject({ rol: 'empresa', usuarioNuevo: true });

    const login = await request(app).post('/api/auth/login').send({ email: emailResponsable, contrasena: 'clave-segura-1' });
    expect(login.body.usuario.membresias[0]).toMatchObject({ empresa: { id: alta.body.id }, roles: ['empresa'] });

    const listado = await request(app)
      .get(`/api/admin/empresas?busqueda=${encodeURIComponent(alta.body.razonSocial)}`)
      .set('Authorization', comoAdmin());
    expect(listado.body).toHaveLength(1);
    expect(listado.body[0].responsables[0].email).toBe(emailResponsable);
  });

  it('valida la identificación fiscal, el país y la zona; no se repite dentro de un país', async () => {
    const rut = rutAlAzar();
    const datos = { razonSocial: 'Repetida SA', identificacionFiscal: rut, ...uruguay, emailResponsable: `r-${sufijo()}@test.local` };
    expect((await request(app).post('/api/admin/empresas').set('Authorization', comoAdmin()).send(datos)).status).toBe(201);

    const repetida = await request(app).post('/api/admin/empresas').set('Authorization', comoAdmin()).send(datos);
    expect(repetida.status).toBe(409);
    // El mismo número en otro país es otra empresa
    const enArgentina = await request(app)
      .post('/api/admin/empresas')
      .set('Authorization', comoAdmin())
      .send({ ...datos, pais: 'ar', zonaHoraria: 'America/Argentina/Buenos_Aires', emailResponsable: `r-${sufijo()}@test.local` });
    expect(enArgentina.status).toBe(201);
    expect(enArgentina.body.pais).toBe('AR');

    const enviar = (cambio: object) => request(app).post('/api/admin/empresas').set('Authorization', comoAdmin()).send({ ...datos, ...cambio });
    expect((await enviar({ identificacionFiscal: '1' })).status).toBe(400);
    expect((await enviar({ identificacionFiscal: 'RUT$#' })).status).toBe(400);
    expect((await enviar({ pais: 'Uruguay' })).status).toBe(400);
    expect((await enviar({ zonaHoraria: 'Marte/Olympus' })).status).toBe(400);
  });

  it('suspender corta el acceso de sus usuarios; reactivar lo devuelve; baja también lo corta', async () => {
    const empresa = await crearEmpresa('Estados');
    const responsable = await crearUsuario('estados', [{ empresaId: empresa.id, rol: 'empresa' }]);
    const perfil = () => request(app).get('/api/perfil').set('Authorization', tokenDe(responsable));
    const accion = (nombre: string) =>
      request(app).post(`/api/admin/empresas/${empresa.id}/${nombre}`).set('Authorization', comoAdmin());

    expect((await accion('suspender')).body.estado).toBe('suspendida');
    expect((await perfil()).status).toBe(401);

    expect((await accion('reactivar')).body.estado).toBe('activa');
    expect((await perfil()).status).toBe(200);

    expect((await accion('baja')).body.estado).toBe('baja');
    expect((await perfil()).status).toBe(401);
  });

  it('edita los datos de la empresa', async () => {
    const empresa = await crearEmpresa('Editar');
    const respuesta = await request(app)
      .put(`/api/admin/empresas/${empresa.id}`)
      .set('Authorization', comoAdmin())
      .send({ razonSocial: 'Nuevo Nombre SRL', identificacionFiscal: 'abc-123', pais: 'MX', zonaHoraria: 'America/Mexico_City', emailContacto: 'Hola@Test.local' });

    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({
      razonSocial: 'Nuevo Nombre SRL',
      identificacionFiscal: 'ABC-123',
      pais: 'MX',
      zonaHoraria: 'America/Mexico_City',
      emailContacto: 'hola@test.local',
    });
  });
});

describe('franjas de precio', () => {
  // Vigencias en un año al azar del pasado lejano: no se cruzan con las franjas de hoy,
  // que no tienen fecha de fin (cubren todo el futuro)
  const anio = 1100 + randomInt(0, 800);
  const franja = (datos: object) => ({
    desdePasajeros: 1,
    hastaPasajeros: 10,
    precioMensual: 1000,
    vigenteDesde: `${anio}-01-01`,
    vigenteHasta: `${anio}-12-31`,
    ...datos,
  });
  const crear = (datos: object) => request(app).post('/api/admin/franjas').set('Authorization', comoAdmin()).send(franja(datos));

  it('crea franjas y rechaza las que se superponen en cantidad y vigencia', async () => {
    const primera = await crear({});
    expect(primera.status).toBe(201);
    expect(primera.body).toMatchObject({ precioMensual: '1000', moneda: 'USD', vigenteDesde: `${anio}-01-01` });

    expect((await crear({ desdePasajeros: 11, hastaPasajeros: null })).status).toBe(201);

    const superpuesta = await crear({ desdePasajeros: 5, hastaPasajeros: 20 });
    expect(superpuesta.status).toBe(409);
    expect(superpuesta.body.codigo).toBe('FRANJA_SUPERPUESTA');

    // Misma cantidad pero otra vigencia: no se superpone
    expect((await crear({ vigenteDesde: `${anio + 1}-01-01`, vigenteHasta: `${anio + 1}-12-31` })).status).toBe(201);
  });

  it('valida rangos y fechas', async () => {
    expect((await crear({ desdePasajeros: 10, hastaPasajeros: 5 })).status).toBe(400);
    expect((await crear({ vigenteDesde: `${anio}-06-01`, vigenteHasta: `${anio}-01-01` })).status).toBe(400);
  });

  it('edita y borra; una franja usada en un periodo no se borra', async () => {
    const creada = (await crear({ vigenteDesde: `${anio + 2}-01-01`, vigenteHasta: `${anio + 2}-12-31` })).body;
    const editada = await request(app)
      .put(`/api/admin/franjas/${creada.id}`)
      .set('Authorization', comoAdmin())
      .send(franja({ precioMensual: 1500, vigenteDesde: `${anio + 2}-01-01`, vigenteHasta: `${anio + 2}-12-31` }));
    expect(editada.body.precioMensual).toBe('1500');

    const empresa = await crearEmpresa('ConPeriodo');
    await obtenerPrisma().periodoSuscripcion.create({
      data: { empresaId: empresa.id, periodo: '2026-01', pasajerosActivos: 1, franjaId: creada.id, monto: 1500 },
    });
    const enUso = await request(app).delete(`/api/admin/franjas/${creada.id}`).set('Authorization', comoAdmin());
    expect(enUso.status).toBe(409);

    const libre = (await crear({ vigenteDesde: `${anio + 3}-01-01`, vigenteHasta: `${anio + 3}-12-31` })).body;
    expect((await request(app).delete(`/api/admin/franjas/${libre.id}`).set('Authorization', comoAdmin())).status).toBe(204);
  });
});

describe('suscripciones', () => {
  // Que haya una franja vigente hoy para 3 pasajeros (la del seed o una propia)
  async function asegurarFranjaPara(pasajeros: number) {
    const existente = await franjaVigente(pasajeros);
    if (existente) return existente;
    return obtenerPrisma().franjaPrecio.create({
      data: { desdePasajeros: pasajeros, hastaPasajeros: pasajeros, precioMensual: 12345, vigenteDesde: new Date('2020-01-01') },
    });
  }

  it('cuenta los pasajeros activos al momento, calcula el monto y marca el periodo como pagado', async () => {
    const franja = await asegurarFranjaPara(3);
    const empresa = await crearEmpresa('Suscripcion');
    const responsable = await crearUsuario('suscripcion', [{ empresaId: empresa.id, rol: 'empresa' }]);
    await obtenerPrisma().pasajero.createMany({
      data: [1, 2, 3, 4].map((n) => ({ empresaId: empresa.id, nombre: `P${n}`, apellido: 'S', activo: n !== 4 })),
    });

    const listado = await request(app).get('/api/admin/suscripciones').set('Authorization', comoAdmin());
    const fila = listado.body.empresas.find((e: { empresa: { id: string } }) => e.empresa.id === empresa.id);
    expect(listado.body.periodo).toBe(periodoActual());
    expect(fila.alMomento).toMatchObject({ pasajerosActivos: 3, monto: franja.precioMensual.toString() });
    expect(fila.periodo).toBeNull();

    const pagado = await request(app)
      .post(`/api/admin/suscripciones/${empresa.id}/2026-10/pagar`)
      .set('Authorization', comoAdmin())
      .send({ nota: 'Transferencia' });
    expect(pagado.status).toBe(200);
    expect(pagado.body).toMatchObject({ periodo: '2026-10', pasajerosActivos: 3, estadoPago: 'pagado', nota: 'Transferencia' });

    // Pagar de nuevo actualiza el mismo periodo
    await request(app).post(`/api/admin/suscripciones/${empresa.id}/2026-10/pagar`).set('Authorization', comoAdmin()).send({});
    expect(await obtenerPrisma().periodoSuscripcion.count({ where: { empresaId: empresa.id } })).toBe(1);

    const propia = await request(app).get('/api/suscripcion').set('Authorization', tokenDe(responsable));
    expect(propia.body.alMomento.pasajerosActivos).toBe(3);
    expect(propia.body.historial).toHaveLength(1);
  });

  it('valida el periodo y la empresa', async () => {
    const empresa = await crearEmpresa('Periodo');
    const invalido = await request(app).post(`/api/admin/suscripciones/${empresa.id}/2026-13/pagar`).set('Authorization', comoAdmin()).send({});
    expect(invalido.status).toBe(400);
    const inexistente = await request(app)
      .post('/api/admin/suscripciones/00000000-0000-4000-8000-000000000000/2026-10/pagar')
      .set('Authorization', comoAdmin())
      .send({});
    expect(inexistente.status).toBe(404);
  });
});
