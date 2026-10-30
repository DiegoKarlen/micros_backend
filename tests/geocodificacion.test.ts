import { geocodificacionDisponible, geocodificar, geocodificarCon, proveedorGeocodificacion, sugerirLugares, sugerirLugaresCon } from '../src/services/geocodificacionService';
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

describe('sugerencias de lugares', () => {
  const original = configuracion.GOOGLE_MAPS_API_KEY;
  afterEach(() => {
    configuracion.GOOGLE_MAPS_API_KEY = original;
    jest.restoreAllMocks();
  });

  it('en tests no sale a internet', async () => {
    const llamada = jest.spyOn(global, 'fetch');
    await expect(sugerirLugares('Escuela N° 1')).resolves.toEqual([]);
    expect(llamada).not.toHaveBeenCalled();
  });

  it('Google Places: nombre, dirección, ubicación y si es escuela, priorizando el país y lo cercano', async () => {
    configuracion.GOOGLE_MAPS_API_KEY = 'clave-de-prueba';
    const llamada = jest.spyOn(global, 'fetch').mockResolvedValue(
      respuestaJson({
        places: [
          {
            displayName: { text: 'Colegio Salesiano' },
            formattedAddress: 'Av. Giannattasio km 21, Ciudad de la Costa',
            location: { latitude: -34.85, longitude: -55.98 },
            types: ['secondary_school', 'school'],
          },
          { displayName: { text: 'Sin ubicación' } },
        ],
      }),
    );

    const cerca = { lat: -34.9, lng: -56.16 };
    await expect(sugerirLugaresCon('google', 'salesiano de la costa', { pais: 'UY', cerca })).resolves.toEqual([
      { nombre: 'Colegio Salesiano', direccion: 'Av. Giannattasio km 21, Ciudad de la Costa', lat: -34.85, lng: -55.98, tipo: 'escuela' },
    ]);
    const [url, opciones] = llamada.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect((opciones.headers as Record<string, string>)['x-goog-api-key']).toBe('clave-de-prueba');
    expect(JSON.parse(String(opciones.body))).toMatchObject({
      textQuery: 'salesiano de la costa',
      regionCode: 'UY',
      locationBias: { circle: { center: { latitude: -34.9, longitude: -56.16 } } },
    });
  });

  it('sin clave: Nominatim en el país de la empresa y Photon (primero los del país), sin repetir', async () => {
    const lugar = (name: string | undefined, countrycode: string, [lng, lat]: [number, number], extra: object = {}) => ({
      geometry: { coordinates: [lng, lat] },
      properties: { name, countrycode, osm_value: 'school', street: 'Joaquín Costa', city: 'Ciudad', country: 'País', ...extra },
    });
    const photon = {
      features: [
        lugar('Colegio de España', 'ES', [-0.4, 42.1]),
        lugar('Escuela 167', 'UY', [-55.95, -34.82], { city: 'Ciudad de la Costa', country: 'Uruguay' }),
        // La misma dirección que trae Nominatim: no se repite
        lugar(undefined, 'UY', [-56.149, -34.9083], { osm_value: 'house', street: 'Av. Brasil', housenumber: '3000', city: 'Montevideo' }),
      ],
    };
    const nominatim = [
      {
        lat: '-34.9084',
        lon: '-56.1491',
        display_name: '3000, Avenida Brasil, Pocitos, Montevideo, 11300, Uruguay',
        name: '',
        type: 'house',
        address: { house_number: '3000', road: 'Avenida Brasil', suburb: 'Pocitos', city: 'Montevideo', country: 'Uruguay' },
      },
    ];
    const llamada = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async (url) => respuestaJson(String(url).includes('photon') ? photon : nominatim));

    const sugerencias = await sugerirLugaresCon('nominatim', 'escuela costa', { pais: 'UY', cerca: { lat: -34.9, lng: -56.16 } });

    expect(sugerencias.map((s) => s.nombre)).toEqual(['Avenida Brasil 3000', 'Escuela 167', 'Colegio de España']);
    // Con la calle y la altura armadas, sin el código postal
    expect(sugerencias[0]).toMatchObject({ direccion: 'Avenida Brasil 3000, Pocitos, Montevideo, Uruguay', tipo: null });
    expect(sugerencias[1]).toEqual({ nombre: 'Escuela 167', direccion: 'Joaquín Costa, Ciudad de la Costa, Uruguay', lat: -34.82, lng: -55.95, tipo: 'escuela' });
    const urls = llamada.mock.calls.map(([url]) => new URL(String(url)));
    const aPhoton = urls.find((url) => url.hostname === 'photon.komoot.io');
    expect(aPhoton?.searchParams.get('q')).toBe('escuela costa');
    expect(aPhoton?.searchParams.get('lat')).toBe('-34.9');
    expect(urls.find((url) => url.pathname === '/search')?.searchParams.get('countrycodes')).toBe('uy');
  }, 10000);

  it('si el proveedor falla devuelve una lista vacía', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('sin red'));
    await expect(sugerirLugaresCon('nominatim', 'escuela')).resolves.toEqual([]);
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(sugerirLugaresCon('nominatim', 'escuela')).resolves.toEqual([]);
  });
});
