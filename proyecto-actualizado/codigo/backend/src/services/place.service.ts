import type { PlaceList, SearchPlacesQuery } from '@micros/shared';
import { round6, type PlaceFinder } from '../lib/places';
import type { CompanyRepository } from '../repositories/company.repository';
import { companyScopeOf, type Access } from './permission.service';

/** PlaceService (doc 8, módulo 20): lugares del mapa, para elegir un destino o un domicilio. */
export interface PlaceService {
  /** Lugares por nombre o dirección, para elegir en el mapa: no hay catálogo (R-14, F-16, D-17). */
  search(access: Access, query: SearchPlacesQuery): Promise<PlaceList>;
}

export function createPlaceService(deps: { companies: CompanyRepository; places: PlaceFinder }): PlaceService {
  const { companies, places } = deps;
  return {
    async search(access, { search, lat, lng }) {
      // authorize ya comprobó que la empresa activa existe.
      const { country } = (await companies.findCurrent(companyScopeOf(access)))!;
      const found = await places.suggest({
        text: search,
        country,
        // El esquema deja lat y lng juntos o ninguno.
        ...(lat !== undefined && { near: { lat, lng: lng! } }),
      });
      return { data: found.map((place) => ({ ...place, lat: round6(place.lat), lng: round6(place.lng) })) };
    },
  };
}
