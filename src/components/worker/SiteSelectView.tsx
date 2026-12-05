import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  ChevronRight,
  Crosshair,
  Loader2,
  LogOut,
  MapPin,
  Megaphone,
  Monitor,
  Navigation,
  Search,
  X,
} from 'lucide-react';
import {
  SITE_STATUS_LABEL,
  type AttendanceRecord,
  type GpsFix,
  type Site,
  type SiteStatus,
  type Worker,
} from '../../types/domain';
import {
  calculateDistanceMeters,
  formatDistanceMeters,
  formatElapsedWorkDuration,
  formatWorkDuration,
  getSiteAllowedRadius,
  hasSiteCoordinates,
  type GpsPermissionState,
} from '../../lib/geo';
import { BrandMark } from '../BrandMark';

interface SiteSelectViewProps {
  worker: Worker;
  sites: Site[];
  sitesLoading: boolean;
  todayAttendanceBySite: Record<string, AttendanceRecord>;
  attendanceLoading: boolean;
  noticeCount: number;
  gpsPermission: GpsPermissionState;
  gpsTrackingEnabled: boolean;
  latestGpsFix: GpsFix | null;
  lastGpsReportedAt: number | null;
  gpsBusy: boolean;
  gpsStatusError: string | null;
  onEnableAlwaysAllowGps: () => Promise<void>;
  onToggleGpsTracking: () => void;
  onRefreshAndReportGps: () => Promise<void>;
  onOpenNotices: () => void;
  onSelectSite: (site: Site) => void;
  onLogout: () => void;
  onSwitchToAdmin: () => void;
}

type StatusFilter = 'all' | 'active' | 'scheduled';

const STATUS_TEXT_CLASS: Record<SiteStatus, string> = {
  active: 'text-emerald-700 font-semibold',
  scheduled: 'text-amber-700 font-semibold',
  completed: 'text-slate-500 font-medium',
};

export function SiteSelectView({
  worker,
  sites,
  sitesLoading,
  todayAttendanceBySite,
  attendanceLoading,
  noticeCount,
  gpsPermission,
  gpsTrackingEnabled,
  latestGpsFix,
  lastGpsReportedAt,
  gpsBusy,
  gpsStatusError,
  onEnableAlwaysAllowGps,
  onToggleGpsTracking,
  onRefreshAndReportGps,
  onOpenNotices,
  onSelectSite,
  onLogout,
  onSwitchToAdmin,
}: SiteSelectViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const workerGps = latestGpsFix;
  const hasActiveWorkingSite = useMemo(
    () =>
      Object.values(todayAttendanceBySite).some(
        (rec) => rec.status === 'checked_in'
      ),
    [todayAttendanceBySite]
  );

  useEffect(() => {
    if (!hasActiveWorkingSite) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [hasActiveWorkingSite]);

  const handleCheckNearby = async () => {
    if (gpsPermission === 'granted') {
      await onRefreshAndReportGps();
    } else {
      await onEnableAlwaysAllowGps();
    }
  };

  const counts = useMemo(() => {
    let active = 0;
    let scheduled = 0;
    for (const s of sites) {
      if (s.status === 'active') active += 1;
      if (s.status === 'scheduled') scheduled += 1;
    }
    return { all: sites.length, active, scheduled };
  }, [sites]);

  const enrichedSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = sites
      .filter((site) => {
        if (statusFilter !== 'all' && site.status !== statusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          site.name.toLowerCase().includes(q) ||
          (site.constructorName ?? '').toLowerCase().includes(q) ||
          (site.apartmentName ?? '').toLowerCase().includes(q) ||
          site.address.toLowerCase().includes(q) ||
          site.memo.toLowerCase().includes(q)
        );
      })
      .map((site) => {
        const dist =
          workerGps && hasSiteCoordinates(site)
            ? calculateDistanceMeters(
                workerGps.lat,
                workerGps.lng,
                site.latitude,
                site.longitude
              )
            : null;
        return {
          site,
          distanceMeters: dist,
          allowedRadius: getSiteAllowedRadius(site),
        };
      });

    if (workerGps) {
      list.sort((a, b) => {
        if (a.distanceMeters === null && b.distanceMeters === null) return 0;
        if (a.distanceMeters === null) return 1;
        if (b.distanceMeters === null) return -1;
        return a.distanceMeters - b.distanceMeters;
      });
    }

    return list;
  }, [sites, searchQuery, statusFilter, workerGps]);

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
      {/* Compact Sticky Top Bar (<= 56px) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <BrandMark variant="light" size="sm" compactNameOnMobile />
          <span className="text-slate-300" aria-hidden="true">
            /
          </span>
          <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">
            {worker.name} · {worker.teamName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenNotices}
            aria-label="공지사항 보기"
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-brand-50/70 hover:bg-brand-100/70 hover:border-brand-200 text-xs font-semibold text-brand-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Megaphone className="w-3.5 h-3.5 text-brand-700" />
            <span>공지</span>
            {noticeCount > 0 && (
              <span className="font-mono text-[11px] font-bold text-brand-700 tabular-nums">
                {noticeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[44px] px-2 text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">로그아웃</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                현장 선택
              </h1>
              <p className="text-sm text-slate-500">
                작업할 현장을 검색하거나 현재 GPS 위치로 가까운 현장을 찾아 선택해 주세요.
              </p>
            </div>

            <button
              type="button"
              disabled={gpsBusy}
              onClick={() => void handleCheckNearby()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-brand-50/60 hover:border-brand-200 text-xs sm:text-sm font-semibold text-slate-800 hover:text-brand-800 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              {gpsBusy ? (
                <Loader2 className="w-4 h-4 animate-spin text-brand-700" />
              ) : (
                <Crosshair className="w-4 h-4 text-brand-700" />
              )}
              {workerGps ? 'GPS 거리 다시 측정' : '내 위치 거리순 보기'}
            </button>
          </div>

          {/* GPS Permission Setup Prompt (shown only when not yet granted) */}
          {(gpsPermission === 'prompt' || gpsPermission === 'denied') && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs sm:text-sm transition-colors ${
                gpsPermission === 'denied'
                  ? 'bg-red-50/70 border-red-200 text-red-900'
                  : 'bg-brand-50/60 border-brand-200/80 text-slate-800'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {gpsPermission === 'denied' ? (
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                  ) : (
                    <Navigation className="w-4 h-4 mt-0.5 shrink-0 text-brand-700" />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-semibold text-xs sm:text-sm">
                      {gpsPermission === 'denied'
                        ? 'GPS 위치 권한이 차단되어 있습니다'
                        : 'GPS를 "항상 허용"으로 한 번만 설정해 두세요'}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-600 leading-relaxed">
                      {gpsPermission === 'denied'
                        ? '휴대폰 브라우저 주소창 자물쇠(또는 사이트 설정)에서 위치 권한을 "항상 허용"으로 변경한 뒤 다시 확인해 주세요.'
                        : '권한 팝업에서 "항상 허용" 또는 "앱 사용 중 허용"을 선택하면 출근마다 다시 묻지 않습니다.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={() => void onEnableAlwaysAllowGps()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-brand-700 hover:bg-brand-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  {gpsBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" />
                  )}
                  {gpsPermission === 'denied' ? '권한 다시 확인' : 'GPS 항상 허용 설정'}
                </button>
              </div>
              {gpsStatusError && (
                <p className="mt-2 pt-2 border-t border-black/5 text-xs text-red-700">
                  {gpsStatusError}
                </p>
              )}
            </div>
          )}

          {gpsPermission === 'granted' && gpsStatusError && (
            <p className="text-xs sm:text-sm text-red-700">{gpsStatusError}</p>
          )}

          {/* Search Input */}
          <div className="relative">
            <Search
              className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="현장명, 건설사, 아파트명, 주소 또는 메모로 검색..."
              aria-label="현장 검색"
              className="w-full min-h-[50px] pl-11 pr-11 py-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="검색어 지우기"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Interactive Status Filter Controls */}
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
              {(
                [
                  { id: 'all', label: '전체', count: counts.all },
                  { id: 'active', label: '진행중', count: counts.active },
                  { id: 'scheduled', label: '예정', count: counts.scheduled },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 tabular-nums ${
                    statusFilter === item.id
                      ? 'bg-white text-brand-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label} {item.count}
                </button>
              ))}
            </div>

            <span className="text-xs sm:text-sm text-slate-500 tabular-nums">
              {workerGps ? '가까운 순 · ' : ''}검색 결과 {enrichedSites.length}개 현장
            </span>
          </div>
        </div>

        {/* Site List (Single-column vertical stack) */}
        {sitesLoading ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-24 rounded-2xl bg-white border border-slate-200 p-4 animate-pulse space-y-2.5"
              >
                <div className="h-5 w-1/2 bg-slate-200 rounded" />
                <div className="h-4 w-3/4 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : sites.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <Building2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                등록된 현장이 아직 없습니다
              </h2>
              <p className="text-sm text-slate-500">
                관리자(PC)에서 현장을 생성하면 이곳에 실시간으로 표시됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Monitor className="w-4 h-4" />
              관리자(PC)에서 현장 등록하기
            </button>
          </div>
        ) : enrichedSites.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
            <p className="text-base font-semibold text-slate-900">
              검색 조건에 맞는 현장이 없습니다
            </p>
            <p className="text-sm text-slate-500">
              다른 현장명이나 주소 키워드로 검색해 보세요.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              검색 조건 초기화
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {enrichedSites.map(({ site, distanceMeters, allowedRadius }) => {
              const within =
                distanceMeters !== null && distanceMeters <= allowedRadius;
              const siteSubtitle = [site.constructorName, site.apartmentName]
                .filter((v) => Boolean(v && v.trim()))
                .join(' · ');
              const todayAttendance = todayAttendanceBySite[site.id] ?? null;
              const showAttendanceStatus =
                site.status === 'active' || todayAttendance !== null;

              return (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => onSelectSite(site)}
                  className="w-full text-left bg-white hover:bg-brand-50/35 active:scale-[0.99] border border-slate-200/90 hover:border-brand-200 rounded-2xl px-4 py-4 sm:px-5 sm:py-4 min-h-[82px] flex items-center justify-between gap-4 transition-all group shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className={STATUS_TEXT_CLASS[site.status]}>
                        {SITE_STATUS_LABEL[site.status]}
                      </span>
                      {distanceMeters !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono tabular-nums font-semibold ${
                              within ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {formatDistanceMeters(distanceMeters)}
                            {within ? ' (출퇴근 가능)' : ''}
                          </span>
                        </>
                      )}
                      {site.address && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate inline-flex items-center gap-1 max-w-full">
                            <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{site.address}</span>
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate group-hover:text-brand-800 transition-colors">
                        {site.name}
                      </h2>
                      {showAttendanceStatus && (
                        attendanceLoading && !todayAttendance ? (
                          <span className="text-xs text-slate-400 whitespace-nowrap">
                            출역 확인중...
                          </span>
                        ) : todayAttendance?.status === 'checked_in' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap tabular-nums">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0"
                              aria-hidden="true"
                            />
                            근무중 ·{' '}
                            {formatElapsedWorkDuration(
                              todayAttendance.checkInAt,
                              nowMs
                            )}
                          </span>
                        ) : todayAttendance?.status === 'checked_out' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 whitespace-nowrap tabular-nums">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-brand-600 shrink-0"
                              aria-hidden="true"
                            />
                            퇴근완료 ·{' '}
                            {formatWorkDuration(
                              todayAttendance.checkInAt,
                              todayAttendance.checkOutAt
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 whitespace-nowrap">
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0"
                              aria-hidden="true"
                            />
                            미출역
                          </span>
                        )
                      )}
                    </div>

                    {siteSubtitle && (
                      <p className="text-xs sm:text-sm font-medium text-slate-500 truncate">
                        {siteSubtitle}
                      </p>
                    )}

                    {site.memo && (
                      <p className="text-xs sm:text-sm text-slate-500 line-clamp-1">
                        {site.memo}
                      </p>
                    )}
                  </div>

                  <div className="w-10 h-10 rounded-xl bg-slate-100 group-hover:bg-brand-700 text-slate-500 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                    <ChevronRight className="w-5 h-5" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <footer className="px-4 sm:px-6 py-4 border-t border-slate-200/80 bg-white mt-auto pb-safe">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate">
            로그인 계정: {worker.name} ({worker.phone})
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {gpsPermission === 'granted' && (
              <button
                type="button"
                onClick={onToggleGpsTracking}
                className="min-h-[36px] px-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-[11px] font-medium whitespace-nowrap transition-colors"
              >
                {gpsTrackingEnabled ? '위치공유 중지' : '위치공유 켜기'}
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="min-h-[36px] px-2.5 rounded-lg text-slate-600 hover:text-brand-800 hover:bg-brand-50 font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Monitor className="w-3.5 h-3.5" />
              관리자(PC)
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
