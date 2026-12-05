import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  LogIn,
  LogOut as LogOutIcon,
  MapPin,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABEL,
  type AttendanceRecord,
  type GpsFix,
  type Site,
  type Worker,
} from '../../types/domain';
import {
  fetchRecentSiteAttendance,
  fetchTodayAttendance,
  recordCheckIn,
  recordCheckOut,
  upsertWorkerLocation,
} from '../../lib/firestoreService';
import {
  calculateDistanceMeters,
  formatDistanceMeters,
  formatElapsedWorkDuration,
  formatTimeKst,
  formatWorkDuration,
  getCachedGpsFix,
  getLocalDateKey,
  getSiteAllowedRadius,
  hasSiteCoordinates,
  requestCurrentGpsPosition,
} from '../../lib/geo';

interface SiteAttendanceSectionProps {
  worker: Worker;
  site: Site;
  onAttendanceChange?: (record: AttendanceRecord | null) => void;
}

export function SiteAttendanceSection({
  worker,
  site,
  onAttendanceChange,
}: SiteAttendanceSectionProps) {
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [recentRecords, setRecentRecords] = useState<AttendanceRecord[]>([]);
  const [loadingRecord, setLoadingRecord] = useState(true);
  const [showHistory, setShowHistory] = useState(false);

  const [gps, setGps] = useState<GpsFix | null>(() => getCachedGpsFix(20_000));
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const siteHasCoords = hasSiteCoordinates(site);
  const allowedRadius = getSiteAllowedRadius(site);
  const todayKey = getLocalDateKey();

  const distanceMeters =
    siteHasCoords && gps
      ? calculateDistanceMeters(gps.lat, gps.lng, site.latitude, site.longitude)
      : null;

  const isWithinRadius =
    distanceMeters !== null && distanceMeters <= allowedRadius;

  const loadAttendanceData = useCallback(async () => {
    setLoadingRecord(true);
    try {
      const [today, recent] = await Promise.all([
        fetchTodayAttendance(worker.id, site.id, todayKey),
        fetchRecentSiteAttendance(worker.id, site.id, 7),
      ]);
      setTodayRecord(today);
      setRecentRecords(recent);
      onAttendanceChange?.(today);
    } catch {
      // ErrorBoundary / service logs structured error
    } finally {
      setLoadingRecord(false);
    }
  }, [worker.id, site.id, todayKey, onAttendanceChange]);

  const refreshGps = useCallback(
    async (forceRefresh: boolean = false): Promise<GpsFix | null> => {
      if (!siteHasCoords) return null;
      if (!forceRefresh) {
        const cached = getCachedGpsFix(15_000);
        if (cached) {
          setGps(cached);
          setGpsError(null);
          return cached;
        }
      }
      setGpsLoading(true);
      setGpsError(null);
      try {
        const fix = await requestCurrentGpsPosition({
          maxAgeMs: forceRefresh ? 0 : 15_000,
          forceRefresh,
        });
        setGps(fix);
        return fix;
      } catch (err) {
        setGpsError(
          err instanceof Error ? err.message : 'GPS 위치를 가져오지 못했습니다.'
        );
        return null;
      } finally {
        setGpsLoading(false);
      }
    },
    [siteHasCoords]
  );

  useEffect(() => {
    void loadAttendanceData();
  }, [loadAttendanceData]);

  useEffect(() => {
    if (siteHasCoords) {
      void refreshGps(false);
    } else {
      setGps(null);
      setGpsError(null);
    }
  }, [site.id, siteHasCoords, refreshGps]);

  useEffect(() => {
    if (todayRecord?.status !== 'checked_in') return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [todayRecord?.status]);

  const handleCheckIn = async () => {
    setActionMessage(null);
    setSubmitting(true);
    try {
      const freshFix = await refreshGps(false);
      if (!freshFix) {
        setActionMessage({
          type: 'error',
          text: '현재 GPS 위치를 확인한 뒤 다시 출근 버튼을 눌러 주세요.',
        });
        return;
      }

      const result = await recordCheckIn({
        worker,
        site,
        gps: freshFix,
        dateKey: todayKey,
      });

      if (!result.ok) {
        setActionMessage({ type: 'error', text: result.message });
        return;
      }

      setTodayRecord(result.record);
      onAttendanceChange?.(result.record);
      void upsertWorkerLocation({
        worker,
        gps: freshFix,
        activeSiteId: site.id,
        activeSiteName: site.name,
        isWorking: true,
        source: 'check_in',
        dateKey: todayKey,
      }).catch(() => {});
      setRecentRecords((prev) => [
        result.record,
        ...prev.filter((item) => item.id !== result.record.id),
      ]);
      setActionMessage({
        type: 'success',
        text: `출근 기록이 완료되었습니다. (현장 거리 ${result.record.checkInDistanceMeters}m)`,
      });
    } catch {
      setActionMessage({
        type: 'error',
        text: '출근 기록 저장 중 오류가 발생했습니다. 반경 및 네트워크 상태를 확인해 주세요.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async () => {
    if (!todayRecord) return;
    setActionMessage(null);
    setSubmitting(true);
    try {
      const freshFix = await refreshGps(false);
      if (!freshFix) {
        setActionMessage({
          type: 'error',
          text: '현재 GPS 위치를 확인한 뒤 다시 퇴근 버튼을 눌러 주세요.',
        });
        return;
      }

      const result = await recordCheckOut({
        record: todayRecord,
        site,
        gps: freshFix,
      });

      if (!result.ok) {
        setActionMessage({ type: 'error', text: result.message });
        return;
      }

      setTodayRecord(result.record);
      onAttendanceChange?.(result.record);
      void upsertWorkerLocation({
        worker,
        gps: freshFix,
        activeSiteId: site.id,
        activeSiteName: site.name,
        isWorking: false,
        source: 'check_out',
        dateKey: todayKey,
      }).catch(() => {});
      setRecentRecords((prev) =>
        prev.map((item) => (item.id === result.record.id ? result.record : item))
      );
      setActionMessage({
        type: 'success',
        text: `퇴근 기록이 완료되었습니다. (현장 거리 ${result.record.checkOutDistanceMeters ?? 0}m)`,
      });
    } catch {
      setActionMessage({
        type: 'error',
        text: '퇴근 기록 저장 중 오류가 발생했습니다. 반경 및 네트워크 상태를 확인해 주세요.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
            <span>{todayKey}</span>
            <span aria-hidden="true">·</span>
            <span>허용 반경 {allowedRadius}m</span>
          </div>
          <h3 className="text-lg font-bold text-slate-900">GPS 출퇴근 기록</h3>
        </div>

        {siteHasCoords && (
          <button
            type="button"
            disabled={gpsLoading}
            onClick={() => void refreshGps(true)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-brand-50/60 hover:border-brand-200 text-xs font-semibold text-slate-700 hover:text-brand-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${gpsLoading ? 'animate-spin text-brand-700' : ''}`}
            />
            위치 새로고침
          </button>
        )}
      </div>

      {/* Site Missing Coordinates Guard */}
      {!siteHasCoords ? (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 text-sm text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
          <div className="space-y-1">
            <p className="font-semibold">현장 GPS 좌표가 등록되지 않았습니다</p>
            <p className="text-xs text-amber-800 leading-relaxed">
              관리자(PC)의 현장 관리에서 이 현장의 위도·경도를 입력하면 반경 {allowedRadius}m 이내 GPS 출퇴근 기록이 활성화됩니다.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Live GPS Status Bar */}
          <div
            className={`py-3.5 px-4 rounded-xl border space-y-1.5 transition-colors ${
              distanceMeters !== null
                ? isWithinRadius
                  ? 'bg-emerald-50/50 border-emerald-200/80'
                  : 'bg-amber-50/50 border-amber-200/80'
                : 'bg-slate-50 border-slate-200/80'
            }`}
          >
            {gpsLoading && !gps ? (
              <div className="flex items-center gap-2 text-sm text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-brand-700" />
                현재 GPS 위치를 확인하고 있습니다...
              </div>
            ) : gpsError ? (
              <div className="flex items-start gap-2 text-sm text-red-700">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{gpsError}</span>
              </div>
            ) : distanceMeters !== null ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-sm">
                  <Navigation
                    className={`w-4 h-4 shrink-0 ${
                      isWithinRadius ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  />
                  <span className="text-slate-700">
                    현장까지 거리{' '}
                    <strong
                      className={`font-mono tabular-nums ${
                        isWithinRadius ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {formatDistanceMeters(distanceMeters)}
                    </strong>
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      isWithinRadius ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {isWithinRadius
                      ? `반경 ${allowedRadius}m 이내 (가능)`
                      : `반경 ${allowedRadius}m 초과 (불가)`}
                  </span>
                </div>

                {gps && (
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    GPS 오차 ±{gps.accuracyMeters}m
                  </span>
                )}
              </div>
            ) : null}
          </div>

          {/* Today Attendance Timeline */}
          {loadingRecord ? (
            <div className="h-16 rounded-xl bg-slate-100 animate-pulse" />
          ) : (
            <dl className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200/80 bg-[#FAFBFD] py-3.5 text-center">
              <div className="px-2">
                <dt className="text-xs font-medium text-slate-500">출근 시각</dt>
                <dd className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                  {todayRecord ? formatTimeKst(todayRecord.checkInAt) : '미기록'}
                </dd>
              </div>
              <div className="px-2">
                <dt className="text-xs font-medium text-slate-500">퇴근 시각</dt>
                <dd className="mt-1 text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                  {todayRecord?.checkOutAt
                    ? formatTimeKst(todayRecord.checkOutAt)
                    : '—'}
                </dd>
              </div>
              <div className="px-2">
                <dt className="text-xs font-medium text-slate-500">근무 시간</dt>
                <dd className="mt-1 text-sm sm:text-base font-bold tabular-nums text-brand-800">
                  {todayRecord
                    ? todayRecord.status === 'checked_out'
                      ? formatWorkDuration(
                          todayRecord.checkInAt,
                          todayRecord.checkOutAt
                        )
                      : `근무중 (${formatElapsedWorkDuration(
                          todayRecord.checkInAt,
                          nowMs
                        )})`
                    : '—'}
                </dd>
              </div>
            </dl>
          )}

          {actionMessage && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-sm flex items-start gap-2.5 ${
                actionMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {actionMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              )}
              <span>{actionMessage.text}</span>
            </div>
          )}

          {/* Primary Check-In / Check-Out CTA */}
          {!loadingRecord && (
            <div>
              {!todayRecord ? (
                <button
                  type="button"
                  disabled={submitting || gpsLoading || !isWithinRadius}
                  onClick={() => void handleCheckIn()}
                  className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-brand-700 hover:bg-brand-800 active:scale-[0.99] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-base font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      GPS 위치 확인 및 출근 기록 중...
                    </>
                  ) : (
                    <>
                      <LogIn className="w-5 h-5" />
                      {isWithinRadius
                        ? '출근하기 (GPS 인증)'
                        : `반경 ${allowedRadius}m 이내 접근 시 출근 가능`}
                    </>
                  )}
                </button>
              ) : todayRecord.status === 'checked_in' ? (
                <button
                  type="button"
                  disabled={submitting || gpsLoading || !isWithinRadius}
                  onClick={() => void handleCheckOut()}
                  className="w-full min-h-[52px] px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-base font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      GPS 위치 확인 및 퇴근 기록 중...
                    </>
                  ) : (
                    <>
                      <LogOutIcon className="w-5 h-5" />
                      {isWithinRadius
                        ? '퇴근하기 (GPS 인증)'
                        : `반경 ${allowedRadius}m 이내 접근 시 퇴근 가능`}
                    </>
                  )}
                </button>
              ) : (
                <div className="min-h-[48px] px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  오늘 출퇴근 기록이 모두 완료되었습니다
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Recent 7-day History for this Site */}
      {recentRecords.length > 0 && (
        <div className="pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="w-full min-h-[40px] flex items-center justify-between text-xs sm:text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-slate-400" />
              최근 7일 이 현장 출퇴근 내역 ({recentRecords.length}건)
            </span>
            {showHistory ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showHistory && (
            <ul className="mt-3 divide-y divide-slate-100 text-xs sm:text-sm">
              {recentRecords.map((rec) => (
                <li
                  key={rec.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums font-semibold text-slate-800">
                        {rec.dateKey}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={
                          rec.status === 'checked_out'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {ATTENDANCE_STATUS_LABEL[rec.status]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      출근 {formatTimeKst(rec.checkInAt)} ({rec.checkInDistanceMeters}m)
                      {rec.checkOutAt
                        ? ` / 퇴근 ${formatTimeKst(rec.checkOutAt)} (${rec.checkOutDistanceMeters ?? 0}m)`
                        : ''}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                    {formatWorkDuration(rec.checkInAt, rec.checkOutAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {siteHasCoords && (
        <div className="text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
          <MapPin className="w-3 h-3 shrink-0" />
          현장 기준 좌표: {site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}
        </div>
      )}
    </section>
  );
}
