import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Building2,
  Clock,
  Crosshair,
  Loader2,
  MapPin,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import {
  WORKER_LOCATION_SOURCE_LABEL,
  type AttendanceRecord,
  type Site,
  type Team,
  type Worker,
  type WorkerLocation,
} from '../../types/domain';
import {
  calculateDistanceMeters,
  DEFAULT_KOREA_CENTER,
  formatDistanceMeters,
  formatElapsedWorkDuration,
  formatRelativeElapsedKo,
  formatTimeKst,
  getLocalDateKey,
  hasSiteCoordinates,
  WORKER_GPS_REPORT_INTERVAL_MS,
} from '../../lib/geo';
import { useMapsAvailable } from '../maps/MapsProvider';

interface AdminWorkerLocationsPanelProps {
  locations: WorkerLocation[];
  workers: Worker[];
  sites: Site[];
  teams: Team[];
  attendance: AttendanceRecord[];
  loading: boolean;
}

type LocationFilter = 'all' | 'working' | 'fresh30m' | 'missing';

interface EnrichedWorkerRow {
  workerId: string;
  workerName: string;
  teamId: string;
  teamName: string;
  phone: string;
  location: WorkerLocation | null;
  todayCheckedIn: AttendanceRecord | null;
  todayCheckedOut: AttendanceRecord | null;
  isWorkingNow: boolean;
  updatedMillis: number | null;
  isFresh30m: boolean;
  isStale1h: boolean;
  referenceSiteName: string;
  distanceToRefSiteMeters: number | null;
}

function MapViewportController({
  focusedTarget,
  points,
  fitTrigger,
}: {
  focusedTarget: { lat: number; lng: number; seq: number } | null;
  points: Array<{ lat: number; lng: number }>;
  fitTrigger: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusedTarget) return;
    map.panTo({ lat: focusedTarget.lat, lng: focusedTarget.lng });
    const currentZoom = map.getZoom();
    if (currentZoom === undefined || currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, focusedTarget]);

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.panTo(points[0]);
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const pt of points) {
      bounds.extend(pt);
    }
    map.fitBounds(bounds, 56);
    const listener = google.maps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (z !== undefined && z > 16) {
        map.setZoom(16);
      }
    });
    return () => {
      google.maps.event.removeListener(listener);
    };
  }, [map, fitTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

export function AdminWorkerLocationsPanel({
  locations,
  workers,
  sites,
  teams,
  attendance,
  loading,
}: AdminWorkerLocationsPanelProps) {
  const mapsAvailable = useMapsAvailable();
  const [searchQuery, setSearchQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<LocationFilter>('all');
  const [showSitePins, setShowSitePins] = useState(true);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [focusedTarget, setFocusedTarget] = useState<{
    lat: number;
    lng: number;
    seq: number;
  } | null>(null);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const todayKey = getLocalDateKey();

  const sitesById = useMemo(() => {
    const record: Record<string, Site> = {};
    for (const s of sites) {
      record[s.id] = s;
    }
    return record;
  }, [sites]);

  const activeSitesWithCoords = useMemo(
    () => sites.filter((s) => s.status !== 'completed' && hasSiteCoordinates(s)),
    [sites]
  );

  const todayAttendanceByWorker = useMemo(() => {
    const checkedInMap: Record<string, AttendanceRecord> = {};
    const checkedOutMap: Record<string, AttendanceRecord> = {};
    for (const rec of attendance) {
      if (rec.dateKey !== todayKey) continue;
      if (rec.status === 'checked_in' && !checkedInMap[rec.workerId]) {
        checkedInMap[rec.workerId] = rec;
      } else if (rec.status === 'checked_out' && !checkedOutMap[rec.workerId]) {
        checkedOutMap[rec.workerId] = rec;
      }
    }
    return { checkedInMap, checkedOutMap };
  }, [attendance, todayKey]);

  const rows = useMemo<EnrichedWorkerRow[]>(() => {
    const locByWorkerId: Record<string, WorkerLocation> = {};
    for (const loc of locations) {
      locByWorkerId[loc.workerId] = loc;
    }

    const seenWorkerIds: Record<string, true> = {};
    const combined: EnrichedWorkerRow[] = [];

    const buildRow = (
      workerId: string,
      workerName: string,
      teamId: string,
      teamName: string,
      phone: string,
      location: WorkerLocation | null
    ): EnrichedWorkerRow => {
      const todayCheckedIn =
        todayAttendanceByWorker.checkedInMap[workerId] ?? null;
      const todayCheckedOut =
        todayAttendanceByWorker.checkedOutMap[workerId] ?? null;
      const isWorkingNow = Boolean(todayCheckedIn) || Boolean(location?.isWorking && location.dateKey === todayKey);

      const updatedMillis = location?.updatedAt
        ? location.updatedAt.toMillis()
        : null;
      const ageMs = updatedMillis !== null ? Math.max(0, nowMs - updatedMillis) : null;
      const isFresh30m =
        ageMs !== null && ageMs <= WORKER_GPS_REPORT_INTERVAL_MS + 5 * 60 * 1000;
      const isStale1h = ageMs !== null && ageMs > 2 * 60 * 60 * 1000;

      // Determine reference site: checked-in site -> location.activeSiteId -> nearest active site
      let refSite: Site | null = null;
      if (todayCheckedIn && sitesById[todayCheckedIn.siteId]) {
        refSite = sitesById[todayCheckedIn.siteId];
      } else if (location?.activeSiteId && sitesById[location.activeSiteId]) {
        refSite = sitesById[location.activeSiteId];
      }

      let distanceToRefSiteMeters: number | null = null;
      let referenceSiteName =
        todayCheckedIn?.siteName || location?.activeSiteName || '';

      if (location) {
        if (refSite && hasSiteCoordinates(refSite)) {
          distanceToRefSiteMeters = calculateDistanceMeters(
            location.latitude,
            location.longitude,
            refSite.latitude,
            refSite.longitude
          );
          referenceSiteName = refSite.name;
        } else if (activeSitesWithCoords.length > 0) {
          let nearestSite: Site | null = null;
          let nearestDist = Number.POSITIVE_INFINITY;
          for (const candidate of activeSitesWithCoords) {
            if (!hasSiteCoordinates(candidate)) continue;
            const d = calculateDistanceMeters(
              location.latitude,
              location.longitude,
              candidate.latitude,
              candidate.longitude
            );
            if (d < nearestDist) {
              nearestDist = d;
              nearestSite = candidate;
            }
          }
          if (nearestSite) {
            distanceToRefSiteMeters = nearestDist;
            referenceSiteName = `${nearestSite.name} (최근접)`;
          }
        }
      }

      return {
        workerId,
        workerName,
        teamId,
        teamName,
        phone,
        location,
        todayCheckedIn,
        todayCheckedOut,
        isWorkingNow,
        updatedMillis,
        isFresh30m,
        isStale1h,
        referenceSiteName,
        distanceToRefSiteMeters,
      };
    };

    for (const w of workers) {
      if (w.status !== 'active' && !locByWorkerId[w.id]) continue;
      seenWorkerIds[w.id] = true;
      combined.push(
        buildRow(
          w.id,
          w.name,
          w.teamId,
          w.teamName,
          w.phone,
          locByWorkerId[w.id] ?? null
        )
      );
    }

    // Include any location record whose worker doc was deleted/inactive
    for (const loc of locations) {
      if (seenWorkerIds[loc.workerId]) continue;
      combined.push(
        buildRow(
          loc.workerId,
          loc.workerName,
          loc.teamId,
          loc.teamName,
          '',
          loc
        )
      );
    }

    combined.sort((a, b) => {
      if (a.isWorkingNow !== b.isWorkingNow) return a.isWorkingNow ? -1 : 1;
      const tA = a.updatedMillis ?? -1;
      const tB = b.updatedMillis ?? -1;
      if (tA !== tB) return tB - tA;
      return a.workerName.localeCompare(b.workerName, 'ko');
    });

    return combined;
  }, [
    workers,
    locations,
    todayAttendanceByWorker,
    sitesById,
    activeSitesWithCoords,
    nowMs,
    todayKey,
  ]);

  const kpi = useMemo(() => {
    let located = 0;
    let working = 0;
    let fresh30m = 0;
    let missing = 0;
    for (const row of rows) {
      if (row.location) {
        located += 1;
      } else {
        missing += 1;
      }
      if (row.isWorkingNow) working += 1;
      if (row.isFresh30m) fresh30m += 1;
    }
    return { total: rows.length, located, working, fresh30m, missing };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (teamFilter !== 'all' && row.teamId !== teamFilter) {
        return false;
      }
      if (statusFilter === 'working' && !row.isWorkingNow) return false;
      if (statusFilter === 'fresh30m' && !row.isFresh30m) return false;
      if (statusFilter === 'missing' && row.location !== null) return false;
      if (!q) return true;
      return (
        row.workerName.toLowerCase().includes(q) ||
        row.teamName.toLowerCase().includes(q) ||
        row.referenceSiteName.toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery, teamFilter, statusFilter]);

  const mappableRows = useMemo(
    () => filteredRows.filter((r) => r.location !== null),
    [filteredRows]
  );

  const mapFitPoints = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    for (const r of mappableRows) {
      if (r.location) {
        pts.push({ lat: r.location.latitude, lng: r.location.longitude });
      }
    }
    if (pts.length === 0 && showSitePins) {
      for (const s of activeSitesWithCoords) {
        if (hasSiteCoordinates(s)) {
          pts.push({ lat: s.latitude, lng: s.longitude });
        }
      }
    }
    return pts;
  }, [mappableRows, showSitePins, activeSitesWithCoords]);

  // Fit bounds once initial locations arrive
  const initialFitDoneRef = React.useRef(false);
  useEffect(() => {
    if (!initialFitDoneRef.current && mapFitPoints.length > 0) {
      initialFitDoneRef.current = true;
      setFitTrigger((n) => n + 1);
    }
  }, [mapFitPoints.length]);

  const selectedRow = useMemo(
    () =>
      selectedWorkerId
        ? filteredRows.find((r) => r.workerId === selectedWorkerId) ?? null
        : null,
    [filteredRows, selectedWorkerId]
  );

  const handleFocusWorker = (row: EnrichedWorkerRow) => {
    if (!row.location) return;
    setSelectedWorkerId(row.workerId);
    setFocusedTarget({
      lat: row.location.latitude,
      lng: row.location.longitude,
      seq: Date.now(),
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] divide-y lg:divide-y-0 lg:divide-x divide-slate-200/90">
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-semibold text-slate-500">위치 수신 작업자</dt>
          <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-brand-700">
            {kpi.located}
            <span className="text-xs font-sans font-normal text-slate-400 ml-1">
              / {kpi.total}명
            </span>
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-semibold text-slate-500">현재 근무중</dt>
          <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {kpi.working}
            <span className="text-xs font-sans font-normal text-slate-400 ml-1">명</span>
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-semibold text-slate-500">1시간 이내 확인</dt>
          <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpi.fresh30m}
            <span className="text-xs font-sans font-normal text-slate-400 ml-1">명</span>
          </dd>
        </div>
        <div className="p-4 sm:p-5">
          <dt className="text-xs font-semibold text-slate-500">위치 미수신</dt>
          <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-500">
            {kpi.missing}
            <span className="text-xs font-sans font-normal text-slate-400 ml-1">명</span>
          </dd>
        </div>
      </dl>

      {/* Filters & Controls */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="작업자명, 소속팀, 현장명 검색..."
              aria-label="작업자 위치 검색"
              className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="검색어 지우기"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              aria-label="소속팀 필터"
              className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700"
            >
              <option value="all">전체 소속팀</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'working', label: '근무중' },
                  { id: 'fresh30m', label: '1시간 이내' },
                  { id: 'missing', label: '미수신' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-white text-brand-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Google Map */}
        {mapsAvailable ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                  근무중
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-brand-700" />
                  대기/퇴근 (2시간 이내)
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-500" />
                  2시간 이상 경과
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-700" />
                  등록 현장
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={showSitePins}
                    onChange={(e) => setShowSitePins(e.target.checked)}
                    className="rounded border-slate-300 text-brand-700 focus:ring-brand-700"
                  />
                  현장 위치 표시
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedWorkerId(null);
                    setFitTrigger((n) => n + 1);
                  }}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Crosshair className="w-3.5 h-3.5 text-brand-700" />
                  전체 보기
                </button>
              </div>
            </div>

            <div className="w-full h-[420px] sm:h-[460px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={DEFAULT_KOREA_CENTER}
                defaultZoom={11}
                gestureHandling="greedy"
                streetViewControl={false}
                mapTypeControl={false}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                <MapViewportController
                  focusedTarget={focusedTarget}
                  points={mapFitPoints}
                  fitTrigger={fitTrigger}
                />

                {/* Active Sites Markers */}
                {showSitePins &&
                  activeSitesWithCoords.map((site) => {
                    if (!hasSiteCoordinates(site)) return null;
                    return (
                      <AdvancedMarker
                        key={`site-${site.id}`}
                        position={{ lat: site.latitude, lng: site.longitude }}
                        title={`현장: ${site.name}`}
                      >
                        <div className="px-2 py-0.5 rounded-md bg-amber-800/95 text-white text-[11px] font-semibold shadow-sm border border-white/80 whitespace-nowrap flex items-center gap-1">
                          <Building2 className="w-3 h-3 shrink-0" />
                          <span className="max-w-[110px] truncate">{site.name}</span>
                        </div>
                      </AdvancedMarker>
                    );
                  })}

                {/* Live Worker Markers */}
                {mappableRows.map((row) => {
                  const loc = row.location;
                  if (!loc) return null;
                  const pinBg = row.isWorkingNow
                    ? '#059669'
                    : row.isStale1h
                      ? '#64748b'
                      : '#1d4ed8';
                  const pinBorder = row.isWorkingNow
                    ? '#065f46'
                    : row.isStale1h
                      ? '#334155'
                      : '#1e3a8a';

                  return (
                    <AdvancedMarker
                      key={`worker-${row.workerId}`}
                      position={{ lat: loc.latitude, lng: loc.longitude }}
                      title={`${row.workerName} (${row.teamName})`}
                      onClick={() => handleFocusWorker(row)}
                    >
                      <div className="flex flex-col items-center cursor-pointer">
                        <div className="mb-0.5 px-2 py-0.5 rounded-md bg-white/95 border border-slate-300 shadow-sm text-[11px] font-bold text-slate-900 whitespace-nowrap">
                          {row.workerName}
                        </div>
                        <Pin
                          background={pinBg}
                          borderColor={pinBorder}
                          glyphColor="#ffffff"
                          scale={0.9}
                        />
                      </div>
                    </AdvancedMarker>
                  );
                })}

                {/* InfoWindow for Selected Worker */}
                {selectedRow?.location && (
                  <InfoWindow
                    position={{
                      lat: selectedRow.location.latitude,
                      lng: selectedRow.location.longitude,
                    }}
                    pixelOffset={[0, -44]}
                    onCloseClick={() => setSelectedWorkerId(null)}
                  >
                    <div className="p-1 min-w-[200px] max-w-[260px] space-y-1.5 text-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {selectedRow.workerName}
                        </span>
                        <span className="text-xs font-medium text-slate-500">
                          {selectedRow.teamName}
                        </span>
                      </div>

                      <div className="text-xs space-y-0.5">
                        <p
                          className={
                            selectedRow.isWorkingNow
                              ? 'font-semibold text-emerald-700'
                              : 'font-medium text-slate-600'
                          }
                        >
                          {selectedRow.todayCheckedIn
                            ? `근무중 · ${formatElapsedWorkDuration(
                                selectedRow.todayCheckedIn.checkInAt,
                                nowMs
                              )}`
                            : selectedRow.isWorkingNow
                              ? '근무중'
                              : selectedRow.todayCheckedOut
                                ? '퇴근완료'
                                : '미출역'}
                        </p>
                        {selectedRow.referenceSiteName && (
                          <p className="text-slate-600">
                            현장: {selectedRow.referenceSiteName}
                            {selectedRow.distanceToRefSiteMeters !== null
                              ? ` (${formatDistanceMeters(
                                  selectedRow.distanceToRefSiteMeters
                                )})`
                              : ''}
                          </p>
                        )}
                        <p className="text-slate-500 font-mono tabular-nums">
                          최근 확인: {formatTimeKst(selectedRow.location.updatedAt)} (
                          {formatRelativeElapsedKo(selectedRow.updatedMillis, nowMs)})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {WORKER_LOCATION_SOURCE_LABEL[selectedRow.location.source]} · 오차 ±
                          {selectedRow.location.accuracyMeters}m
                        </p>
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            Google Maps API 키가 설정되지 않아 지도 미리보기가 비활성화되어 있습니다. 아래 작업자 위치 목록에서 좌표와 현장 거리를 확인할 수 있습니다.
          </div>
        )}
      </section>

      {/* Worker Location Table */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Navigation className="w-4 h-4 text-brand-700" />
            <h2 className="text-sm font-bold text-slate-900">
              작업자별 최근 GPS 위치 ({filteredRows.length}명)
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            작업자 앱에서 1시간마다 자동 확인 · 출퇴근 시 즉시 갱신
          </span>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-brand-700" />
            작업자 위치 정보를 불러오는 중입니다...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            조건에 해당하는 작업자가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#FAFBFD] text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">작업자 / 소속팀</th>
                  <th className="py-3 px-4 whitespace-nowrap">근무 상태</th>
                  <th className="py-3 px-4 whitespace-nowrap">현장 / 거리</th>
                  <th className="py-3 px-4 whitespace-nowrap">최근 GPS 확인</th>
                  <th className="py-3 px-4 whitespace-nowrap">위치 좌표 (오차)</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">지도</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row) => {
                  const isSelected = selectedWorkerId === row.workerId;
                  return (
                    <tr
                      key={row.workerId}
                      onClick={() => row.location && handleFocusWorker(row)}
                      className={`transition-colors ${
                        row.location ? 'cursor-pointer hover:bg-brand-50/40' : ''
                      } ${isSelected ? 'bg-brand-50/70' : ''}`}
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {row.workerName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {row.teamName}
                          {row.phone ? ` · ${row.phone}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {row.todayCheckedIn ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 tabular-nums">
                            <span className="w-2 h-2 rounded-full bg-emerald-600" />
                            근무중 ·{' '}
                            {formatElapsedWorkDuration(
                              row.todayCheckedIn.checkInAt,
                              nowMs
                            )}
                          </span>
                        ) : row.todayCheckedOut ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">
                            <span className="w-2 h-2 rounded-full bg-brand-600" />
                            퇴근완료
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                            <span className="w-2 h-2 rounded-full bg-slate-300" />
                            미출역
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {row.referenceSiteName ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-slate-800">
                              {row.referenceSiteName}
                            </div>
                            {row.distanceToRefSiteMeters !== null && (
                              <div className="text-xs font-mono tabular-nums text-slate-500">
                                직선거리 {formatDistanceMeters(row.distanceToRefSiteMeters)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {row.location ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>
                                {formatRelativeElapsedKo(row.updatedMillis, nowMs)}
                              </span>
                              <span className="font-mono text-slate-400 font-normal">
                                ({formatTimeKst(row.location.updatedAt)})
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.location.dateKey} ·{' '}
                              {WORKER_LOCATION_SOURCE_LABEL[row.location.source]}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">위치 미수신</span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {row.location ? (
                          <div className="text-xs font-mono tabular-nums text-slate-600">
                            <div>
                              {row.location.latitude.toFixed(5)},{' '}
                              {row.location.longitude.toFixed(5)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              오차 ±{row.location.accuracyMeters}m
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {row.location ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleFocusWorker(row);
                            }}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-brand-50 hover:border-brand-200 text-xs font-semibold text-slate-700 hover:text-brand-800 inline-flex items-center gap-1 transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5 text-brand-700" />
                            위치 보기
                          </button>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
