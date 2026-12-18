import { lazy, Suspense } from 'react';
import type { Point } from '../../api/destinations';
import { Loading } from '../Feedback';

export type MapProps = {
  label: string;
  /** El punto elegido, si ya hay uno. */
  point?: Point;
  /** Qué mostrar mientras no hay un punto. */
  near?: Point;
  /** Puntos con su nombre, para mostrar varios juntos. */
  pins?: (Point & { id: string; label: string })[];
  /** Sin esto, el mapa es solo para mirar. */
  onPick?(point: Point): void;
};

/**
 * El mapa, sin atar las pantallas a un proveedor (RNF-20). Hoy es OpenStreetMap; otro es otro
 * componente con estas mismas propiedades. Se baja aparte, recién cuando hace falta.
 */
const OsmMap = lazy(() => import('./OsmMap'));

export function Map(props: MapProps) {
  return (
    <Suspense fallback={<Loading />}>
      <OsmMap {...props} />
    </Suspense>
  );
}
