import { describe, expect, it } from 'vitest';
import { placeListSchema } from '@micros/shared';
import { companyWorld } from './helpers/companies';

async function placeWorld() {
  const world = companyWorld();
  const admin = await world.userWith(['ADMIN']);
  const search = (query: string, token = admin.token) =>
    world.api().get(`/api/v1/places${query}`).set(world.bearer(token));
  return { ...world, admin, search };
}

describe('lugares para elegir en el mapa: R-14 y D-17', () => {
  it('[D-17] [R-14] searches places by name or address in the country of the company, without a catalog', async () => {
    const world = await placeWorld();
    world.places.places.push(
      { name: 'Colegio Alemán', addressLine: 'Av. Ricaldoni 2421, Montevideo', lat: -34.8841234, lng: -56.1634996 },
      { name: 'Club Biguá', addressLine: 'Av. Brasil 2800, Montevideo', lat: -34.9, lng: -56.15 },
    );

    const response = await world.search('?search=%20ricaldoni%20');

    expect(response.status).toBe(200);
    expect(placeListSchema.parse(response.body)).toEqual({
      data: [{ name: 'Colegio Alemán', addressLine: 'Av. Ricaldoni 2421, Montevideo', lat: -34.884123, lng: -56.1635 }],
    });
    // Busca en el país de la empresa activa, sin punto cercano.
    expect(world.places.queries).toStrictEqual([{ text: 'ricaldoni', country: 'UY' }]);
    // Buscar no guarda nada: el destino se crea al elegirlo.
    expect(world.memory.destinations).toEqual([]);
  });

  it('[R-14] searches first near a point, when it comes', async () => {
    const world = await placeWorld();
    world.memory.companies.find((c) => c.id === world.company.id)!.country = 'AR';
    await world.search('?search=club&lat=-34.6&lng=-58.4');
    expect(world.places.queries).toEqual([{ text: 'club', country: 'AR', near: { lat: -34.6, lng: -58.4 } }]);
  });

  it('[R-14] [UX-09] validates the place search', async () => {
    const world = await placeWorld();
    const fields = async (query: string) => (await world.search(query)).body.error?.fields;
    expect(await fields('')).toEqual({ search: 'Escribí el nombre o la dirección del lugar.' });
    expect(await fields('?search=ab')).toEqual({ search: 'Escribí al menos 3 letras del nombre o la dirección.' });
    expect(await fields(`?search=${'x'.repeat(121)}`)).toEqual({ search: 'Buscá con hasta 120 letras.' });
    expect(await fields('?search=club&lat=-34.6')).toEqual({ lng: 'Mandá lat y lng juntos.' });
    expect(await fields('?search=club&lng=-58.4')).toEqual({ lng: 'Mandá lat y lng juntos.' });
    expect(await fields('?search=club&lat=91&lng=0')).toEqual({ lat: expect.any(String) });
    expect(await fields('?search=club&lat=0&lng=-181')).toEqual({ lng: expect.any(String) });
    expect((await world.search('?search=abc')).status).toBe(200);
    expect((await world.search(`?search=${'x'.repeat(120)}&lat=90&lng=180`)).status).toBe(200);
    // Sin punto no va `near`, ni siquiera vacío.
    expect(world.places.queries[0]).toStrictEqual({ text: 'abc', country: 'UY' });
    expect(world.places.queries).toHaveLength(2);
  });

  it('[F-16] [A-11] a guardian searches places too, for the address; an authorized person does not', async () => {
    const world = await placeWorld();
    world.places.places.push({ name: 'Casa', addressLine: 'Rivera 2100', lat: -34.9, lng: -56.16 });
    const guardian = await world.userWith(['GUARDIAN']);
    const authorized = await world.userWith(['AUTHORIZED']);
    expect((await world.search('?search=rivera', guardian.token)).body.data).toEqual([
      { name: 'Casa', addressLine: 'Rivera 2100', lat: -34.9, lng: -56.16 },
    ]);
    expect((await world.search('?search=rivera', authorized.token)).status).toBe(403);
  });
});
