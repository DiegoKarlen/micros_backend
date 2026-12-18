import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import type { Point } from '../../api/destinations';
import { config } from '../../config';
import type { MapProps } from './Map';

// Sin un punto de referencia, se ve Sudamérica.
const SOUTH_AMERICA = { center: { lat: -25, lng: -60 }, zoom: 3 };
const pin = L.divIcon({ className: 'map-pin', iconSize: [28, 28], iconAnchor: [14, 14] });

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
function Fit({ pins }: Required<Pick<MapProps, 'pins'>>) {
  const map = useMap();
  const points = JSON.stringify(pins.map(({ lat, lng }) => [lat, lng]));
  useEffect(() => {
    map.fitBounds(JSON.parse(points) as [number, number][], { maxZoom: 15, padding: [40, 40] });
  }, [map, points]);
  return null;
}

export default function OsmMap({ label, point, near, pins = [], onPick }: MapProps) {
  const start = near ? { center: near, zoom: 13 } : SOUTH_AMERICA;
  return (
    <div className="map" role="region" aria-label={label}>
      <MapContainer center={point ?? start.center} zoom={point ? 15 : start.zoom} className="map-canvas">
        <TileLayer url={config.mapTilesUrl} attribution={config.mapAttribution} />
        {point && <Marker position={point} icon={pin} title={label} interactive={false} keyboard={false} />}
        {point && <Follow {...point} />}
        {pins.map(({ id, label: name, lat, lng }) => (
          <Marker key={id} position={{ lat, lng }} icon={pin} title={name} interactive={false} keyboard={false}>
            <Tooltip permanent direction="top" offset={[0, -14]}>
              {name}
            </Tooltip>
          </Marker>
        ))}
        {pins.length > 0 && <Fit pins={pins} />}
        {onPick && <Clicks onPick={onPick} />}
      </MapContainer>
    </div>
  );
}
