import React, { useEffect } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import type { GpsFix } from '../../types/domain';
import { GeofenceCircle } from './GeofenceCircle';
import { useMapsAvailable } from './MapsProvider';

interface AttendanceGeofenceMapProps {
  siteLat: number;
  siteLng: number;
  siteName: string;
  radiusMeters: number;
  workerGps: GpsFix | null;
  isWithinRadius: boolean;
}

function FitMapToPoints({
  siteLat,
  siteLng,
  workerGps,
}: {
  siteLat: number;
  siteLng: number;
  workerGps: GpsFix | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    if (!workerGps) {
      map.panTo({ lat: siteLat, lng: siteLng });
      map.setZoom(16);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: siteLat, lng: siteLng });
    bounds.extend({ lat: workerGps.lat, lng: workerGps.lng });
    map.fitBounds(bounds, 44);

    const listener = google.maps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (z !== undefined && z > 17) {
        map.setZoom(17);
      }
    });
    return () => {
      google.maps.event.removeListener(listener);
    };
  }, [map, siteLat, siteLng, workerGps?.lat, workerGps?.lng]);

  return null;
}

export function AttendanceGeofenceMap({
  siteLat,
  siteLng,
  siteName,
  radiusMeters,
  workerGps,
  isWithinRadius,
}: AttendanceGeofenceMapProps) {
  const mapsAvailable = useMapsAvailable();

  if (!mapsAvailable) {
    return null;
  }

  return (
    <div className="w-full h-48 sm:h-56 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={{ lat: siteLat, lng: siteLng }}
        defaultZoom={16}
        gestureHandling="cooperative"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <FitMapToPoints
          siteLat={siteLat}
          siteLng={siteLng}
          workerGps={workerGps}
        />

        <AdvancedMarker position={{ lat: siteLat, lng: siteLng }} title={siteName}>
          <Pin background="#7f491c" borderColor="#4d2c12" glyphColor="#ffffff" />
        </AdvancedMarker>

        <GeofenceCircle
          center={{ lat: siteLat, lng: siteLng }}
          radius={radiusMeters}
          strokeColor={isWithinRadius ? '#15803d' : '#b45309'}
          fillColor={isWithinRadius ? '#16a34a' : '#d97706'}
          fillOpacity={0.14}
        />

        {workerGps && (
          <AdvancedMarker
            position={{ lat: workerGps.lat, lng: workerGps.lng }}
            title="내 현재 위치"
          >
            <div className="w-4 h-4 rounded-full bg-blue-600 border-2 border-white shadow-md" />
          </AdvancedMarker>
        )}
      </GoogleMap>
    </div>
  );
}
