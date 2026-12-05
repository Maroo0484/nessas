import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABEL,
  SITE_STATUS_LABEL,
  type AttendanceRecord,
  type AttendanceStatus,
  type Site,
  type Team,
  type Worker,
} from '../../types/domain';
import { createManualAttendanceByAdmin } from '../../lib/firestoreService';
import { hasSiteCoordinates } from '../../lib/geo';

interface ManualAttendanceModalProps {
  records: AttendanceRecord[];
  sites: Site[];
  teams: Team[];
  workers: Worker[];
  initialDateKey: string;
  initialSiteId: string;
  initialTeamId: string;
  onRegistered: (info: {
    dateKey: string;
    siteName: string;
    createdCount: number;
    skippedCount: number;
  }) => void;
  onClose: () => void;
}

function buildKstDate(dateKey: string, hhmm: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const parsed = new Date(`${dateKey}T${hhmm}:00+09:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const SITE_STATUS_RANK: Record<Site['status'], number> = {
  active: 0,
  scheduled: 1,
  completed: 2,
};

export function ManualAttendanceModal({
  records,
  sites,
  teams,
  workers,
  initialDateKey,
  initialSiteId,
  initialTeamId,
  onRegistered,
  onClose,
}: ManualAttendanceModalProps) {
  const sortedSites = useMemo(() => {
    return [...sites].sort((a, b) => {
      const rankDiff = SITE_STATUS_RANK[a.status] - SITE_STATUS_RANK[b.status];
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name, 'ko');
    });
  }, [sites]);

  const defaultSiteId = useMemo(() => {
    if (initialSiteId && initialSiteId !== 'all') {
      if (sortedSites.some((s) => s.id === initialSiteId)) {
        return initialSiteId;
      }
    }
    return sortedSites[0]?.id ?? '';
  }, [initialSiteId, sortedSites]);

  const [dateKey, setDateKey] = useState<string>(initialDateKey);
  const [siteId, setSiteId] = useState<string>(defaultSiteId);
  const [status, setStatus] = useState<AttendanceStatus>('checked_out');
  const [checkInTime, setCheckInTime] = useState<string>('08:00');
  const [checkOutTime, setCheckOutTime] = useState<string>('18:00');
  const [workerTeamFilter, setWorkerTeamFilter] = useState<string>(
    initialTeamId || 'all'
  );
  const [workerSearch, setWorkerSearch] = useState<string>('');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<Set<string>>(
    () => new Set()
  );
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Workers already registered on the selected (siteId, dateKey)
  const alreadyRegisteredIds = useMemo(() => {
    const set = new Set<string>();
    if (!siteId || !dateKey) return set;
    for (const rec of records) {
      if (rec.siteId === siteId && rec.dateKey === dateKey) {
        set.add(rec.workerId);
      }
    }
    return set;
  }, [records, siteId, dateKey]);

  // Sorted & filtered worker list for selection
  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    return [...workers]
      .filter((w) => {
        if (workerTeamFilter !== 'all' && w.teamId !== workerTeamFilter) {
          return false;
        }
        if (!q) return true;
        return (
          w.name.toLowerCase().includes(q) ||
          w.teamName.toLowerCase().includes(q) ||
          w.phone.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.status !== b.status) {
          return a.status === 'active' ? -1 : 1;
        }
        const teamCmp = a.teamName.localeCompare(b.teamName, 'ko');
        if (teamCmp !== 0) return teamCmp;
        return a.name.localeCompare(b.name, 'ko');
      });
  }, [workers, workerTeamFilter, workerSearch]);

  // Effective selectable count excluding any already-registered worker IDs
  const effectiveSelectedWorkers = useMemo(() => {
    return workers.filter(
      (w) => selectedWorkerIds.has(w.id) && !alreadyRegisteredIds.has(w.id)
    );
  }, [workers, selectedWorkerIds, alreadyRegisteredIds]);

  const selectableVisibleWorkers = useMemo(() => {
    return filteredWorkers.filter((w) => !alreadyRegisteredIds.has(w.id));
  }, [filteredWorkers, alreadyRegisteredIds]);

  const toggleWorker = (workerId: string) => {
    if (alreadyRegisteredIds.has(workerId)) return;
    setError(null);
    setSelectedWorkerIds((prev) => {
      const next = new Set(prev);
      if (next.has(workerId)) {
        next.delete(workerId);
      } else {
        next.add(workerId);
      }
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setError(null);
    setSelectedWorkerIds((prev) => {
      const next = new Set(prev);
      for (const w of selectableVisibleWorkers) {
        next.add(w.id);
      }
      return next;
    });
  };

  const handleClearSelection = () => {
    setError(null);
    setSelectedWorkerIds(new Set());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      setError('출력 날짜를 올바르게 선택해 주세요.');
      return;
    }

    const selectedSite = sortedSites.find((s) => s.id === siteId);
    if (!selectedSite) {
      setError('현장을 선택해 주세요.');
      return;
    }

    if (effectiveSelectedWorkers.length === 0) {
      setError('등록할 작업자를 1명 이상 선택해 주세요.');
      return;
    }

    const checkInDate = buildKstDate(dateKey, checkInTime);
    if (!checkInDate) {
      setError('출근 시각을 올바르게 입력해 주세요.');
      return;
    }

    let checkOutDate: Date | null = null;
    if (status === 'checked_out') {
      checkOutDate = buildKstDate(dateKey, checkOutTime);
      if (!checkOutDate) {
        setError('퇴근 시각을 올바르게 입력해 주세요.');
        return;
      }
      if (checkOutDate.getTime() < checkInDate.getTime()) {
        setError('퇴근 시각은 출근 시각 이후로 입력해 주세요.');
        return;
      }
    }

    setSaving(true);
    try {
      const result = await createManualAttendanceByAdmin({
        workers: effectiveSelectedWorkers,
        site: selectedSite,
        dateKey,
        status,
        checkInDate,
        checkOutDate,
      });

      if (result.createdCount === 0 && result.skippedCount > 0) {
        setError(
          '선택한 작업자는 해당 날짜·현장에 이미 출력 기록이 등록되어 있습니다.'
        );
        return;
      }

      onRegistered({
        dateKey,
        siteName: selectedSite.name,
        createdCount: result.createdCount,
        skippedCount: result.skippedCount,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '출력 기록 등록 중 오류가 발생했습니다.'
      );
    } finally {
      setSaving(false);
    }
  };

  const selectedSiteObj = sortedSites.find((s) => s.id === siteId) ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="출력 직접 등록"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[92vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-violet-50 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">
                출력 직접 등록
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                GPS 출퇴근 미사용 현장이나 누락된 출력 인원을 사무실에서 직접 등록합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="닫기"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-5 space-y-5"
        >
          {/* Row 1: Date & Site */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="manual-att-date"
                className="block text-xs font-semibold text-slate-700"
              >
                출력 날짜
              </label>
              <input
                id="manual-att-date"
                type="date"
                required
                value={dateKey}
                onChange={(e) => {
                  setDateKey(e.target.value);
                  setError(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="manual-att-site"
                className="block text-xs font-semibold text-slate-700"
              >
                현장 선택
              </label>
              <select
                id="manual-att-site"
                required
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value);
                  setError(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-brand-700"
              >
                {sortedSites.length === 0 ? (
                  <option value="">등록된 현장이 없습니다</option>
                ) : (
                  sortedSites.map((s) => {
                    const statusSuffix =
                      s.status !== 'active'
                        ? ` [${SITE_STATUS_LABEL[s.status]}]`
                        : '';
                    const gpsSuffix = !hasSiteCoordinates(s)
                      ? ' (GPS 미등록)'
                      : '';
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {statusSuffix}
                        {gpsSuffix}
                      </option>
                    );
                  })
                )}
              </select>
              {selectedSiteObj && !hasSiteCoordinates(selectedSiteObj) && (
                <p className="text-[11px] text-slate-500">
                  GPS 좌표가 없는 현장도 사무실 직접 등록이 가능합니다.
                </p>
              )}
            </div>
          </div>

          {/* Row 2: Status & Times */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                등록 상태
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setStatus('checked_out');
                    setError(null);
                  }}
                  className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    status === 'checked_out'
                      ? 'bg-white text-violet-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ATTENDANCE_STATUS_LABEL.checked_out}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatus('checked_in');
                    setError(null);
                  }}
                  className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    status === 'checked_in'
                      ? 'bg-white text-amber-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ATTENDANCE_STATUS_LABEL.checked_in}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="manual-att-checkin"
                className="block text-xs font-semibold text-slate-700"
              >
                출근 시각
              </label>
              <input
                id="manual-att-checkin"
                type="time"
                required
                value={checkInTime}
                onChange={(e) => {
                  setCheckInTime(e.target.value);
                  setError(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:border-brand-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="manual-att-checkout"
                className="block text-xs font-semibold text-slate-700"
              >
                퇴근 시각
              </label>
              <input
                id="manual-att-checkout"
                type="time"
                required={status === 'checked_out'}
                disabled={status === 'checked_in'}
                value={checkOutTime}
                onChange={(e) => {
                  setCheckOutTime(e.target.value);
                  setError(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-400 font-mono text-sm text-slate-900 focus:outline-none focus:border-brand-700"
              />
            </div>
          </div>

          {/* Row 3: Multi-select Worker Picker */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                투입 작업자 선택 (복수 선택 가능)
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={selectableVisibleWorkers.length === 0}
                  onClick={handleSelectAllVisible}
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-medium"
                >
                  표시 인원 전체 선택
                </button>
                <button
                  type="button"
                  disabled={effectiveSelectedWorkers.length === 0}
                  onClick={handleClearSelection}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-500 font-medium"
                >
                  선택 해제
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <select
                aria-label="작업자 소속팀 필터"
                value={workerTeamFilter}
                onChange={(e) => setWorkerTeamFilter(e.target.value)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-700 sm:w-44"
              >
                <option value="all">전체 소속팀</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={workerSearch}
                  onChange={(e) => setWorkerSearch(e.target.value)}
                  placeholder="작업자 이름, 소속팀, 연락처 검색..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-brand-700"
                />
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/40">
              {workers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  등록된 작업자가 없습니다. 좌측 메뉴의 &lsquo;작업자 현황&rsquo;에서 작업자를 먼저 확인해 주세요.
                </div>
              ) : filteredWorkers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  검색 조건에 맞는 작업자가 없습니다.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 bg-white">
                  {filteredWorkers.map((worker) => {
                    const isAlready = alreadyRegisteredIds.has(worker.id);
                    const isChecked =
                      !isAlready && selectedWorkerIds.has(worker.id);

                    return (
                      <button
                        key={worker.id}
                        type="button"
                        disabled={isAlready}
                        onClick={() => toggleWorker(worker.id)}
                        className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                          isAlready
                            ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                            : isChecked
                              ? 'bg-violet-50/80 hover:bg-violet-50'
                              : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              isAlready
                                ? 'border-slate-300 bg-slate-200 text-slate-500'
                                : isChecked
                                  ? 'border-violet-600 bg-violet-600 text-white'
                                  : 'border-slate-300 bg-white'
                            }`}
                          >
                            {(isChecked || isAlready) && (
                              <Check className="w-3 h-3 stroke-[3]" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-sm font-semibold ${
                                  isAlready
                                    ? 'text-slate-400'
                                    : 'text-slate-900'
                                }`}
                              >
                                {worker.name}
                              </span>
                              <span className="text-xs text-slate-500">
                                {worker.teamName}
                              </span>
                              {worker.status !== 'active' && (
                                <span className="text-[11px] text-amber-700 font-medium">
                                  (비활성)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-mono tabular-nums text-slate-400 hidden sm:inline">
                            {worker.phone}
                          </span>
                          {isAlready && (
                            <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                              이미 등록됨
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                표시 {filteredWorkers.length}명 중 선택 가능{' '}
                {selectableVisibleWorkers.length}명
              </span>
              <span className="font-semibold text-violet-700 tabular-nums">
                선택된 인원: {effectiveSelectedWorkers.length}명
              </span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={
                saving ||
                sortedSites.length === 0 ||
                effectiveSelectedWorkers.length === 0
              }
              className="min-h-[42px] px-5 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  등록 중...
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  {effectiveSelectedWorkers.length > 0
                    ? `${effectiveSelectedWorkers.length}명 출력 등록`
                    : '출력 등록'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
