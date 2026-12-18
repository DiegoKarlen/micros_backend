import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { Point } from '../../api/destinations';
import { config } from '../../config';
import type { MapProps } from './Map';

// Sin un punto de referencia, se ve Sudamérica.
const SOUTH_AMERICA = { center: { lat: -25, lng: -60 }, zoom: 3 };
const pin = L.divIcon({ className: 'map-pin', iconSize: [28, 28], iconAnchor: [14, 14] });

function Clicks({ onPick }: Pick<MapProps, 'onPick'>) {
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

export default function OsmMap({ label, point, near, onPick }: MapProps) {
  const start = near ? { center: near, zoom: 13 } : SOUTH_AMERICA;
  return (
    <div className="map" role="region" aria-label={label}>
      <MapContainer center={point ?? start.center} zoom={point ? 15 : start.zoom} className="map-canvas">
        <TileLayer url={config.mapTilesUrl} attribution={config.mapAttribution} />
        {point && <Marker position={point} icon={pin} title={label} interactive={false} keyboard={false} />}
        {point && <Follow {...point} />}
        <Clicks onPick={onPick} />
      </MapContainer>
    </div>
  );
}
