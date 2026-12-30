import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type { Point } from '../../api/destinations';
import { config } from '../../config';
import type { MapProps, Pin } from './Map';

// Sin un punto de referencia, se ve Sudamérica.
const SOUTH_AMERICA = { center: { lat: -25, lng: -60 }, zoom: 3 };
const pin = L.divIcon({ className: 'map-pin', iconSize: [28, 28], iconAnchor: [14, 14] });

/** Con número o letra adentro. El texto lo pone Leaflet; se escapa para que un nombre no sea HTML. */
const badgeIcon = ({ badge, kind }: Pin) => {
  const text = document.createElement('span');
  text.textContent = badge!;
  return L.divIcon({
    className: kind === 'destination' ? 'map-pin map-pin-badge map-pin-destination' : 'map-pin map-pin-badge',
    html: text.outerHTML,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
};

function Clicks({ onPick }: Required<Pick<MapProps, 'onPick'>>) {
  useMapEvents({ click: ({ latlng }) => onPick({ lat: latlng.lat, lng: latlng.wrap().lng }) });
  return null;
}

/** Lleva el mapa al punto cuando cambia. */
function Follow({ lat, lng }: Point) {
  const map = useMap();
  useEffect(() => {
    map.setView({ lat, lng }, Math.max(map.getZoom(), 15));
  }, [map, lat, lng]);
  return null;
}

/** Muestra todos los puntos a la vez. */
function Fit({ shown }: { shown: Point[] }) {
  const map = useMap();
  const points = JSON.stringify(shown.map(({ lat, lng }) => [lat, lng]));
  useEffect(() => {
    map.fitBounds(JSON.parse(points) as [number, number][], { maxZoom: 15, padding: [40, 40] });
  }, [map, points]);
  return null;
}

export default function OsmMap({ label, point, near, pins = [], line, path = [], onPick }: MapProps) {
  const start = near ? { center: near, zoom: 13 } : SOUTH_AMERICA;
  return (
    <div className="map" role="region" aria-label={label}>
      <MapContainer center={point ?? start.center} zoom={point ? 15 : start.zoom} className="map-canvas">
        <TileLayer url={config.mapTilesUrl} attribution={config.mapAttribution} />
        {point && <Marker position={point} icon={pin} title={label} interactive={false} keyboard={false} />}
        {point && <Follow {...point} />}
        {line && pins.length > 1 && (
          <Polyline positions={pins.map(({ lat, lng }) => ({ lat, lng }))} pathOptions={{ className: 'map-line' }} />
        )}
        {path.length > 1 && <Polyline positions={path} className="map-path" />}
        {pins.map((one) => (
          <Marker
            key={one.id}
            position={{ lat: one.lat, lng: one.lng }}
            icon={one.badge ? badgeIcon(one) : pin}
            title={one.label}
            interactive={Boolean(one.badge)}
            keyboard={false}
          >
            <Tooltip permanent={!one.badge} direction="top" offset={[0, -14]}>
              {one.label}
            </Tooltip>
          </Marker>
        ))}
        {pins.length + path.length > 0 && <Fit shown={[...pins, ...path]} />}
        {onPick && <Clicks onPick={onPick} />}
      </MapContainer>
    </div>
  );
}
