/**
 * Varios países: cada empresa tiene su país y su zona horaria, y "hoy" es el de la empresa.
 */
import request from 'supertest';
import { crearApp } from '../../src/app';
import { HEADER_EMPRESA } from '../../src/middleware/autenticacion';
import { hoyEnZona } from '../../src/utils/fechas';
import { desconectarPrisma, obtenerPrisma } from '../../src/utils/prisma';
import { crearEmpresa, crearUsuario, tokenDe } from './escenario';

const app = crearApp();
afterAll(desconectarPrisma);

describe('empresas de distintos países', () => {
  it('"hoy" de los recorridos del día es el de la zona de la empresa', async () => {
    // Kiritimati (UTC+14) y Pago Pago (UTC-11): casi siempre en días distintos
    const lejos = await crearEmpresa('Kiritimati');
    await obtenerPrisma().empresa.update({ where: { id: lejos.id }, data: { pais: 'KI', zonaHoraria: 'Pacific/Kiritimati' } });
    const atras = await crearEmpresa('PagoPago');
    await obtenerPrisma().empresa.update({ where: { id: atras.id }, data: { pais: 'AS', zonaHoraria: 'Pacific/Pago_Pago' } });
    const conductor = await crearUsuario('conductor-mundo', [
      { empresaId: lejos.id, rol: 'conductor' },
      { empresaId: atras.id, rol: 'conductor' },
    ]);

    const delDia = (empresaId: string) =>
      request(app).get('/api/app/recorridos-del-dia').set('Authorization', tokenDe(conductor)).set(HEADER_EMPRESA, empresaId);
    expect((await delDia(lejos.id)).body.fecha).toBe(hoyEnZona(new Date(), 'Pacific/Kiritimati'));
    expect((await delDia(atras.id)).body.fecha).toBe(hoyEnZona(new Date(), 'Pacific/Pago_Pago'));
  });

  it('el perfil informa el país y la zona de cada empresa', async () => {
    const empresa = await crearEmpresa('Mexico');
    await obtenerPrisma().empresa.update({ where: { id: empresa.id }, data: { pais: 'MX', zonaHoraria: 'America/Mexico_City' } });
    const padre = await crearUsuario('padre-mexico', [{ empresaId: empresa.id, rol: 'padre' }]);

    const perfil = await request(app).get('/api/perfil').set('Authorization', tokenDe(padre));
    expect(perfil.body.membresias[0].empresa).toMatchObject({ id: empresa.id, pais: 'MX', zonaHoraria: 'America/Mexico_City' });
  });

  it('las empresas nuevas son de Uruguay por defecto', async () => {
    const empresa = await crearEmpresa('PorDefecto');
    expect(empresa).toMatchObject({ pais: 'UY', zonaHoraria: 'America/Montevideo' });
  });
});
