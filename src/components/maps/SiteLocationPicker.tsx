import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { Crosshair, Loader2, MapPin, Search } from 'lucide-react';
import {
  DEFAULT_ALLOWED_RADIUS_METERS,
  DEFAULT_KOREA_CENTER,
  requestCurrentGpsPosition,
} from '../../lib/geo';
import { GeofenceCircle } from './GeofenceCircle';
import { useMapsAvailable } from './MapsProvider';

interface SiteLocationPickerProps {
  lat: number | null;
  lng: number | null;
  radiusMeters: number;
  onChangeLocation: (next: {
    lat: number;
    lng: number;
    address?: string;
    displayName?: string;
  }) => void;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('Quota') ||
    msg.includes('429')
  );
}

function MapViewportSync({ center }: { center: { lat: number; lng: number } }) {
  const map = useMap();
  useEffect(() => {
    if (map) {
      map.panTo(center);
    }
  }, [map, center.lat, center.lng]);
  return null;
}

function PlacesAddressSearch({
  onSelectPlace,
}: {
  onSelectPlace: (result: { lat: number; lng: number; address: string; name?: string }) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setSearchError(null);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['kr'],
          language: 'ko',
        });
        if (!cancelled) {
          setSuggestions(res.suggestions ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSearchError('주소 자동완성 검색을 불러오지 못했습니다. 지도 클릭 또는 위도·경도 직접 입력을 이용해 주세요.');
          setSuggestions([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [placesLib, query]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      setLoading(true);
      setSearchError(null);
      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        const loc = place.location;
        if (loc) {
          onSelectPlace({
            lat: Number(loc.lat().toFixed(6)),
            lng: Number(loc.lng().toFixed(6)),
            address: place.formattedAddress || suggestion.placePrediction.text.text || '',
            name: place.displayName || undefined,
          });
        }
        setQuery('');
        setSuggestions([]);
        sessionTokenRef.current = null;
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSearchError('선택한 주소의 좌표를 가져오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    },
    [placesLib, onSelectPlace]
  );

  return (
    <div className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Google 지도로 현장 주소 또는 아파트명 검색..."
          aria-label="현장 주소 검색"
          className="w-full min-h-[42px] pl-9 pr-9 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
        />
        {loading && (
          <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
        )}
      </div>

      {suggestions.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
          {suggestions.map((item, idx) => (
            <li key={item.placePrediction?.placeId || idx}>
              <button
                type="button"
                onClick={() => void handleSelectSuggestion(item)}
                className="w-full text-left px-3.5 py-2.5 hover:bg-timber-50 text-xs sm:text-sm text-slate-800 flex items-start gap-2 transition-colors"
              >
                <MapPin className="w-4 h-4 text-timber-700 mt-0.5 shrink-0" />
                <span className="leading-snug">{item.placePrediction?.text.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {searchError && (
        <p className="mt-1.5 text-xs text-amber-700">{searchError}</p>
      )}
    </div>
  );
}

export function SiteLocationPicker({
  lat,
  lng,
  radiusMeters,
  onChangeLocation,
}: SiteLocationPickerProps) {
  const mapsAvailable = useMapsAvailable();
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const hasCoords = lat !== null && lng !== null;
  const mapCenter = hasCoords ? { lat, lng } : DEFAULT_KOREA_CENTER;
  const effectiveRadius = radiusMeters || DEFAULT_ALLOWED_RADIUS_METERS;

  const handleMapClick = (event: MapMouseEvent) => {
    const clicked = event.detail.latLng;
    if (!clicked) return;
    onChangeLocation({
      lat: Number(clicked.lat.toFixed(6)),
      lng: Number(clicked.lng.toFixed(6)),
    });
  };

  const handleUseCurrentLocation = async () => {
    setLocating(true);
    setGpsError(null);
    try {
      const fix = await requestCurrentGpsPosition();
      onChangeLocation({ lat: fix.lat, lng: fix.lng });
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : '현재 위치를 가져오지 못했습니다.');
    } finally {
      setLocating(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        {mapsAvailable && (
          <div className="flex-1">
            <PlacesAddressSearch
              onSelectPlace={(result) =>
                onChangeLocation({
                  lat: result.lat,
                  lng: result.lng,
                  address: result.address,
                  displayName: result.name,
                })
              }
            />
          </div>
        )}
        <button
          type="button"
          disabled={locating}
          onClick={handleUseCurrentLocation}
          className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          {locating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Crosshair className="w-3.5 h-3.5" />
          )}
          현재 GPS 입력
        </button>
      </div>

      {gpsError && <p className="text-xs text-red-700">{gpsError}</p>}

      {mapsAvailable ? (
        <div className="space-y-1.5">
          <div className="w-full h-56 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={mapCenter}
              defaultZoom={hasCoords ? 16 : 12}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
            >
              <MapViewportSync center={mapCenter} />
              {hasCoords && (
                <>
                  <AdvancedMarker position={{ lat, lng }} title="현장 중심 위치">
                    <Pin
                      background="#7f491c"
                      borderColor="#4d2c12"
                      glyphColor="#ffffff"
                    />
                  </AdvancedMarker>
                  <GeofenceCircle
                    center={{ lat, lng }}
                    radius={effectiveRadius}
                    strokeColor="#7f491c"
                    fillColor="#9a5b25"
                    fillOpacity={0.14}
                  />
                </>
              )}
            </GoogleMap>
          </div>
          <p className="text-xs text-slate-500">
            지도를 클릭하거나 주소를 검색하면 위도·경도와 반경 {effectiveRadius}m 허용 구역이 자동으로 지정됩니다.
          </p>
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          위도와 경도를 직접 입력하거나 &quot;현재 GPS 입력&quot; 버튼으로 현장 좌표를 지정할 수 있습니다.
        </p>
      )}
    </div>
  );
}
