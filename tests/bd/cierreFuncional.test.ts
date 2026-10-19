/**
 * Etapa 8: cierre mensual de la suscripción, perfil (datos y contraseña), borrar la cuenta e
 * historial de viajes con su exportación.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { cerrarPeriodo, periodoAnterior, ultimoDiaDe } from '../../src/services/suscripcionService';
import { hoyEnZona } from '../../src/utils/fechas';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { CONTRASENA, crearEmpresa, crearEmpresaConDatos, crearUsuario, tokenDe } from './escenario';

const app = crearApp();
const prisma = () => obtenerPrisma();
type Quien = { id: string; tokenVersion: number };

const como = (quien: Quien, empresaId?: string) => {
  const con = <T extends request.Test>(req: T) => {
    const conToken = req.set('Authorization', tokenDe(quien));
    return empresaId ? conToken.set(HEADER_EMPRESA, empresaId) : conToken;
  };
  return {
    get: (ruta: string) => con(request(app).get(ruta)),
    post: (ruta: string, cuerpo: object = {}) => con(request(app).post(ruta)).send(cuerpo),
    put: (ruta: string, cuerpo: object) => con(request(app).put(ruta)).send(cuerpo),
    delete: (ruta: string, cuerpo: object = {}) => con(request(app).delete(ruta)).send(cuerpo),
  };
};

const login = (email: string, contrasena: string) => request(app).post('/api/auth/login').send({ email, contrasena });

let a: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let b: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
let admin: Quien;

beforeAll(async () => {
  a = await crearEmpresaConDatos('CierreA');
  b = await crearEmpresaConDatos('CierreB');
  admin = await crearUsuario('admin-cierre', [], { esAdminSistema: true });
  // Una franja que cubre a todas por si la base no tiene las del seed
  await prisma().franjaPrecio.create({
    data: { desdePasajeros: 1, hastaPasajeros: null, precioMensual: '1000.00', vigenteDesde: new Date('2000-01-01'), vigenteHasta: new Date('2000-12-31') },
  });
});

afterAll(desconectarPrisma);

describe('cierre mensual de la suscripción', () => {
  it('cuentas de periodos', () => {
    expect(periodoAnterior('2026-11-03')).toBe('2026-10');
    expect(periodoAnterior('2027-01-01')).toBe('2026-12');
    expect(ultimoDiaDe('2026-02').toISOString().slice(0, 10)).toBe('2026-02-28');
  });

  it('registra cada empresa con sus pasajeros activos y la franja; repetirlo no duplica ni toca lo ya registrado', async () => {
    const periodo = periodoAnterior(hoyEnZona());
    // B ya tenía el periodo marcado pagado a mano
    const franja = await prisma().franjaPrecio.findFirstOrThrow({ where: { vigenteHasta: null, desdePasajeros: { lte: 2 } } });
    await prisma().periodoSuscripcion.create({
      data: { empresaId: b.empresa.id, periodo, pasajerosActivos: 9, franjaId: franja.id, monto: '1.00', estadoPago: 'pagado' },
    });
    // Una empresa sin pasajeros: ninguna franja la cubre (empiezan en 1)
    const vacia = await crearEmpresa('CierreVacia');
    // Solo se cobran las empresas que ya existían ese mes
    const nueva = await crearEmpresa('CierreNueva');
    await prisma().empresa.updateMany({
      where: { id: { in: [a.empresa.id, b.empresa.id, vacia.id] } },
      data: { creadaEn: new Date('2026-01-01T00:00:00Z') },
    });

    const resultado = await cerrarPeriodo(periodo);

    const deA = resultado.registrados.find((r) => r.empresaId === a.empresa.id);
    expect(deA).toMatchObject({ pasajerosActivos: 2 });
    expect(resultado.registrados.find((r) => r.empresaId === b.empresa.id)).toBeUndefined();
    expect(resultado.sinFranja).toEqual(expect.arrayContaining([{ empresaId: vacia.id, pasajerosActivos: 0 }]));
    expect(JSON.stringify(resultado)).not.toContain(nueva.id);
    const registro = await prisma().periodoSuscripcion.findUniqueOrThrow({ where: { empresaId_periodo: { empresaId: a.empresa.id, periodo } } });
    expect(registro).toMatchObject({ pasajerosActivos: 2, estadoPago: 'pendiente' });

    const otraVez = await cerrarPeriodo(periodo);
    expect(otraVez.registrados.find((r) => r.empresaId === a.empresa.id)).toBeUndefined();
    expect(await prisma().periodoSuscripcion.count({ where: { empresaId: a.empresa.id, periodo } })).toBe(1);
    expect((await prisma().periodoSuscripcion.findUniqueOrThrow({ where: { empresaId_periodo: { empresaId: b.empresa.id, periodo } } })).monto.toString()).toBe('1');
  });

  it('el admin lo puede correr a mano, solo para meses terminados', async () => {
    const actual = hoyEnZona().slice(0, 7);
    const abierto = await como(admin).post(`/api/admin/suscripciones/${actual}/cerrar`);
    expect(abierto.status).toBe(400);
    expect(abierto.body.codigo).toBe('PERIODO_ABIERTO');

    const cerrado = await como(admin).post(`/api/admin/suscripciones/${periodoAnterior(hoyEnZona())}/cerrar`);
    expect(cerrado.status).toBe(200);
    expect(cerrado.body).toMatchObject({ periodo: periodoAnterior(hoyEnZona()), yaCerrados: expect.any(Number) });
  });
});

describe('mi perfil', () => {
  it('cambia nombre, apellido y teléfono (no el email)', async () => {
    const usuario = await crearUsuario('perfil', [{ empresaId: a.empresa.id, rol: 'padre' }]);
    const respuesta = await como(usuario).put('/api/perfil', { nombre: ' Martina ', apellido: 'Paz', telefono: '11 5555-0000', email: 'otro@x.com' });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toMatchObject({ nombre: 'Martina', apellido: 'Paz', telefono: '11 5555-0000', email: usuario.email });
    expect((await como(usuario).put('/api/perfil', { nombre: '', apellido: 'Paz' })).status).toBe(400);
    expect((await como(usuario).put('/api/perfil', { nombre: 'Martina', apellido: 'Paz', telefono: '' })).body.telefono).toBeNull();
  });

  it('cambiar la contraseña pide la actual, cierra las otras sesiones y deja esta abierta', async () => {
    const usuario = await crearUsuario('clave', [{ empresaId: a.empresa.id, rol: 'padre' }]);
    expect((await como(usuario).put('/api/perfil/contrasena', { contrasenaActual: 'equivocada', contrasenaNueva: 'nueva-clave-123' })).body.codigo).toBe(
      'CONTRASENA_INCORRECTA',
    );
    expect((await como(usuario).put('/api/perfil/contrasena', { contrasenaActual: CONTRASENA, contrasenaNueva: 'corta' })).status).toBe(400);

    const respuesta = await como(usuario).put('/api/perfil/contrasena', { contrasenaActual: CONTRASENA, contrasenaNueva: 'nueva-clave-123' });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body).toEqual({ tokenAcceso: expect.any(String), tokenRenovacion: expect.any(String) });

    // El token de antes ya no sirve; el nuevo sí
    expect((await como(usuario).get('/api/perfil')).status).toBe(401);
    expect((await request(app).get('/api/perfil').set('Authorization', `Bearer ${respuesta.body.tokenAcceso}`)).status).toBe(200);
    expect((await login(usuario.email, CONTRASENA)).status).toBe(401);
    expect((await login(usuario.email, 'nueva-clave-123')).status).toBe(200);
  });
});

describe('borrar la cuenta', () => {
  it('un padre la borra: queda anónimo, sin hijos ni membresías, no entra más y sus mensajes quedan', async () => {
    const padre = a.padreUno;
    await prisma().dispositivo.create({ data: { usuarioId: padre.id, plataforma: 'android', tokenPush: `ExponentPushToken[borrar-${padre.id}]` } });
    const mensaje = await prisma().mensaje.create({
      data: { empresaId: a.empresa.id, autorId: padre.id, texto: 'Gracias', destinatarios: { create: { usuarioId: a.conductor.id } } },
    });

    expect((await como(padre).delete('/api/perfil', { contrasena: 'equivocada' })).body.codigo).toBe('CONTRASENA_INCORRECTA');
    const respuesta = await como(padre).delete('/api/perfil', { contrasena: CONTRASENA });
    expect(respuesta.status).toBe(204);

    const borrado = await prisma().usuario.findUniqueOrThrow({ where: { id: padre.id } });
    expect(borrado).toMatchObject({ nombre: 'Usuario', apellido: 'eliminado', telefono: null, activo: false });
    expect(borrado.email).toBe(`eliminado-${padre.id}@micros.invalid`);
    expect(await prisma().padrePasajero.count({ where: { padreId: padre.id } })).toBe(0);
    expect(await prisma().membresia.count({ where: { usuarioId: padre.id, activa: true } })).toBe(0);
    expect(await prisma().dispositivo.count({ where: { usuarioId: padre.id } })).toBe(0);
    expect(await prisma().mensaje.findUnique({ where: { id: mensaje.id } })).not.toBeNull();
    // El hijo sigue en la empresa
    expect(await prisma().pasajero.findUnique({ where: { id: a.hijoUno.id } })).not.toBeNull();

    expect((await como(padre).get('/api/perfil')).status).toBe(401);
    expect((await login(padre.email, CONTRASENA)).status).toBe(401);
  });

  it('un conductor sin viaje en curso la borra y sus recorridos quedan sin conductor', async () => {
    const conductor = await crearUsuario('conductor-borrar', [{ empresaId: b.empresa.id, rol: 'conductor' }]);
    await prisma().recorrido.update({ where: { id: b.recorrido.id }, data: { conductorId: conductor.id } });
    const viaje = await prisma().viaje.create({ data: { recorridoId: b.recorrido.id, conductorId: conductor.id, fecha: new Date() } });

    const enCurso = await como(conductor).delete('/api/perfil', { contrasena: CONTRASENA });
    expect(enCurso.body.codigo).toBe('VIAJE_EN_CURSO');

    await prisma().viaje.update({ where: { id: viaje.id }, data: { estado: 'finalizado' } });
    expect((await como(conductor).delete('/api/perfil', { contrasena: CONTRASENA })).status).toBe(204);
    expect((await prisma().recorrido.findUniqueOrThrow({ where: { id: b.recorrido.id } })).conductorId).toBeNull();
    // El viaje hecho queda en el historial
    expect(await prisma().viaje.findUnique({ where: { id: viaje.id } })).not.toBeNull();
  });

  it('no se borra el único responsable de una empresa ni el admin del sistema', async () => {
    const unico = await como(a.responsable).delete('/api/perfil', { contrasena: CONTRASENA });
    expect(unico.status).toBe(409);
    expect(unico.body.codigo).toBe('UNICO_RESPONSABLE');

    // Con otro responsable, sí
    await crearUsuario('otro-responsable', [{ empresaId: a.empresa.id, rol: 'empresa' }]);
    expect((await como(a.responsable).delete('/api/perfil', { contrasena: CONTRASENA })).status).toBe(204);

    expect((await como(admin).delete('/api/perfil', { contrasena: CONTRASENA })).body.codigo).toBe('ADMIN_SISTEMA');
  });
});

describe('historial de viajes', () => {
  let h: Awaited<ReturnType<typeof crearEmpresaConDatos>>;
  let otroConductor: Quien;

  beforeAll(async () => {
    h = await crearEmpresaConDatos('Historial');
    otroConductor = await crearUsuario('conductor-historial', [{ empresaId: h.empresa.id, rol: 'conductor' }]);
    const hoy = hoyEnZona();
    const ayer = new Date(`${hoy}T12:00:00Z`);
    ayer.setUTCDate(ayer.getUTCDate() - 1);
    const viaje = await prisma().viaje.create({
      data: {
        recorridoId: h.recorrido.id,
        conductorId: h.conductor.id,
        fecha: new Date(`${ayer.toISOString().slice(0, 10)}T00:00:00Z`),
        estado: 'finalizado',
        iniciadoEn: new Date(`${ayer.toISOString().slice(0, 10)}T10:00:00Z`),
        llegadaDestinoEn: new Date(`${ayer.toISOString().slice(0, 10)}T10:42:00Z`),
        finalizadoEn: new Date(`${ayer.toISOString().slice(0, 10)}T10:45:00Z`),
        pasajeros: {
          create: [
            { pasajeroId: h.hijoUno.id, paradaId: h.parada.id, estado: 'bajo', marcadoEn: new Date(`${ayer.toISOString().slice(0, 10)}T10:05:00Z`) },
            { pasajeroId: h.hijoDos.id, paradaId: h.parada.id, estado: 'no_estaba' },
          ],
        },
      },
    });
    expect(viaje.id).toBeTruthy();
  });

  it('la empresa ve sus viajes del rango con horarios, duración y pasajeros', async () => {
    const respuesta = await como(h.responsable, h.empresa.id).get('/api/viajes/historial');
    expect(respuesta.status).toBe(200);
    const terminado = respuesta.body.viajes.find((v: { estado: string }) => v.estado === 'finalizado');
    expect(terminado).toMatchObject({
      duracionMinutos: 42,
      recorrido: { nombre: 'Ida' },
      conductor: { id: h.conductor.id },
      pasajeros: { total: 2, subieron: 1, noEstaban: 1, noViajaron: 0, sinMarcar: 0 },
    });
    // Los dos viajes del escenario (hoy-16/10) más el de ayer, según la fecha en que corra
    expect(respuesta.body).toMatchObject({ pagina: 1, paginas: 1, total: respuesta.body.viajes.length });
  });

  it('filtra por recorrido y por fechas; otra empresa y otro conductor no lo ven', async () => {
    const ajeno = await como(b.responsable, b.empresa.id).get('/api/viajes/historial');
    expect(ajeno.body.viajes.map((v: { recorrido: { id: string } }) => v.recorrido.id)).not.toContain(h.recorrido.id);

    const delOtroConductor = await como(otroConductor, h.empresa.id).get('/api/viajes/historial');
    expect(delOtroConductor.body.viajes).toEqual([]);

    const delConductor = await como(h.conductor, h.empresa.id).get(`/api/viajes/historial?recorridoId=${h.recorrido.id}`);
    expect(delConductor.body.viajes.length).toBeGreaterThan(0);

    const viejo = await como(h.responsable, h.empresa.id).get('/api/viajes/historial?desde=2020-01-01&hasta=2020-01-31');
    expect(viejo.body).toMatchObject({ desde: '2020-01-01', hasta: '2020-01-31', total: 0, viajes: [] });
    expect((await como(h.responsable, h.empresa.id).get('/api/viajes/historial?desde=ayer')).status).toBe(400);
  });

  it('exporta un CSV para Excel con una fila por pasajero', async () => {
    const respuesta = await como(h.responsable, h.empresa.id).get('/api/viajes/historial/exportar').buffer(true).parse((res, listo) => {
      let datos = '';
      res.setEncoding('utf8');
      res.on('data', (parte: string) => (datos += parte));
      res.on('end', () => listo(null, datos));
    });
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['content-type']).toContain('text/csv');
    expect(respuesta.headers['content-disposition']).toMatch(/attachment; filename="viajes-.*\.csv"/);
    const texto = respuesta.body as string;
    expect(texto.charCodeAt(0)).toBe(0xfeff);
    const lineas = texto.slice(1).trim().split('\r\n');
    expect(lineas[0]).toBe(
      'Fecha;Recorrido;Sentido;Conductor;Camioneta;Estado del viaje;Salida;Llegada a destino;Fin;Pasajero;Parada;Dirección;Estado del pasajero;Hora marcada',
    );
    expect(lineas.some((l) => l.includes(`${h.hijoUno.nombre} Historial;1;Casa 1;Subió y bajó;07:05`))).toBe(true);
    expect(lineas.some((l) => l.includes(`${h.hijoDos.nombre} Historial;1;Casa 1;No estaba;`))).toBe(true);
  });
});
