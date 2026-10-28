import { geocodificacionDisponible, geocodificar, geocodificarCon, proveedorGeocodificacion } from '../src/services/geocodificacionService';
import { resolverCoordenadas } from '../src/services/ubicacionService';
import { configuracion } from '../src/utils/configuracion';

const respuestaJson = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo));

describe('geocodificación', () => {
  const original = { clave: configuracion.GOOGLE_MAPS_API_KEY, proveedor: configuracion.GEOCODIFICACION_PROVEEDOR };
  afterEach(() => {
    configuracion.GOOGLE_MAPS_API_KEY = original.clave;
    configuracion.GEOCODIFICACION_PROVEEDOR = original.proveedor;
    jest.restoreAllMocks();
  });

  it('elige el proveedor: Google si hay clave (auto o google); si no, OpenStreetMap', () => {
    configuracion.GEOCODIFICACION_PROVEEDOR = 'auto';
    configuracion.GOOGLE_MAPS_API_KEY = undefined;
    expect(proveedorGeocodificacion()).toBe('nominatim');
    configuracion.GOOGLE_MAPS_API_KEY = 'clave';
    expect(proveedorGeocodificacion()).toBe('google');
    configuracion.GEOCODIFICACION_PROVEEDOR = 'nominatim';
    expect(proveedorGeocodificacion()).toBe('nominatim');
    configuracion.GEOCODIFICACION_PROVEEDOR = 'google';
    configuracion.GOOGLE_MAPS_API_KEY = undefined;
    // Google sin clave no puede: cae a OpenStreetMap
    expect(proveedorGeocodificacion()).toBe('nominatim');
  });

  it('en tests no sale a internet', async () => {
    const llamada = jest.spyOn(global, 'fetch');
    expect(geocodificacionDisponible()).toBe(false);
    await expect(geocodificar('Av. 18 de Julio 1360')).resolves.toBeNull();
    expect(llamada).not.toHaveBeenCalled();
  });

  it('Google: devuelve el primer resultado y prioriza el país de la empresa', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = 'clave-de-prueba';
    const llamada = jest.spyOn(global, 'fetch').mockResolvedValue(
      respuestaJson({
        status: 'OK',
        results: [{ formatted_address: 'Av. 18 de Julio 1360, Montevideo', geometry: { location: { lat: -34.9055, lng: -56.186 } } }],
      }),
    );

    await expect(geocodificarCon('google', '18 de Julio 1360', 'UY')).resolves.toEqual({
      lat: -34.9055,
      lng: -56.186,
      direccion: 'Av. 18 de Julio 1360, Montevideo',
    });
    const url = new URL(String(llamada.mock.calls[0][0]));
    expect(url.searchParams.get('address')).toBe('18 de Julio 1360');
    expect(url.searchParams.get('key')).toBe('clave-de-prueba');
    expect(url.searchParams.get('region')).toBe('uy');
  });

  it('Google: si no encuentra o falla devuelve null', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(respuestaJson({ status: 'ZERO_RESULTS', results: [] }));
    await expect(geocodificarCon('google', 'no existe')).resolves.toBeNull();
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('sin red'));
    await expect(geocodificarCon('google', '18 de Julio 1360')).resolves.toBeNull();
  });

  it('OpenStreetMap: busca en el país de la empresa, se identifica y, si no encuentra, busca en todos', async () => {
    const llamada = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(respuestaJson([]))
      .mockResolvedValueOnce(respuestaJson([{ lat: '-34.9055', lon: '-56.186', display_name: 'Avenida 18 de Julio, Montevideo, Uruguay' }]));

    await expect(geocodificarCon('nominatim', '18 de Julio 1360', 'UY')).resolves.toEqual({
      lat: -34.9055,
      lng: -56.186,
      direccion: 'Avenida 18 de Julio, Montevideo, Uruguay',
    });
    const [primera, segunda] = llamada.mock.calls.map(([url, opciones]) => ({ url: new URL(String(url)), opciones: opciones as RequestInit }));
    expect(primera.url.pathname).toBe('/search');
    expect(primera.url.searchParams.get('q')).toBe('18 de Julio 1360');
    expect(primera.url.searchParams.get('countrycodes')).toBe('uy');
    expect((primera.opciones.headers as Record<string, string>)['user-agent']).toMatch(/^MicrosEscolares/);
    expect(segunda.url.searchParams.get('countrycodes')).toBeNull();
  }, 10000);

  it('las coordenadas cargadas a mano tienen prioridad; sin ninguna, 400', async () => {
    await expect(resolverCoordenadas({ direccion: 'x', lat: -34.9, lng: -56.1 })).resolves.toEqual({ lat: -34.9, lng: -56.1 });
    await expect(resolverCoordenadas({ direccion: 'Calle 123' })).rejects.toMatchObject({ status: 400, codigo: 'UBICACION_REQUERIDA' });
  });
});
