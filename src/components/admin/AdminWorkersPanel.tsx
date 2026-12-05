import React, { useEffect, useMemo, useState } from 'react';
import { HardHat, MapPin, Search, Trash2 } from 'lucide-react';
import {
  WORKER_LOCATION_SOURCE_LABEL,
  type AttendanceRecord,
  type Site,
  type Team,
  type Worker,
  type WorkerLocation,
} from '../../types/domain';
import {
  deleteWorkerByAdmin,
  updateWorkerByAdmin,
} from '../../lib/firestoreService';
import {
  calculateDistanceMeters,
  formatDistanceMeters,
  formatElapsedWorkDuration,
  formatRelativeElapsedKo,
  formatTimeKst,
  getLocalDateKey,
  getSiteAllowedRadius,
  hasSiteCoordinates,
} from '../../lib/geo';

interface AdminWorkersPanelProps {
  workers: Worker[];
  teams: Team[];
  sites: Site[];
  attendance: AttendanceRecord[];
  workerLocations: WorkerLocation[];
  loading: boolean;
}

type WorkerAttendanceFilter = 'all' | 'working';

function formatDate(ts: Worker['createdAt']): string {
  if (!ts) return '방금 전';
  const d = ts.toDate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AdminWorkersPanel({
  workers,
  teams,
  sites,
  attendance,
  workerLocations,
  loading,
}: AdminWorkersPanelProps) {
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] =
    useState<WorkerAttendanceFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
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

  const locationByWorker = useMemo(() => {
    const record: Record<string, WorkerLocation> = {};
    for (const loc of workerLocations) {
      record[loc.workerId] = loc;
    }
    return record;
  }, [workerLocations]);

  const enrichedWorkers = useMemo(() => {
    return workers.map((worker) => {
      const todayCheckedIn =
        todayAttendanceByWorker.checkedInMap[worker.id] ?? null;
      const todayCheckedOut =
        todayAttendanceByWorker.checkedOutMap[worker.id] ?? null;
      const isWorkingNow = Boolean(todayCheckedIn);
      const location = locationByWorker[worker.id] ?? null;

      let refSite: Site | null = null;
      let refSiteLabel = '';
      if (todayCheckedIn) {
        refSite = sitesById[todayCheckedIn.siteId] ?? null;
        refSiteLabel = todayCheckedIn.siteName;
      } else if (todayCheckedOut) {
        refSite = sitesById[todayCheckedOut.siteId] ?? null;
        refSiteLabel = todayCheckedOut.siteName;
      } else if (location?.activeSiteId && sitesById[location.activeSiteId]) {
        refSite = sitesById[location.activeSiteId];
        refSiteLabel = refSite.name;
      } else if (location?.activeSiteName) {
        refSiteLabel = location.activeSiteName;
      }

      let distanceMeters: number | null = null;
      let withinAllowedRadius: boolean | null = null;

      if (location) {
        if (refSite && hasSiteCoordinates(refSite)) {
          distanceMeters = calculateDistanceMeters(
            location.latitude,
            location.longitude,
            refSite.latitude,
            refSite.longitude
          );
          withinAllowedRadius = distanceMeters <= getSiteAllowedRadius(refSite);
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
            distanceMeters = nearestDist;
            refSiteLabel = `${nearestSite.name} (최근접)`;
            withinAllowedRadius =
              nearestDist <= getSiteAllowedRadius(nearestSite);
          }
        }
      }

      return {
        worker,
        todayCheckedIn,
        todayCheckedOut,
        isWorkingNow,
        location,
        refSiteLabel,
        distanceMeters,
        withinAllowedRadius,
        updatedMillis: location?.updatedAt
          ? location.updatedAt.toMillis()
          : null,
      };
    });
  }, [
    workers,
    todayAttendanceByWorker,
    locationByWorker,
    sitesById,
    activeSitesWithCoords,
  ]);

  const workingCount = useMemo(
    () =>
      enrichedWorkers.filter(
        (item) =>
          item.isWorkingNow &&
          (teamFilter === 'all' || item.worker.teamId === teamFilter)
      ).length,
    [enrichedWorkers, teamFilter]
  );

  const gpsAllowedCount = useMemo(
    () =>
      enrichedWorkers.filter(
        (item) =>
          item.location !== null &&
          (teamFilter === 'all' || item.worker.teamId === teamFilter)
      ).length,
    [enrichedWorkers, teamFilter]
  );

  const totalForTeamCount = useMemo(
    () =>
      enrichedWorkers.filter(
        (item) => teamFilter === 'all' || item.worker.teamId === teamFilter
      ).length,
    [enrichedWorkers, teamFilter]
  );

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedWorkers.filter((item) => {
      if (teamFilter !== 'all' && item.worker.teamId !== teamFilter) {
        return false;
      }
      if (attendanceFilter === 'working' && !item.isWorkingNow) {
        return false;
      }
      if (!q) return true;
      return (
        item.worker.name.toLowerCase().includes(q) ||
        item.worker.phone.includes(q) ||
        item.worker.phoneNormalized.includes(q) ||
        item.worker.teamName.toLowerCase().includes(q) ||
        item.refSiteLabel.toLowerCase().includes(q)
      );
    });
  }, [enrichedWorkers, search, teamFilter, attendanceFilter]);

  const handleTeamChange = async (worker: Worker, nextTeamId: string) => {
    const nextTeam = teams.find((t) => t.id === nextTeamId);
    if (!nextTeam) return;
    setBusyId(worker.id);
    try {
      await updateWorkerByAdmin(worker.id, {
        teamId: nextTeam.id,
        teamName: nextTeam.name,
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (worker: Worker) => {
    setBusyId(worker.id);
    try {
      await updateWorkerByAdmin(worker.id, {
        status: worker.status === 'active' ? 'inactive' : 'active',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (workerId: string) => {
    setBusyId(workerId);
    try {
      await deleteWorkerByAdmin(workerId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 flex-wrap">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름, 연락처, 소속팀, 현장명 검색..."
              className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700"
            />
          </div>

          <select
            aria-label="소속팀 필터"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700 focus:outline-none focus:border-brand-700"
          >
            <option value="all">전체 소속팀</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setAttendanceFilter('all')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                attendanceFilter === 'all'
                  ? 'bg-white text-brand-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              전체 인원 {totalForTeamCount}명
            </button>
            <button
              type="button"
              onClick={() => setAttendanceFilter('working')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums inline-flex items-center gap-1.5 ${
                attendanceFilter === 'working'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"
                aria-hidden="true"
              />
              현재 출역중 {workingCount}명
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs sm:text-sm text-slate-500 tabular-nums whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            GPS 허용 {gpsAllowedCount}명
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>표시 {filteredWorkers.length}명</span>
        </div>
      </div>

      {/* Workers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : workers.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <HardHat className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                가입된 작업자가 아직 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                작업자가 모바일 화면에서 회원가입을 완료하면 이곳에서 소속팀과 계정 상태를 관리할 수 있습니다.
              </p>
            </div>
          </div>
        ) : filteredWorkers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {attendanceFilter === 'working'
              ? '현재 출역(근무) 중인 작업자가 없습니다.'
              : '검색 조건에 맞는 작업자가 없습니다.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">이름 / 연락처</th>
                  <th className="py-3 px-4 whitespace-nowrap">소속팀</th>
                  <th className="py-3 px-4 whitespace-nowrap">출역 상태</th>
                  <th className="py-3 px-4 whitespace-nowrap">
                    GPS 허용 · 최종 확인 위치
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">계정 상태</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">가입일</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredWorkers.map((item) => {
                  const {
                    worker,
                    todayCheckedIn,
                    todayCheckedOut,
                    location,
                    refSiteLabel,
                    distanceMeters,
                    withinAllowedRadius,
                    updatedMillis,
                  } = item;
                  const isBusy = busyId === worker.id;
                  const teamExists = teams.some((t) => t.id === worker.teamId);
                  const isTodayGps = location?.dateKey === todayKey;

                  return (
                    <tr
                      key={worker.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {worker.name}
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500">
                          {worker.phone}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {teams.length > 0 ? (
                          <select
                            aria-label={`${worker.name} 소속팀 변경`}
                            value={teamExists ? worker.teamId : ''}
                            disabled={isBusy}
                            onChange={(e) =>
                              handleTeamChange(worker, e.target.value)
                            }
                            className="text-xs font-medium bg-transparent border border-slate-200 rounded-md px-2 py-1 text-slate-800 focus:outline-none focus:border-brand-700"
                          >
                            {!teamExists && (
                              <option value="">{worker.teamName} (삭제됨)</option>
                            )}
                            {teams.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-600">{worker.teamName}</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {todayCheckedIn ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 tabular-nums">
                              <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                              근무중 ·{' '}
                              {formatElapsedWorkDuration(
                                todayCheckedIn.checkInAt,
                                nowMs
                              )}
                            </span>
                            <div className="text-xs text-slate-600 max-w-[180px] truncate">
                              {todayCheckedIn.siteName}
                            </div>
                          </div>
                        ) : todayCheckedOut ? (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                                todayCheckedOut.checkOutByAdmin
                                  ? 'text-violet-700'
                                  : 'text-brand-700'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  todayCheckedOut.checkOutByAdmin
                                    ? 'bg-violet-600'
                                    : 'bg-brand-600'
                                }`}
                              />
                              {todayCheckedOut.checkOutByAdmin
                                ? '퇴근완료 (사무실)'
                                : '퇴근완료'}
                            </span>
                            <div className="text-xs text-slate-500 max-w-[180px] truncate">
                              {todayCheckedOut.siteName}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                            <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                            미출역
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {location ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  isTodayGps ? 'bg-emerald-600' : 'bg-brand-600'
                                }`}
                                aria-hidden="true"
                              />
                              <span
                                className={`font-semibold ${
                                  isTodayGps ? 'text-emerald-700' : 'text-brand-700'
                                }`}
                              >
                                {isTodayGps ? 'GPS 항상 허용됨' : 'GPS 허용됨'}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-500 tabular-nums">
                                {formatRelativeElapsedKo(updatedMillis, nowMs)} (
                                {formatTimeKst(location.updatedAt)})
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-xs">
                              <MapPin
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  withinAllowedRadius === true
                                    ? 'text-emerald-600'
                                    : withinAllowedRadius === false
                                      ? 'text-amber-600'
                                      : 'text-slate-400'
                                }`}
                              />
                              {distanceMeters !== null ? (
                                <span className="font-semibold text-slate-900 tabular-nums">
                                  현장에서{' '}
                                  <span
                                    className={
                                      withinAllowedRadius
                                        ? 'text-emerald-700 font-mono'
                                        : 'text-amber-700 font-mono'
                                    }
                                  >
                                    {formatDistanceMeters(distanceMeters)}
                                  </span>
                                  {refSiteLabel ? (
                                    <span className="font-normal text-slate-500 ml-1">
                                      ({refSiteLabel})
                                    </span>
                                  ) : null}
                                </span>
                              ) : (
                                <span className="text-slate-600 font-mono tabular-nums">
                                  {location.latitude.toFixed(4)},{' '}
                                  {location.longitude.toFixed(4)}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-400">
                                · {WORKER_LOCATION_SOURCE_LABEL[location.source]}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                            <span
                              className="w-2 h-2 rounded-full bg-slate-300 shrink-0"
                              aria-hidden="true"
                            />
                            GPS 미허용 (위치 미수신)
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleStatus(worker)}
                          className={`text-xs font-semibold underline-offset-4 hover:underline disabled:opacity-50 ${
                            worker.status === 'active'
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {worker.status === 'active' ? '정상 이용' : '이용 정지'}
                        </button>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatDate(worker.createdAt)}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === worker.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">
                              삭제할까요?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(worker.id)}
                              className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                            >
                              삭제
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-medium"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(worker.id)}
                            aria-label={`${worker.name} 삭제`}
                            className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
