import type { Place } from '@micros/shared';
import { useTranslation } from 'react-i18next';
import type { Point } from '../api/destinations';
import { Map } from './map/Map';
import { PlaceSearch } from './PlaceSearch';

/** Elegir un lugar: buscándolo o tocando el mapa (R-14, F-16). */
export function PlacePicker({
  label,
  mapLabel,
  point,
  near,
  error,
  onPlace,
  onPoint,
}: {
  label: string;
  mapLabel: string;
  point: Point | undefined;
  /** Por dónde empezar a buscar, mientras no hay un punto. */
  near: Point | undefined;
  error: string | undefined;
  onPlace(place: Place): void;
  onPoint(point: Point): void;
}) {
  const { t } = useTranslation();
  const around = point ?? near;
  return (
    <>
      <PlaceSearch
        label={label}
        near={around && { lat: around.lat, lng: around.lng }}
        onPick={(place) => {
          onPlace(place);
          onPoint({ lat: place.lat, lng: place.lng });
        }}
      />
      <Map label={mapLabel} point={point} near={near} onPick={onPoint} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <p className="form-help map-help">{t('places.mapHelp')}</p>
    </>
  );
}
