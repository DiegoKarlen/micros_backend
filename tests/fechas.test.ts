import { diaIso, esZonaHoraria, hoyEnZona } from '../src/utils/fechas';

describe('fechas', () => {
  it('da el día ISO: 1 = lunes … 7 = domingo', () => {
    expect(diaIso('2026-10-12')).toBe(1);
    expect(diaIso('2026-10-16')).toBe(5);
    expect(diaIso('2026-10-18')).toBe(7);
  });

  it('"hoy" es el de la zona (por defecto Montevideo) aunque en UTC ya sea el día siguiente', () => {
    // 01:30 UTC del 17 son las 22:30 del 16 en Montevideo
    expect(hoyEnZona(new Date('2026-10-17T01:30:00Z'))).toBe('2026-10-16');
    expect(hoyEnZona(new Date('2026-10-17T03:30:00Z'))).toBe('2026-10-17');
  });

  it('cada empresa tiene su zona: el mismo instante puede ser otro día', () => {
    const instante = new Date('2026-10-17T05:30:00Z');
    expect(hoyEnZona(instante, 'America/Montevideo')).toBe('2026-10-17');
    expect(hoyEnZona(instante, 'America/Mexico_City')).toBe('2026-10-16');
    expect(hoyEnZona(instante, 'Europe/Madrid')).toBe('2026-10-17');
  });

  it('reconoce zonas horarias válidas', () => {
    expect(esZonaHoraria('America/Montevideo')).toBe(true);
    expect(esZonaHoraria('America/Bogota')).toBe(true);
    expect(esZonaHoraria('Marte/Olympus')).toBe(false);
  });
});
