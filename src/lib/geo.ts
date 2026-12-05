import type { GpsFix, Site } from '../types/domain';

export const DEFAULT_ALLOWED_RADIUS_METERS = 300;
export const DEFAULT_KOREA_CENTER = { lat: 37.5665, lng: 126.978 }; // Seoul City Hall fallback

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters using the Haversine formula.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export function formatDistanceMeters(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)}m`;
  }
  return `${(meters / 1000).toFixed(2)}km`;
}

export function hasSiteCoordinates(
  site: Pick<Site, 'latitude' | 'longitude'>
): site is { latitude: number; longitude: number } {
  return (
    typeof site.latitude === 'number' &&
    Number.isFinite(site.latitude) &&
    typeof site.longitude === 'number' &&
    Number.isFinite(site.longitude)
  );
}

export function getSiteAllowedRadius(site: Pick<Site, 'allowedRadiusMeters'>): number {
  if (
    typeof site.allowedRadiusMeters === 'number' &&
    Number.isFinite(site.allowedRadiusMeters) &&
    site.allowedRadiusMeters >= 50
  ) {
    return Math.round(site.allowedRadiusMeters);
  }
  return DEFAULT_ALLOWED_RADIUS_METERS;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getRecentDateKeys(days: number): string[] {
  const keys: string[] = [];
  const base = new Date();
  for (let i = 0; i < days; i += 1) {
    const dt = new Date(base);
    dt.setDate(base.getDate() - i);
    keys.push(getLocalDateKey(dt));
  }
  return keys;
}

export function formatTimeKst(ts: { toDate: () => Date } | null): string {
  if (!ts) return '—';
  const d = ts.toDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatWorkDuration(
  checkInAt: { toMillis: () => number } | null,
  checkOutAt: { toMillis: () => number } | null
): string {
  if (!checkInAt || !checkOutAt) return '—';
  const diffMin = Math.max(
    0,
    Math.round((checkOutAt.toMillis() - checkInAt.toMillis()) / 60_000)
  );
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours === 0) return `${mins}분`;
  return `${hours}시간 ${mins}분`;
}

export function formatElapsedWorkDuration(
  checkInAt: { toMillis: () => number } | null,
  nowMs: number = Date.now()
): string {
  if (!checkInAt) return '0분';
  const diffMin = Math.max(
    0,
    Math.floor((nowMs - checkInAt.toMillis()) / 60_000)
  );
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours === 0) return `${mins}분`;
  return `${hours}시간 ${mins}분`;
}

export const WORKER_GPS_REPORT_INTERVAL_MS = 60 * 60 * 1000;

export type GpsPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

let latestCachedGpsFix: GpsFix | null = null;
const gpsFixListeners = new Set<(fix: GpsFix) => void>();

export function subscribeGpsFixAcquired(
  listener: (fix: GpsFix) => void
): () => void {
  gpsFixListeners.add(listener);
  return () => {
    gpsFixListeners.delete(listener);
  };
}

export function getCachedGpsFix(maxAgeMs: number = 20_000): GpsFix | null {
  if (!latestCachedGpsFix) return null;
  if (Date.now() - latestCachedGpsFix.capturedAt > maxAgeMs) {
    return null;
  }
  return latestCachedGpsFix;
}

export function setCachedGpsFix(fix: GpsFix): void {
  latestCachedGpsFix = fix;
}

function mapGeolocationError(err: GeolocationPositionError): Error {
  if (err.code === err.PERMISSION_DENIED) {
    return new Error(
      '위치(GPS) 권한이 거부되었습니다. 브라우저 설정에서 위치 권한을 "항상 허용" 또는 "앱 사용 중 허용"으로 변경해 주세요.'
    );
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return new Error(
      '현재 GPS 위치 신호를 수신할 수 없습니다. 실외나 창가에서 다시 시도해 주세요.'
    );
  }
  if (err.code === err.TIMEOUT) {
    return new Error('GPS 위치 확인 시간이 초과되었습니다. 다시 시도해 주세요.');
  }
  return new Error('GPS 위치를 가져오는 중 오류가 발생했습니다.');
}

function toGpsFix(pos: GeolocationPosition): GpsFix {
  const fix: GpsFix = {
    lat: Number(pos.coords.latitude.toFixed(6)),
    lng: Number(pos.coords.longitude.toFixed(6)),
    accuracyMeters: Math.round(pos.coords.accuracy || 0),
    capturedAt: Date.now(),
  };
  latestCachedGpsFix = fix;
  gpsFixListeners.forEach((cb) => {
    try {
      cb(fix);
    } catch {
      // ignore listener errors
    }
  });
  return fix;
}

export async function queryGeolocationPermission(): Promise<GpsPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return 'unsupported';
  }
  if (
    !('permissions' in navigator) ||
    typeof navigator.permissions?.query !== 'function'
  ) {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'geolocation' as PermissionName,
    });
    if (
      status.state === 'granted' ||
      status.state === 'prompt' ||
      status.state === 'denied'
    ) {
      return status.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export function subscribeGeolocationPermission(
  onChange: (state: GpsPermissionState) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onChange('unsupported');
    return () => {};
  }
  if (
    !('permissions' in navigator) ||
    typeof navigator.permissions?.query !== 'function'
  ) {
    return () => {};
  }

  let cancelled = false;
  let permissionStatus: PermissionStatus | null = null;
  const handleChange = () => {
    if (cancelled || !permissionStatus) return;
    if (
      permissionStatus.state === 'granted' ||
      permissionStatus.state === 'prompt' ||
      permissionStatus.state === 'denied'
    ) {
      onChange(permissionStatus.state);
    }
  };

  navigator.permissions
    .query({ name: 'geolocation' as PermissionName })
    .then((status) => {
      if (cancelled) return;
      permissionStatus = status;
      handleChange();
      status.addEventListener('change', handleChange);
    })
    .catch(() => {
      // Safari / WebViews without Permissions API geolocation support
    });

  return () => {
    cancelled = true;
    permissionStatus?.removeEventListener('change', handleChange);
  };
}

export function startGpsWatch(
  onFix: (fix: GpsFix) => void,
  onError?: (err: Error, code?: number) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return () => {};
  }
  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      onFix(toGpsFix(pos));
    },
    (err) => {
      onError?.(mapGeolocationError(err), err.code);
    },
    {
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 15_000,
    }
  );
  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}

export function requestCurrentGpsPosition(options?: {
  maxAgeMs?: number;
  forceRefresh?: boolean;
}): Promise<GpsFix> {
  const maxAgeMs = options?.maxAgeMs ?? 0;
  if (!options?.forceRefresh && maxAgeMs > 0) {
    const cached = getCachedGpsFix(maxAgeMs);
    if (cached) {
      return Promise.resolve(cached);
    }
  }

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('이 기기 또는 브라우저에서 GPS 위치 기능을 지원하지 않습니다.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve(toGpsFix(pos));
      },
      (err) => {
        reject(mapGeolocationError(err));
      },
      {
        enableHighAccuracy: true,
        timeout: 12_000,
        maximumAge: options?.forceRefresh ? 0 : maxAgeMs,
      }
    );
  });
}

export function formatRelativeElapsedKo(
  tsMillis: number | null,
  nowMs: number = Date.now()
): string {
  if (tsMillis === null || !Number.isFinite(tsMillis)) return '미수신';
  const diffSec = Math.max(0, Math.floor((nowMs - tsMillis) / 1000));
  if (diffSec < 60) return '방금 전';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}분 전`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}시간 ${mins}분 전` : `${hours}시간 전`;
  }
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}
