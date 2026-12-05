import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABEL,
  type AttendanceRecord,
  type AttendanceStatus,
  type Site,
  type Team,
  type Worker,
} from '../../types/domain';
import {
  deleteAttendanceByAdmin,
  updateAttendanceStatusByAdmin,
} from '../../lib/firestoreService';
import {
  formatTimeKst,
  formatWorkDuration,
  getLocalDateKey,
} from '../../lib/geo';
import { formatKrw } from '../../lib/validation';
import { DailyAttendanceReportModal } from './DailyAttendanceReportModal';
import { ManualAttendanceModal } from './ManualAttendanceModal';
import { TeamMonthlyAttendanceModal } from './TeamMonthlyAttendanceModal';

interface AdminAttendancePanelProps {
  records: AttendanceRecord[];
  sites: Site[];
  teams: Team[];
  workers: Worker[];
  loading: boolean;
}

interface DayAttendanceSummary {
  dateKey: string;
  workerCount: number;
  recordCount: number;
  checkedInCount: number;
  checkedOutCount: number;
}

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;

function escapeCsv(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function formatMonthKey(year: number, monthZeroBased: number): string {
  return `${year}-${String(monthZeroBased + 1).padStart(2, '0')}`;
}

function formatDayKey(year: number, monthZeroBased: number, day: number): string {
  return `${formatMonthKey(year, monthZeroBased)}-${String(day).padStart(2, '0')}`;
}

function getMonthRange(year: number, monthZeroBased: number): {
  start: string;
  end: string;
} {
  const lastDay = new Date(year, monthZeroBased + 1, 0).getDate();
  return {
    start: formatDayKey(year, monthZeroBased, 1),
    end: formatDayKey(year, monthZeroBased, lastDay),
  };
}

function extractKstTimeInput(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '18';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  return `${hour}:${minute}`;
}

function buildKstDate(dateKey: string, hhmm: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const parsed = new Date(`${dateKey}T${hhmm}:00+09:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getDefaultCheckOutDate(
  record: AttendanceRecord,
  todayKey: string
): Date | null {
  if (record.dateKey === todayKey) {
    return null; // Use live serverTimestamp() for today's records
  }
  const sixPm = buildKstDate(record.dateKey, '18:00');
  const checkInMs = record.checkInAt ? record.checkInAt.toMillis() : null;
  if (sixPm && (!checkInMs || sixPm.getTime() >= checkInMs)) {
    return sixPm;
  }
  if (checkInMs) {
    return new Date(checkInMs + 60 * 60 * 1000);
  }
  return new Date();
}

export function AdminAttendancePanel({
  records,
  sites,
  teams,
  workers,
  loading,
}: AdminAttendancePanelProps) {
  const todayKey = getLocalDateKey();
  const initialDate = new Date();
  const initialMonthRange = getMonthRange(
    initialDate.getFullYear(),
    initialDate.getMonth()
  );

  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth());
  // Period range filter: startDate ~ endDate (YYYY-MM-DD or '')
  const [startDate, setStartDate] = useState<string>(initialMonthRange.start);
  const [endDate, setEndDate] = useState<string>(initialMonthRange.end);
  const [siteFilter, setSiteFilter] = useState<string>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [search, setSearch] = useState<string>('');
  const [calendarExpanded, setCalendarExpanded] = useState<boolean>(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState<boolean>(false);
  const [dailyReportOpen, setDailyReportOpen] = useState<boolean>(false);
  const [monthlyReportOpen, setMonthlyReportOpen] = useState<boolean>(false);

  // Status / checkout time edit modal state
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const [editStatus, setEditStatus] = useState<AttendanceStatus>('checked_in');
  const [editCheckOutTime, setEditCheckOutTime] = useState<string>('18:00');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState<boolean>(false);

  const activeMonthKey = formatMonthKey(viewYear, viewMonth);
  const viewedMonthRange = useMemo(
    () => getMonthRange(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  // Quick lookup for each site's 일일단가
  const siteRateMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const s of sites) {
      map.set(s.id, typeof s.dailyRate === 'number' ? s.dailyRate : null);
    }
    return map;
  }, [sites]);

  // Records filtered by site, team, status, and search (used to populate calendar daily counts)
  const scopedRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (siteFilter !== 'all' && rec.siteId !== siteFilter) return false;
      if (teamFilter !== 'all' && rec.teamId !== teamFilter) return false;
      if (statusFilter !== 'all' && rec.status !== statusFilter) return false;
      if (!q) return true;
      return (
        rec.workerName.toLowerCase().includes(q) ||
        rec.siteName.toLowerCase().includes(q) ||
        rec.teamName.toLowerCase().includes(q)
      );
    });
  }, [records, siteFilter, teamFilter, statusFilter, search]);

  // Daily headcount summary keyed by YYYY-MM-DD
  const dailySummaryMap = useMemo(() => {
    const workerSets = new Map<string, Set<string>>();
    const map = new Map<string, DayAttendanceSummary>();

    for (const rec of scopedRecords) {
      let summary = map.get(rec.dateKey);
      let workers = workerSets.get(rec.dateKey);
      if (!summary || !workers) {
        workers = new Set<string>();
        summary = {
          dateKey: rec.dateKey,
          workerCount: 0,
          recordCount: 0,
          checkedInCount: 0,
          checkedOutCount: 0,
        };
        workerSets.set(rec.dateKey, workers);
        map.set(rec.dateKey, summary);
      }
      workers.add(rec.workerId);
      summary.workerCount = workers.size;
      summary.recordCount += 1;
      if (rec.status === 'checked_out') {
        summary.checkedOutCount += 1;
      } else {
        summary.checkedInCount += 1;
      }
    }

    return map;
  }, [scopedRecords]);

  // Monthly aggregate stats for the currently viewed calendar month
  const monthStats = useMemo(() => {
    let totalWorkerDays = 0;
    let activeDays = 0;

    for (const [dateKey, summary] of dailySummaryMap.entries()) {
      if (!dateKey.startsWith(activeMonthKey)) continue;
      totalWorkerDays += summary.workerCount;
      activeDays += 1;
    }

    return {
      totalWorkerDays,
      activeDays,
      avgPerActiveDay:
        activeDays > 0 ? (totalWorkerDays / activeDays).toFixed(1) : '0',
    };
  }, [dailySummaryMap, activeMonthKey]);

  // Build calendar grid cells for viewYear / viewMonth
  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

    const cells: Array<{
      key: string;
      day: number | null;
      dateKey: string | null;
      weekday: number;
    }> = [];

    for (let idx = 0; idx < totalCells; idx += 1) {
      const dayNumber = idx - firstWeekday + 1;
      const weekday = idx % 7;
      if (dayNumber < 1 || dayNumber > daysInMonth) {
        cells.push({
          key: `empty-${idx}`,
          day: null,
          dateKey: null,
          weekday,
        });
      } else {
        const dk = formatDayKey(viewYear, viewMonth, dayNumber);
        cells.push({
          key: dk,
          day: dayNumber,
          dateKey: dk,
          weekday,
        });
      }
    }

    return cells;
  }, [viewYear, viewMonth]);

  // Final records shown in the table (scoped + startDate ~ endDate range)
  const filteredRecords = useMemo(() => {
    return scopedRecords.filter((rec) => {
      if (startDate && rec.dateKey < startDate) return false;
      if (endDate && rec.dateKey > endDate) return false;
      return true;
    });
  }, [scopedRecords, startDate, endDate]);

  const filteredUniqueWorkers = useMemo(() => {
    return new Set(filteredRecords.map((r) => r.workerId)).size;
  }, [filteredRecords]);

  // Total daily-rate amount across filtered records
  const filteredTotalAmount = useMemo(() => {
    let total = 0;
    let ratedCount = 0;
    for (const rec of filteredRecords) {
      const rate = siteRateMap.get(rec.siteId);
      if (typeof rate === 'number' && rate > 0) {
        total += rate;
        ratedCount += 1;
      }
    }
    return { total, ratedCount };
  }, [filteredRecords, siteRateMap]);

  const checkedInCount = filteredRecords.filter((r) => r.status === 'checked_in').length;
  const checkedOutCount = filteredRecords.filter((r) => r.status === 'checked_out').length;
  const adminCreatedCount = filteredRecords.filter((r) => r.createdByAdmin).length;
  const adminCheckedOutCount = filteredRecords.filter(
    (r) => r.status === 'checked_out' && r.checkOutByAdmin
  ).length;

  const isWholeViewedMonthSelected =
    startDate === viewedMonthRange.start && endDate === viewedMonthRange.end;
  const isTodaySelected = startDate === todayKey && endDate === todayKey;
  const isAllDatesSelected = !startDate && !endDate;

  const handlePrevMonth = () => {
    const prevDate = new Date(viewYear, viewMonth - 1, 1);
    const nextYear = prevDate.getFullYear();
    const nextMonth = prevDate.getMonth();
    const wasWholeMonth = isWholeViewedMonthSelected;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    if (wasWholeMonth) {
      const range = getMonthRange(nextYear, nextMonth);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const handleNextMonth = () => {
    const nextDate = new Date(viewYear, viewMonth + 1, 1);
    const nextYear = nextDate.getFullYear();
    const nextMonth = nextDate.getMonth();
    const wasWholeMonth = isWholeViewedMonthSelected;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
    if (wasWholeMonth) {
      const range = getMonthRange(nextYear, nextMonth);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const handleJumpToToday = () => {
    const now = new Date();
    const tk = getLocalDateKey(now);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setStartDate(tk);
    setEndDate(tk);
  };

  const handleSelectCurrentMonth = () => {
    setStartDate(viewedMonthRange.start);
    setEndDate(viewedMonthRange.end);
  };

  const handleSelectAllDates = () => {
    setStartDate('');
    setEndDate('');
  };

  const handleStartDateChange = (value: string) => {
    setStartDate(value);
    if (value && endDate && value > endDate) {
      setEndDate(value);
    }
    if (value.length === 10) {
      const [y, m] = value.split('-').map(Number);
      if (!Number.isNaN(y) && !Number.isNaN(m)) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
    }
  };

  const handleEndDateChange = (value: string) => {
    setEndDate(value);
    if (value && startDate && value < startDate) {
      setStartDate(value);
    }
    if (value.length === 10 && !startDate) {
      const [y, m] = value.split('-').map(Number);
      if (!Number.isNaN(y) && !Number.isNaN(m)) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
    }
  };

  const handleClickCalendarDay = (dateKey: string) => {
    if (startDate === dateKey && endDate === dateKey) {
      setStartDate(viewedMonthRange.start);
      setEndDate(viewedMonthRange.end);
    } else {
      setStartDate(dateKey);
      setEndDate(dateKey);
    }
  };

  const handleExportCsv = () => {
    const header = [
      '날짜',
      '작업자',
      '소속팀',
      '현장명',
      '일일단가(원)',
      '상태',
      '출근시각',
      '출근거리(m)',
      '퇴근시각',
      '퇴근거리(m)',
      '근무시간',
      '허용반경(m)',
    ];

    const rows = filteredRecords.map((r) => {
      const rate = siteRateMap.get(r.siteId);
      return [
        r.dateKey,
        r.workerName,
        r.teamName,
        r.siteName,
        typeof rate === 'number' ? String(rate) : '',
        r.status === 'checked_out' && r.checkOutByAdmin
          ? '퇴근완료(사무실)'
          : r.createdByAdmin
            ? `${ATTENDANCE_STATUS_LABEL[r.status]}(사무실)`
            : ATTENDANCE_STATUS_LABEL[r.status],
        formatTimeKst(r.checkInAt),
        r.createdByAdmin ? '사무실등록' : String(r.checkInDistanceMeters),
        r.checkOutAt ? formatTimeKst(r.checkOutAt) : '',
        r.status === 'checked_out' && r.checkOutByAdmin
          ? '사무실처리'
          : r.checkOutDistanceMeters !== null
            ? String(r.checkOutDistanceMeters)
            : '',
        formatWorkDuration(r.checkInAt, r.checkOutAt),
        String(r.allowedRadiusMeters),
      ];
    });

    const csvContent =
      '\uFEFF' +
      [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const rangeTag =
      startDate && endDate
        ? startDate === endDate
          ? startDate
          : `${startDate}_${endDate}`
        : startDate
          ? `from_${startDate}`
          : endDate
            ? `to_${endDate}`
            : 'all';
    link.download = `nessfnc_attendance_${rangeTag}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleInlineStatusChange = async (
    record: AttendanceRecord,
    nextStatus: AttendanceStatus
  ) => {
    if (record.status === nextStatus) return;
    setActionError(null);
    setBusyId(record.id);
    try {
      const checkOutDate =
        nextStatus === 'checked_out'
          ? getDefaultCheckOutDate(record, todayKey)
          : null;
      await updateAttendanceStatusByAdmin({
        record,
        status: nextStatus,
        checkOutDate,
      });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : '출퇴근 상태 변경 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const openEditModal = (record: AttendanceRecord) => {
    setEditingRecord(record);
    setEditStatus(record.status);
    setEditError(null);
    if (record.checkOutAt) {
      setEditCheckOutTime(extractKstTimeInput(record.checkOutAt.toDate()));
    } else if (record.dateKey === todayKey) {
      setEditCheckOutTime(extractKstTimeInput(new Date()));
    } else {
      const fallbackDate = getDefaultCheckOutDate(record, todayKey) ?? new Date();
      setEditCheckOutTime(extractKstTimeInput(fallbackDate));
    }
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord || editSaving) return;
    setEditError(null);

    let checkOutDate: Date | null = null;
    if (editStatus === 'checked_out') {
      const parsed = buildKstDate(editingRecord.dateKey, editCheckOutTime);
      if (!parsed) {
        setEditError('올바른 퇴근 시각을 입력해 주세요.');
        return;
      }
      if (
        editingRecord.checkInAt &&
        parsed.getTime() < editingRecord.checkInAt.toMillis()
      ) {
        setEditError('퇴근 시각은 출근 시각보다 빠를 수 없습니다.');
        return;
      }
      checkOutDate = parsed;
    }

    setEditSaving(true);
    try {
      await updateAttendanceStatusByAdmin({
        record: editingRecord,
        status: editStatus,
        checkOutDate,
      });
      setEditingRecord(null);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : '출퇴근 상태 저장 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (recordId: string) => {
    setActionError(null);
    setBusyId(recordId);
    try {
      await deleteAttendanceByAdmin(recordId);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : '출퇴근 기록 삭제 중 오류가 발생했습니다.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const activeFilterLabel =
    !startDate && !endDate
      ? '전체 기간'
      : startDate && endDate
        ? startDate === endDate
          ? startDate
          : `${startDate} ~ ${endDate}`
        : startDate
          ? `${startDate} 이후`
          : `${endDate} 이전`;

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="작업자, 현장명, 팀 검색..."
                className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
              />
            </div>

            <select
              aria-label="현장 필터"
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700 max-w-[200px]"
            >
              <option value="all">전체 현장</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              aria-label="소속팀 필터"
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
            >
              <option value="all">전체 소속팀</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="출퇴근 상태 필터"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | AttendanceStatus)
              }
              className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
            >
              <option value="all">전체 상태</option>
              <option value="checked_in">{ATTENDANCE_STATUS_LABEL.checked_in}</option>
              <option value="checked_out">{ATTENDANCE_STATUS_LABEL.checked_out}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActionNotice(null);
                setManualModalOpen(true);
              }}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              출력 직접 등록
            </button>

            <button
              type="button"
              onClick={() => setDailyReportOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Calendar className="w-4 h-4" />
              일일 출력 현황
            </button>

            <button
              type="button"
              onClick={() => setMonthlyReportOpen(true)}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              소속팀별 월 출력 현황
            </button>

            <button
              type="button"
              disabled={filteredRecords.length === 0}
              onClick={handleExportCsv}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              CSV 다운로드
            </button>
          </div>
        </div>

        {/* Date Range Row: 시작일 ~ 종료일 */}
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
          <span className="text-xs font-semibold text-slate-600 whitespace-nowrap mr-1">
            조회 기간
          </span>

          <div className="inline-flex items-center gap-1.5 flex-wrap">
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="시작일"
                value={startDate}
                max={endDate || undefined}
                onChange={(e) => handleStartDateChange(e.target.value)}
                className="min-h-[38px] pl-9 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm text-slate-800 focus:outline-none focus:border-timber-600"
              />
            </div>

            <span className="text-sm font-medium text-slate-400 px-0.5">~</span>

            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="종료일"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => handleEndDateChange(e.target.value)}
                className="min-h-[38px] pl-9 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm text-slate-800 focus:outline-none focus:border-timber-600"
              />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 ml-auto flex-wrap">
            <button
              type="button"
              onClick={handleJumpToToday}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
                isTodaySelected
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              오늘
            </button>
            <button
              type="button"
              onClick={handleSelectCurrentMonth}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
                isWholeViewedMonthSelected
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              이 달 전체
            </button>
            <button
              type="button"
              onClick={handleSelectAllDates}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
                isAllDatesSelected
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              전체 기간
            </button>
          </div>
        </div>
      </div>

      {/* Monthly Attendance Headcount Calendar */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="이전 달"
              className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 font-mono tabular-nums min-w-[116px] text-center">
              {viewYear}년 {viewMonth + 1}월
            </h2>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="다음 달"
              className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToToday}
              className="ml-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap"
            >
              이번 달
            </button>
          </div>

          <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
            <span>
              월 누적 출력{' '}
              <strong className="text-slate-900 font-mono">
                {monthStats.totalWorkerDays}명
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              출력일{' '}
              <strong className="text-slate-900 font-mono">
                {monthStats.activeDays}일
              </strong>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              일 평균{' '}
              <strong className="text-slate-900 font-mono">
                {monthStats.avgPerActiveDay}명
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setCalendarExpanded((v) => !v)}
              className="ml-1 min-h-[32px] px-2 py-1 rounded-md text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1 whitespace-nowrap"
            >
              {calendarExpanded ? (
                <>
                  달력 접기
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  달력 펼치기
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        {calendarExpanded && (
          <div>
            {/* Weekday Header */}
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80 text-center text-xs font-semibold">
              {WEEKDAY_LABELS.map((label, index) => (
                <div
                  key={label}
                  className={`py-2 ${
                    index === 0
                      ? 'text-red-600'
                      : index === 6
                        ? 'text-blue-600'
                        : 'text-slate-600'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Calendar Day Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200 border-b border-slate-100">
              {calendarCells.map((cell) => {
                if (!cell.dateKey || cell.day === null) {
                  return (
                    <div
                      key={cell.key}
                      className="min-h-[78px] sm:min-h-[88px] bg-slate-50/40"
                    />
                  );
                }

                const summary = dailySummaryMap.get(cell.dateKey);
                const isToday = cell.dateKey === todayKey;
                const isExactSingleSelected =
                  startDate === cell.dateKey && endDate === cell.dateKey;
                const isRangeEdge =
                  cell.dateKey === startDate || cell.dateKey === endDate;
                const isInRange =
                  Boolean(startDate || endDate) &&
                  (!startDate || cell.dateKey >= startDate) &&
                  (!endDate || cell.dateKey <= endDate);
                const workerCount = summary?.workerCount ?? 0;

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => handleClickCalendarDay(cell.dateKey!)}
                    className={`min-h-[78px] sm:min-h-[88px] p-2 sm:p-2.5 text-left flex flex-col justify-between transition-colors relative focus:outline-none ${
                      isExactSingleSelected
                        ? 'bg-timber-50/90 ring-2 ring-inset ring-timber-600'
                        : isRangeEdge
                          ? 'bg-timber-50/75 ring-1 ring-inset ring-timber-500'
                          : isInRange
                            ? 'bg-timber-50/35 hover:bg-timber-50/60'
                            : 'bg-white hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`text-xs sm:text-sm font-mono tabular-nums ${
                          isToday
                            ? 'font-bold text-timber-800 underline underline-offset-4'
                            : cell.weekday === 0
                              ? 'font-medium text-red-600'
                              : cell.weekday === 6
                                ? 'font-medium text-blue-600'
                                : 'font-medium text-slate-700'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {isToday && (
                        <span className="text-[10px] font-semibold text-timber-700">
                          오늘
                        </span>
                      )}
                    </div>

                    {workerCount > 0 ? (
                      <div className="mt-1 space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-emerald-700 leading-tight">
                          {workerCount}명 출력
                        </div>
                        <div className="hidden sm:block text-[11px] text-slate-500 tabular-nums truncate">
                          {summary && summary.checkedInCount > 0
                            ? `출근중 ${summary.checkedInCount} · 퇴근 ${summary.checkedOutCount}`
                            : `퇴근완료 ${summary?.checkedOutCount ?? 0}`}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-300 font-mono">—</div>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="px-4 sm:px-5 py-2.5 bg-slate-50/60 flex items-center justify-between text-xs text-slate-500">
              <span>
                상단 시작일~종료일로 원하는 기간을 지정하거나, 달력 날짜를 클릭해 하루 기록만 확인할 수 있습니다.
              </span>
              {(siteFilter !== 'all' ||
                teamFilter !== 'all' ||
                statusFilter !== 'all' ||
                search.trim()) && (
                <span className="text-timber-700 font-medium whitespace-nowrap ml-3">
                  필터 적용 중
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {actionNotice && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-2"
        >
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline shrink-0"
          >
            닫기
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold text-red-700 hover:underline"
          >
            닫기
          </button>
        </div>
      )}

      {/* Filtered Summary Line */}
      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
        <span className="font-semibold text-slate-800 font-mono">
          {activeFilterLabel}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          출력 인원 <strong className="text-slate-900">{filteredUniqueWorkers}명</strong> (기록{' '}
          {filteredRecords.length}건)
        </span>
        <span aria-hidden="true">·</span>
        <span className="text-amber-700 font-medium">출근중 {checkedInCount}건</span>
        <span aria-hidden="true">·</span>
        <span className="text-emerald-700 font-medium">퇴근완료 {checkedOutCount}건</span>
        {adminCreatedCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-violet-700 font-semibold">
              사무실 등록 {adminCreatedCount}건
            </span>
          </>
        )}
        {adminCheckedOutCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-violet-700 font-semibold">
              사무실 퇴근 {adminCheckedOutCount}건
            </span>
          </>
        )}
        {filteredTotalAmount.ratedCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-slate-800 font-semibold font-mono">
              기간 단가 합계 {formatKrw(filteredTotalAmount.total)}
            </span>
          </>
        )}
      </div>

      {/* Attendance Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                아직 출퇴근 기록이 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                작업자가 현장에서 출근·퇴근을 기록하거나, 상단 &lsquo;출력 직접 등록&rsquo;으로 사무실에서 출력 내역을 바로 등록할 수 있습니다.
              </p>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                출력 직접 등록
              </button>
            </div>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-600">
              <span className="font-medium text-slate-800 font-mono">
                {activeFilterLabel}
              </span>
              에 해당하는 출퇴근 기록이 없습니다.
            </p>
            {(startDate || endDate) && (
              <div className="flex items-center justify-center gap-3 pt-1">
                {!isWholeViewedMonthSelected && (
                  <button
                    type="button"
                    onClick={handleSelectCurrentMonth}
                    className="text-xs font-semibold text-timber-700 hover:underline underline-offset-4"
                  >
                    {viewYear}년 {viewMonth + 1}월 전체 보기
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSelectAllDates}
                  className="text-xs font-semibold text-slate-600 hover:underline underline-offset-4"
                >
                  전체 기간 기록 보기
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">날짜</th>
                  <th className="py-3 px-4">작업자 / 소속팀</th>
                  <th className="py-3 px-4">현장명</th>
                  <th className="py-3 px-4 text-right">일일단가</th>
                  <th className="py-3 px-4">출근 시각 (거리)</th>
                  <th className="py-3 px-4">퇴근 시각 (거리)</th>
                  <th className="py-3 px-4 text-right">근무 시간</th>
                  <th className="py-3 px-4">상태</th>
                  <th className="py-3 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecords.map((rec) => {
                  const isBusy = busyId === rec.id;
                  const siteRate = siteRateMap.get(rec.siteId);
                  const isAdminCreated = Boolean(rec.createdByAdmin);
                  const isAdminCheckOut =
                    rec.status === 'checked_out' && Boolean(rec.checkOutByAdmin);

                  return (
                    <tr
                      key={rec.id}
                      className={
                        isAdminCheckOut || isAdminCreated
                          ? 'bg-violet-50/45 hover:bg-violet-50/80 transition-colors'
                          : 'hover:bg-slate-50/80 transition-colors'
                      }
                    >
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {rec.dateKey}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {rec.workerName}
                        </span>
                        <span className="text-slate-300 mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-500">{rec.teamName}</span>
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800 max-w-[180px] truncate">
                        {rec.siteName}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        {formatKrw(siteRate)}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        {isAdminCreated ? (
                          <span className="text-violet-700 font-semibold">
                            {formatTimeKst(rec.checkInAt)}
                            <span className="font-sans text-[11px] font-medium text-violet-600 ml-1.5">
                              (사무실 등록)
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-800">
                            {formatTimeKst(rec.checkInAt)}
                            <span className="text-slate-400 ml-1.5">
                              ({rec.checkInDistanceMeters}m)
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs whitespace-nowrap">
                        {rec.checkOutAt ? (
                          isAdminCheckOut ? (
                            <span className="text-violet-700 font-semibold">
                              {formatTimeKst(rec.checkOutAt)}
                              <span className="font-sans text-[11px] font-medium text-violet-600 ml-1.5">
                                (사무실)
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-800">
                              {formatTimeKst(rec.checkOutAt)}
                              <span className="text-slate-400 ml-1.5">
                                ({rec.checkOutDistanceMeters ?? 0}m)
                              </span>
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right tabular-nums text-xs font-medium text-slate-700 whitespace-nowrap">
                        {formatWorkDuration(rec.checkInAt, rec.checkOutAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <select
                          aria-label={`${rec.workerName} 출퇴근 상태 변경`}
                          value={rec.status}
                          disabled={isBusy}
                          onChange={(e) =>
                            void handleInlineStatusChange(
                              rec,
                              e.target.value as AttendanceStatus
                            )
                          }
                          className={`text-xs font-semibold border rounded-md px-2 py-1 focus:outline-none focus:border-timber-600 disabled:opacity-50 ${
                            isAdminCheckOut
                              ? 'text-violet-700 bg-violet-50 border-violet-300'
                              : rec.status === 'checked_out'
                                ? 'text-emerald-700 bg-white border-slate-200'
                                : 'text-amber-700 bg-white border-slate-200'
                          }`}
                        >
                          <option value="checked_in">
                            {ATTENDANCE_STATUS_LABEL.checked_in}
                          </option>
                          <option value="checked_out">
                            {isAdminCheckOut
                              ? '퇴근완료 (사무실)'
                              : ATTENDANCE_STATUS_LABEL.checked_out}
                          </option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === rec.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">
                              삭제할까요?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(rec.id)}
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
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(rec)}
                              aria-label={`${rec.workerName} 출퇴근 상태·시각 수정`}
                              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(rec.id)}
                              aria-label={`${rec.workerName} 출퇴근 기록 삭제`}
                              className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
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

      {/* Attendance Status & Checkout Time Edit Modal */}
      {editingRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="출퇴근 상태 변경"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  출퇴근 상태 변경
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingRecord.dateKey} · {editingRecord.workerName} (
                  {editingRecord.siteName})
                </p>
              </div>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditingRecord(null)}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditModal} className="p-5 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600 flex items-center justify-between">
                <span>출근 시각</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatTimeKst(editingRecord.checkInAt)}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="attendance-edit-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  출퇴근 상태
                </label>
                <select
                  id="attendance-edit-status"
                  value={editStatus}
                  onChange={(e) => {
                    setEditStatus(e.target.value as AttendanceStatus);
                    setEditError(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-timber-600"
                >
                  <option value="checked_in">
                    {ATTENDANCE_STATUS_LABEL.checked_in}
                  </option>
                  <option value="checked_out">
                    {ATTENDANCE_STATUS_LABEL.checked_out}
                  </option>
                </select>
              </div>

              {editStatus === 'checked_out' ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="attendance-edit-checkout-time"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    퇴근 시각 ({editingRecord.dateKey})
                  </label>
                  <input
                    id="attendance-edit-checkout-time"
                    type="time"
                    required
                    value={editCheckOutTime}
                    onChange={(e) => {
                      setEditCheckOutTime(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                  />
                </div>
              ) : (
                <p className="text-xs text-slate-500 bg-amber-50/70 border border-amber-200/70 rounded-xl px-3.5 py-2.5">
                  출근중으로 변경하면 기존 퇴근 기록이 초기화되어 해당 작업자가 다시 근무중 상태로 표시됩니다.
                </p>
              )}

              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingRecord(null)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="min-h-[42px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5"
                >
                  {editSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  저장
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {manualModalOpen && (
        <ManualAttendanceModal
          records={records}
          sites={sites}
          teams={teams}
          workers={workers}
          initialDateKey={
            startDate && endDate && startDate === endDate ? startDate : todayKey
          }
          initialSiteId={siteFilter}
          initialTeamId={teamFilter}
          onRegistered={({ dateKey, siteName, createdCount, skippedCount }) => {
            setManualModalOpen(false);
            setActionError(null);
            setActionNotice(
              skippedCount > 0
                ? `${dateKey} ${siteName}에 ${createdCount}명 출력이 등록되었습니다. (이미 등록된 ${skippedCount}명 제외)`
                : `${dateKey} ${siteName}에 ${createdCount}명 출력이 등록되었습니다.`
            );
            // Make sure the newly registered date is visible in the active date filter
            if ((startDate && dateKey < startDate) || (endDate && dateKey > endDate)) {
              const [y, m] = dateKey.split('-').map(Number);
              if (!Number.isNaN(y) && !Number.isNaN(m)) {
                setViewYear(y);
                setViewMonth(m - 1);
                const range = getMonthRange(y, m - 1);
                setStartDate(range.start);
                setEndDate(range.end);
              }
            }
          }}
          onClose={() => setManualModalOpen(false)}
        />
      )}

      {dailyReportOpen && (
        <DailyAttendanceReportModal
          records={records}
          sites={sites}
          teams={teams}
          initialDateKey={
            startDate && endDate && startDate === endDate ? startDate : todayKey
          }
          initialTeamId={teamFilter}
          initialSiteId={siteFilter}
          onClose={() => setDailyReportOpen(false)}
        />
      )}

      {monthlyReportOpen && (
        <TeamMonthlyAttendanceModal
          records={records}
          sites={sites}
          teams={teams}
          initialYear={viewYear}
          initialMonth={viewMonth}
          initialTeamId={teamFilter}
          onClose={() => setMonthlyReportOpen(false)}
        />
      )}
    </div>
  );
}
