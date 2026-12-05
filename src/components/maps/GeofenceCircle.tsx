import { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';

interface GeofenceCircleProps {
  center: { lat: number; lng: number };
  radius: number;
  strokeColor?: string;
  fillColor?: string;
  fillOpacity?: number;
}

export function GeofenceCircle({
  center,
  radius,
  strokeColor = '#7f491c',
  fillColor = '#9a5b25',
  fillOpacity = 0.14,
}: GeofenceCircleProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;

    const circle = new mapsLib.Circle({
      map,
      center,
      radius,
      strokeColor,
      strokeOpacity: 0.85,
      strokeWeight: 2,
      fillColor,
      fillOpacity,
      clickable: false,
    });
    circleRef.current = circle;

    return () => {
      circle.setMap(null);
      circleRef.current = null;
    };
  }, [map, mapsLib]);

  useEffect(() => {
    if (!circleRef.current) return;
    circleRef.current.setCenter(center);
    circleRef.current.setRadius(radius);
    circleRef.current.setOptions({
      strokeColor,
      fillColor,
      fillOpacity,
    });
  }, [center.lat, center.lng, radius, strokeColor, fillColor, fillOpacity]);

  return null;
}
