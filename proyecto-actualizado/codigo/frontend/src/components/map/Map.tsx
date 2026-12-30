import { lazy, Suspense } from 'react';
import type { Point } from '../../api/destinations';
import { Loading } from '../Feedback';

/**
 * Un punto con nombre. Con `badge` (el número de la parada, la letra del destino) se ve eso adentro, y
 * el nombre aparece al tocarlo; sin `badge`, el nombre se ve siempre.
 */
export type Pin = Point & { id: string; label: string; badge?: string; kind?: 'stop' | 'destination' };

export type MapProps = {
  label: string;
  /** El punto elegido, si ya hay uno. */
  point?: Point;
  /** Qué mostrar mientras no hay un punto. */
  near?: Point;
  /** Puntos con su nombre, para mostrar varios juntos. */
  pins?: Pin[];
  /** Une los puntos con una línea, en el orden en que vienen: el camino de un recorrido (R-03). */
  line?: boolean;
  /** Por dónde pasó de verdad, según el GPS (H-01). */
  path?: Point[];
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
