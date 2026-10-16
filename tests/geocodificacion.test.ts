import { geocodificacionDisponible, geocodificar } from '../src/services/geocodificacionService';
import { resolverCoordenadas } from '../src/services/ubicacionService';
import { configuracion } from '../src/utils/configuracion';

describe('geocodificación', () => {
  const claveOriginal = configuracion.GOOGLE_MAPS_API_KEY;
  afterEach(() => {
    configuracion.GOOGLE_MAPS_API_KEY = claveOriginal;
    jest.restoreAllMocks();
  });

  it('sin clave devuelve null sin llamar a Google', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = undefined;
    const llamada = jest.spyOn(global, 'fetch');

    expect(geocodificacionDisponible()).toBe(false);
    await expect(geocodificar('Av. Rivadavia 5000')).resolves.toBeNull();
    expect(llamada).not.toHaveBeenCalled();
  });

  it('con clave devuelve el primer resultado', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = 'clave-de-prueba';
    const llamada = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'OK',
          results: [{ formatted_address: 'Av. Rivadavia 5000, CABA', geometry: { location: { lat: -34.61, lng: -58.43 } } }],
        }),
      ),
    );

    await expect(geocodificar('Rivadavia 5000')).resolves.toEqual({ lat: -34.61, lng: -58.43, direccion: 'Av. Rivadavia 5000, CABA' });
    const url = new URL(String(llamada.mock.calls[0][0]));
    expect(url.searchParams.get('address')).toBe('Rivadavia 5000');
    expect(url.searchParams.get('key')).toBe('clave-de-prueba');
  });

  it('si Google no encuentra o falla devuelve null', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = 'clave-de-prueba';
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ZERO_RESULTS', results: [] })));
    await expect(geocodificar('no existe')).resolves.toBeNull();

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('sin red'));
    await expect(geocodificar('Rivadavia 5000')).resolves.toBeNull();
  });

  it('las coordenadas cargadas a mano tienen prioridad; sin ninguna, 400', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = undefined;
    await expect(resolverCoordenadas({ direccion: 'x', lat: -34.6, lng: -58.4 })).resolves.toEqual({ lat: -34.6, lng: -58.4 });
    await expect(resolverCoordenadas({ direccion: 'Calle 123' })).rejects.toMatchObject({ status: 400, codigo: 'UBICACION_REQUERIDA' });
  });
});
