import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import {
  ATTENDANCE_STATUS_LABEL,
  type AttendanceRecord,
  type Site,
  type Team,
} from '../../types/domain';
import {
  formatTimeKst,
  formatWorkDuration,
  getLocalDateKey,
} from '../../lib/geo';
import { formatKrw } from '../../lib/validation';
import {
  exportDailyAttendanceToExcel,
  type DailyAttendanceSiteSummaryRow,
  type DailyAttendanceWorkerRow,
} from '../../lib/excelExport';
import { generatePdfFromElements } from '../../lib/pdfExport';
import { printDocumentElement } from '../../lib/printDocument';
import {
  ApprovalLineBox,
  ApprovalLineToolbar,
  loadSavedApprovalEnabled,
  loadSavedApprovalRoles,
  saveApprovalEnabled,
  saveApprovalRoles,
} from './ApprovalLineBox';

interface DailyAttendanceReportModalProps {
  records: AttendanceRecord[];
  sites: Site[];
  teams: Team[];
  initialDateKey: string;
  initialTeamId: string;
  initialSiteId: string;
  onClose: () => void;
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

function sanitizeFileSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '일일출력현황';
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return getLocalDateKey();
  const next = new Date(y, m - 1, d + deltaDays);
  return getLocalDateKey(next);
}

function formatKoreanDateWithWeekday(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dow = new Date(y, m - 1, d).getDay();
  return `${y}년 ${String(m).padStart(2, '0')}월 ${String(d).padStart(2, '0')}일 (${WEEKDAY_KO[dow]})`;
}

interface DailySheetProps {
  dateLabel: string;
  teamLabel: string;
  siteLabel: string;
  siteRows: DailyAttendanceSiteSummaryRow[];
  uniqueSiteCount: number;
  workerRows: DailyAttendanceWorkerRow[];
  totalWorkers: number;
  checkedInCount: number;
  checkedOutCount: number;
  totalAmount: number;
  unratedSiteCount: number;
  showApprovalLine: boolean;
  approvalRoles: string[];
  forPdf?: boolean;
}

function DailyAttendanceSheet({
  dateLabel,
  teamLabel,
  siteLabel,
  siteRows,
  uniqueSiteCount,
  workerRows,
  totalWorkers,
  checkedInCount,
  checkedOutCount,
  totalAmount,
  unratedSiteCount,
  showApprovalLine,
  approvalRoles,
  forPdf = false,
}: DailySheetProps) {
  return (
    <div
      className={`print-sheet-card bg-white border border-slate-300 text-slate-900 overflow-hidden ${
        forPdf ? '' : 'rounded-md shadow-[0_2px_12px_rgba(15,23,42,0.06)]'
      }`}
    >
      <div className="h-1.5 bg-[#142952]" />

      <div className={`${forPdf ? 'px-5 py-5' : 'px-4 sm:px-7 py-5 sm:py-6 print:px-3 print:py-3'} space-y-5`}>
        {/* Double-Rule Title & Optional Approval Line */}
        <div className="space-y-2">
          {showApprovalLine ? (
            approvalRoles.length >= 6 ? (
              <div className="space-y-2.5 pb-2">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                    일일 출력 현황 보고서
                  </span>
                  <div className={forPdf ? 'shrink-0' : 'shrink-0 overflow-x-auto max-w-full'}>
                    <ApprovalLineBox roles={approvalRoles} />
                  </div>
                </div>
                <div className="text-center">
                  <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.12em] text-[#142952] leading-snug">
                    {dateLabel} 일일 출력 현황
                  </h3>
                </div>
              </div>
            ) : (
              <div
                className={`flex ${
                  forPdf
                    ? 'flex-row items-end justify-between gap-4'
                    : 'flex-col sm:flex-row sm:items-end justify-between gap-3'
                } pb-2`}
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                    일일 출력 현황 보고서
                  </p>
                  <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.08em] text-[#142952] leading-snug">
                    {dateLabel} 일일 출력 현황
                  </h3>
                </div>
                <div className={forPdf ? 'shrink-0' : 'self-end shrink-0 overflow-x-auto max-w-full'}>
                  <ApprovalLineBox roles={approvalRoles} />
                </div>
              </div>
            )
          ) : (
            <>
              <div className="flex justify-end">
                <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                  일일 출력 현황 보고서
                </span>
              </div>
              <div className="text-center">
                <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.12em] text-[#142952] pb-2">
                  {dateLabel} 일일 출력 현황
                </h3>
              </div>
            </>
          )}
          <div>
            <div className="border-b-2 border-[#142952]" />
            <div className="h-[2px] border-b border-slate-300" />
          </div>
        </div>

        {/* Summary Metadata Bar */}
        <div className="border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 text-xs">
          <div className="flex items-center gap-3.5 flex-wrap">
            <span>
              <span className="text-slate-500 mr-1.5">소속팀</span>
              <strong className="text-[#142952] font-bold">{teamLabel}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">현장</span>
              <strong className="text-slate-800">{siteLabel}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3.5 flex-wrap tabular-nums">
            <span>
              <span className="text-slate-500 mr-1.5">총 출력인원</span>
              <strong className="text-[#142952] font-mono font-bold">
                {totalWorkers}명
              </strong>
              {workerRows.length !== totalWorkers && (
                <span className="text-slate-500 ml-1">(연인원 {workerRows.length}명)</span>
              )}
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-amber-700 font-semibold">
              출근중 {checkedInCount}명
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-emerald-700 font-semibold">
              퇴근완료 {checkedOutCount}명
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">일일 금액 합계</span>
              <strong className="text-[#142952] font-mono font-bold text-sm">
                {formatKrw(totalAmount)}
              </strong>
            </span>
          </div>
        </div>

        {/* Section 1: Team / Site / Workers Summary */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-[#142952] tracking-wide">
            1. 소속팀 · 현장별 일일 출력 요약 ({uniqueSiteCount}개 현장)
          </h4>
          <div
            className={`${
              forPdf ? '' : 'overflow-x-auto'
            } border-t-2 border-b-2 border-[#142952] border-x border-x-slate-300`}
          >
            <table
              className={`w-full ${forPdf ? '' : 'min-w-[760px]'} border-collapse text-xs`}
            >
              <thead>
                <tr className="bg-[#F3F6FB] border-b border-slate-400 text-[#142952]">
                  <th className="py-2 px-1.5 border-r border-slate-300 w-9 text-center font-bold whitespace-nowrap">
                    순번
                  </th>
                  <th className="py-2 px-2.5 border-r border-slate-300 w-36 min-w-[140px] text-center font-bold whitespace-nowrap">
                    소속팀
                  </th>
                  <th className="py-2 px-2.5 border-r border-slate-300 w-40 text-center font-bold whitespace-nowrap">
                    현장명
                  </th>
                  <th className="py-2 px-1.5 border-r border-slate-300 w-14 text-center font-bold whitespace-nowrap">
                    인원
                  </th>
                  <th className="py-2 px-2.5 border-r border-slate-300 text-center font-bold whitespace-nowrap">
                    출력자
                  </th>
                  <th className="py-2 px-2 border-r border-slate-300 w-22 text-center font-bold whitespace-nowrap">
                    일일단가
                  </th>
                  <th className="py-2 px-2.5 w-26 text-center font-bold whitespace-nowrap">
                    금액 합계
                  </th>
                </tr>
              </thead>
              <tbody>
                {siteRows.map((row, idx) => (
                  <tr
                    key={row.rowKey}
                    className="border-b border-slate-200 even:bg-[#FAFBFD]"
                  >
                    <td className="py-2 px-1.5 border-r border-slate-200 text-center font-mono tabular-nums text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200 text-center font-semibold text-slate-800 whitespace-nowrap">
                      {row.teamName}
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 font-semibold text-slate-800">
                      {row.siteName}
                    </td>
                    <td className="py-2 px-2 border-r border-slate-200 text-center font-mono font-bold tabular-nums text-[#142952]">
                      {row.workerCount}명
                    </td>
                    <td className="py-2 px-3 border-r border-slate-200 text-slate-800 leading-relaxed">
                      {row.workerNames.join(', ')}
                    </td>
                    <td className="py-2 px-2.5 border-r border-slate-200 text-right font-mono tabular-nums text-slate-700">
                      {row.dailyRate !== null ? formatKrw(row.dailyRate) : '—'}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums text-[#142952]">
                      {row.dailyRate !== null ? formatKrw(row.totalAmount) : '—'}
                    </td>
                  </tr>
                ))}

                <tr className="bg-[#E5ECF7] border-t-2 border-[#142952] text-[#142952] font-bold">
                  <td className="py-2 px-1.5 border-r border-slate-300 text-center" />
                  <td className="py-2 px-2.5 border-r border-slate-300 text-center tracking-widest whitespace-nowrap">
                    합 계
                  </td>
                  <td className="py-2 px-2.5 border-r border-slate-300 text-center text-xs font-medium text-slate-600 whitespace-nowrap">
                    {uniqueSiteCount}개 현장
                  </td>
                  <td className="py-2 px-1.5 border-r border-slate-300 text-center font-mono tabular-nums whitespace-nowrap">
                    {workerRows.length}명
                  </td>
                  <td className="py-2 px-2.5 border-r border-slate-300 text-xs font-medium text-slate-700">
                    {unratedSiteCount > 0
                      ? `총 출력인원 ${totalWorkers}명 (단가 미등록 ${unratedSiteCount}개 현장 제외)`
                      : `총 출력인원 ${totalWorkers}명`}
                  </td>
                  <td
                    colSpan={2}
                    className="py-2 px-2.5 text-right font-mono tabular-nums text-sm whitespace-nowrap"
                  >
                    {formatKrw(totalAmount)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 2: Worker Detailed List */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-[#142952] tracking-wide">
            2. 작업자별 출퇴근 상세 내역 ({workerRows.length}명)
          </h4>
          <div
            className={`${
              forPdf ? '' : 'overflow-x-auto'
            } border-t-2 border-b-2 border-[#142952] border-x border-x-slate-300`}
          >
            <table
              className={`w-full ${forPdf ? '' : 'min-w-[760px]'} border-collapse text-xs print:text-[10.5px]`}
            >
              <thead>
                <tr className="bg-[#F3F6FB] border-b border-slate-400 text-[#142952]">
                  <th className="py-2 px-1.5 border-r border-slate-300 w-9 text-center font-bold whitespace-nowrap">
                    순번
                  </th>
                  <th className="py-2 px-2.5 border-r border-slate-300 w-36 min-w-[140px] text-center font-bold whitespace-nowrap">
                    소속팀
                  </th>
                  <th className="py-2 px-2.5 border-r border-slate-300 text-center font-bold whitespace-nowrap">
                    현장명
                  </th>
                  <th className="py-2 px-2 border-r border-slate-300 w-18 text-center font-bold whitespace-nowrap">
                    출력자
                  </th>
                  <th className="py-2 px-1.5 border-r border-slate-300 w-16 text-center font-bold whitespace-nowrap">
                    출근 시각
                  </th>
                  <th className="py-2 px-1.5 border-r border-slate-300 w-16 text-center font-bold whitespace-nowrap">
                    퇴근 시각
                  </th>
                  <th className="py-2 px-1.5 border-r border-slate-300 w-20 text-center font-bold whitespace-nowrap">
                    근무 시간
                  </th>
                  <th className="py-2 px-1.5 border-r border-slate-300 w-20 text-center font-bold whitespace-nowrap">
                    상태
                  </th>
                  <th className="py-2 px-2 w-24 text-center font-bold whitespace-nowrap">
                    일일단가
                  </th>
                </tr>
              </thead>
              <tbody>
                {workerRows.map((row, idx) => (
                  <tr
                    key={`${row.teamName}-${row.siteName}-${row.workerName}-${idx}`}
                    className={`border-b border-slate-200 ${
                      row.checkOutByAdmin ? 'bg-violet-50/50' : 'even:bg-[#FAFBFD]'
                    }`}
                  >
                    <td className="py-1.5 px-1.5 border-r border-slate-200 text-center font-mono tabular-nums text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-2.5 border-r border-slate-200 text-center font-medium text-slate-700 whitespace-nowrap">
                      {row.teamName}
                    </td>
                    <td className="py-1.5 px-2.5 border-r border-slate-200 font-medium text-slate-800">
                      {row.siteName}
                    </td>
                    <td className="py-1.5 px-2 border-r border-slate-200 text-center font-semibold text-slate-900 whitespace-nowrap">
                      {row.workerName}
                    </td>
                    <td className="py-1.5 px-1.5 border-r border-slate-200 text-center font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {row.checkInLabel}
                    </td>
                    <td
                      className={`py-1.5 px-1.5 border-r border-slate-200 text-center font-mono tabular-nums whitespace-nowrap ${
                        row.checkOutByAdmin
                          ? 'text-violet-700 font-semibold'
                          : 'text-slate-800'
                      }`}
                    >
                      {row.checkOutLabel}
                    </td>
                    <td className="py-1.5 px-1.5 border-r border-slate-200 text-center tabular-nums text-slate-700 whitespace-nowrap">
                      {row.durationLabel}
                    </td>
                    <td className="py-1.5 px-1.5 border-r border-slate-200 text-center font-semibold whitespace-nowrap">
                      <span
                        className={
                          row.checkOutByAdmin
                            ? 'text-violet-700'
                            : row.statusLabel === ATTENDANCE_STATUS_LABEL.checked_out
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                        }
                      >
                        {row.statusLabel}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.dailyRate !== null ? formatKrw(row.dailyRate) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Centered Company Logo */}
        <div className="pt-3 pb-1 flex justify-center">
          <img
            src="/assets/aistudio/ness___01057c3d.png"
            alt="(주)네스에프엔씨"
            referrerPolicy="no-referrer"
            className="h-12 sm:h-14 w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}

export function DailyAttendanceReportModal({
  records,
  sites,
  teams,
  initialDateKey,
  initialTeamId,
  initialSiteId,
  onClose,
}: DailyAttendanceReportModalProps) {
  const todayKey = getLocalDateKey();
  const [dateKey, setDateKey] = useState<string>(initialDateKey || todayKey);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(initialTeamId);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(initialSiteId);
  const [showApprovalLine, setShowApprovalLine] = useState<boolean>(() =>
    loadSavedApprovalEnabled()
  );
  const [approvalRoles, setApprovalRoles] = useState<string[]>(() =>
    loadSavedApprovalRoles()
  );
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);
  const printContentRef = useRef<HTMLDivElement | null>(null);

  const handleToggleApprovalLine = (show: boolean) => {
    setShowApprovalLine(show);
    saveApprovalEnabled(show);
  };

  const handleChangeApprovalRoles = (roles: string[]) => {
    setApprovalRoles(roles);
    const cleaned = roles.map((r) => r.trim()).filter((r) => r.length > 0);
    if (cleaned.length > 0) {
      saveApprovalRoles(cleaned);
    }
  };

  const teamOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) map.set(t.id, t.name);
    for (const r of records) {
      if (r.teamId && !map.has(r.teamId)) map.set(r.teamId, r.teamName || r.teamId);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [teams, records]);

  const siteOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sites) map.set(s.id, s.name);
    for (const r of records) {
      if (r.siteId && !map.has(r.siteId)) map.set(r.siteId, r.siteName || r.siteId);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [sites, records]);

  const teamLabel = useMemo(() => {
    if (selectedTeamId === 'all') return '전체 소속팀';
    return teamOptions.find((t) => t.id === selectedTeamId)?.name || '선택 팀';
  }, [selectedTeamId, teamOptions]);

  const siteLabel = useMemo(() => {
    if (selectedSiteId === 'all') return '전체 현장';
    return siteOptions.find((s) => s.id === selectedSiteId)?.name || '선택 현장';
  }, [selectedSiteId, siteOptions]);

  const dateLabel = useMemo(() => formatKoreanDateWithWeekday(dateKey), [dateKey]);

  const {
    siteRows,
    uniqueSiteCount,
    workerRows,
    totalWorkers,
    checkedInCount,
    checkedOutCount,
    totalAmount,
    unratedSiteCount,
  } = useMemo(() => {
    const siteLookup = new Map<string, Site>();
    for (const s of sites) siteLookup.set(s.id, s);

    const dayRecords = records
      .filter((r) => {
        if (r.dateKey !== dateKey) return false;
        if (selectedTeamId !== 'all' && r.teamId !== selectedTeamId) return false;
        if (selectedSiteId !== 'all' && r.siteId !== selectedSiteId) return false;
        return true;
      })
      .sort((a, b) => {
        const teamCmp = (a.teamName || '').localeCompare(b.teamName || '', 'ko');
        if (teamCmp !== 0) return teamCmp;
        const siteCmp = (a.siteName || '').localeCompare(b.siteName || '', 'ko');
        if (siteCmp !== 0) return siteCmp;
        return (a.workerName || '').localeCompare(b.workerName || '', 'ko');
      });

    const uniqueWorkerIds = new Set<string>();
    const uniqueSiteIds = new Set<string>();
    const unratedSiteIds = new Set<string>();
    const siteTeamMap = new Map<string, DailyAttendanceSiteSummaryRow>();
    const workersOut: DailyAttendanceWorkerRow[] = [];
    let checkedIn = 0;
    let checkedOut = 0;

    for (const rec of dayRecords) {
      uniqueWorkerIds.add(rec.workerId);
      uniqueSiteIds.add(rec.siteId);
      if (rec.status === 'checked_out') checkedOut += 1;
      else checkedIn += 1;

      const siteInfo = siteLookup.get(rec.siteId);
      const dailyRate =
        siteInfo && typeof siteInfo.dailyRate === 'number'
          ? siteInfo.dailyRate
          : null;
      const siteName = siteInfo?.name || rec.siteName || '미지정 현장';
      const teamId = rec.teamId || 'unassigned';
      const teamName = rec.teamName || '미지정 팀';
      if (dailyRate === null) {
        unratedSiteIds.add(rec.siteId);
      }

      const rowKey = `${rec.siteId}::${teamId}`;
      let sRow = siteTeamMap.get(rowKey);
      if (!sRow) {
        sRow = {
          rowKey,
          siteId: rec.siteId,
          siteName,
          teamId,
          teamName,
          workerCount: 0,
          workerNames: [],
          dailyRate,
          totalAmount: 0,
        };
        siteTeamMap.set(rowKey, sRow);
      }
      sRow.workerCount += 1;
      sRow.workerNames.push(rec.workerName);
      if (dailyRate !== null) {
        sRow.totalAmount += dailyRate;
      }

      const isAdminCheckOut =
        rec.status === 'checked_out' && Boolean(rec.checkOutByAdmin);
      workersOut.push({
        dateKey: rec.dateKey,
        teamName,
        workerName: rec.workerName,
        siteName,
        checkInLabel: formatTimeKst(rec.checkInAt),
        checkOutLabel: rec.checkOutAt ? formatTimeKst(rec.checkOutAt) : '—',
        durationLabel: formatWorkDuration(rec.checkInAt, rec.checkOutAt),
        statusLabel: isAdminCheckOut
          ? '퇴근(사무실)'
          : ATTENDANCE_STATUS_LABEL[rec.status],
        checkOutByAdmin: isAdminCheckOut,
        dailyRate,
      });
    }

    const sortedSites = Array.from(siteTeamMap.values()).sort((a, b) => {
      const teamCmp = a.teamName.localeCompare(b.teamName, 'ko');
      if (teamCmp !== 0) return teamCmp;
      return a.siteName.localeCompare(b.siteName, 'ko');
    });

    let amountSum = 0;
    for (const s of sortedSites) {
      if (s.dailyRate !== null) amountSum += s.totalAmount;
    }

    return {
      siteRows: sortedSites,
      uniqueSiteCount: uniqueSiteIds.size,
      workerRows: workersOut,
      totalWorkers: uniqueWorkerIds.size,
      checkedInCount: checkedIn,
      checkedOutCount: checkedOut,
      totalAmount: amountSum,
      unratedSiteCount: unratedSiteIds.size,
    };
  }, [records, sites, dateKey, selectedTeamId, selectedSiteId]);

  const handleDownloadExcel = () => {
    const teamTag = sanitizeFileSegment(teamLabel);
    exportDailyAttendanceToExcel({
      dateLabel,
      teamLabel,
      siteLabel,
      siteRows,
      uniqueSiteCount,
      workerRows,
      totalWorkers,
      checkedInCount,
      checkedOutCount,
      totalAmount,
      showApprovalLine,
      approvalRoles,
      fileName: `네스에프엔씨_일일출력현황_${dateKey}_${teamTag}.xlsx`,
    });
  };

  useEffect(() => {
    if (!exportingPdf) return;
    let cancelled = false;

    const runPdf = async () => {
      try {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (cancelled) return;

        const container = pdfContainerRef.current;
        if (!container) {
          throw new Error('PDF 출력 영역을 찾을 수 없습니다.');
        }

        const imgs = Array.from(container.querySelectorAll('img'));
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>((resolve) => {
                  img.onload = () => resolve();
                  img.onerror = () => resolve();
                })
          )
        );
        if (cancelled) return;

        const pageElements = Array.from(
          container.querySelectorAll<HTMLElement>('[data-pdf-page="true"]')
        );
        if (pageElements.length === 0) {
          throw new Error('출력할 페이지가 없습니다.');
        }

        const teamTag = sanitizeFileSegment(teamLabel);
        await generatePdfFromElements({
          pageElements,
          fileName: `네스에프엔씨_일일출력현황_${dateKey}_${teamTag}.pdf`,
          orientation: 'portrait',
        });
      } catch (err) {
        if (!cancelled) {
          setPdfError(
            err instanceof Error
              ? err.message
              : 'PDF 생성 중 오류가 발생했습니다. 다시 시도해 주세요.'
          );
        }
      } finally {
        if (!cancelled) {
          setExportingPdf(false);
        }
      }
    };

    void runPdf();
    return () => {
      cancelled = true;
    };
  }, [exportingPdf, dateKey, teamLabel]);

  const sheetProps: DailySheetProps = {
    dateLabel,
    teamLabel,
    siteLabel,
    siteRows,
    uniqueSiteCount,
    workerRows,
    totalWorkers,
    checkedInCount,
    checkedOutCount,
    totalAmount,
    unratedSiteCount,
    showApprovalLine,
    approvalRoles,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="일일 출력 현황"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[1060px] bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EEF3FA] text-[#142952] flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                일일 출력 현황
              </h2>
              <p className="text-xs text-slate-500 truncate">
                특정 날짜의 현장별 투입 인원 요약과 작업자별 출퇴근 명단을 엑셀·PDF·인쇄로 출력합니다.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={workerRows.length === 0}
              onClick={handleDownloadExcel}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              엑셀 다운로드 (.xlsx)
            </button>

            <button
              type="button"
              disabled={workerRows.length === 0 || exportingPdf}
              onClick={() => {
                setPdfError(null);
                setExportingPdf(true);
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              {exportingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  PDF 생성 중...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  PDF 저장
                </>
              )}
            </button>

            <button
              type="button"
              disabled={workerRows.length === 0}
              onClick={() =>
                printDocumentElement(printContentRef.current, {
                  orientation: 'portrait',
                  title: `${dateLabel} 일일 출력 현황`,
                })
              }
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              인쇄
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Date, Team & Site Filter Strip */}
        <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDateKey((d) => shiftDateKey(d, -1))}
                aria-label="이전 날짜"
                className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="기준 일자"
                value={dateKey}
                onChange={(e) => {
                  if (e.target.value) setDateKey(e.target.value);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:border-brand-600"
              />
              <button
                type="button"
                onClick={() => setDateKey((d) => shiftDateKey(d, 1))}
                aria-label="다음 날짜"
                className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDateKey(todayKey)}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                오늘
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="소속팀 선택"
              value={selectedTeamId}
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-brand-600"
            >
              <option value="all">전체 소속팀</option>
              {teamOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              aria-label="현장 선택"
              value={selectedSiteId}
              onChange={(e) => setSelectedSiteId(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 max-w-[200px] focus:outline-none focus:border-brand-600"
            >
              <option value="all">전체 현장</option>
              {siteOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full pt-2 border-t border-slate-100">
            <ApprovalLineToolbar
              showApprovalLine={showApprovalLine}
              onToggleShow={handleToggleApprovalLine}
              roles={approvalRoles}
              onChangeRoles={handleChangeApprovalRoles}
            />
          </div>
        </div>

        {/* Scrollable Document Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70 space-y-4">
          {pdfError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{pdfError}</span>
              </div>
              <button
                type="button"
                onClick={() => setPdfError(null)}
                className="text-xs font-semibold text-red-700 hover:underline"
              >
                닫기
              </button>
            </div>
          )}

          {workerRows.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                {dateLabel} ({teamLabel} · {siteLabel}) 출퇴근 기록이 없습니다.
              </p>
              <p className="text-xs text-slate-500">
                상단에서 다른 날짜나 소속팀·현장을 선택해 조회해 주세요.
              </p>
            </div>
          ) : (
            <div ref={printContentRef}>
              <DailyAttendanceSheet {...sheetProps} />
            </div>
          )}
        </div>
      </div>

      {/* Hidden Fixed-Width A4 Portrait Staging Area for PDF Export */}
      {exportingPdf && (
        <div
          ref={pdfContainerRef}
          aria-hidden="true"
          className="absolute -left-[9999px] top-0 w-[860px] bg-white pointer-events-none"
        >
          <div data-pdf-page="true" className="w-[860px] bg-white p-6">
            <DailyAttendanceSheet {...sheetProps} forPdf />
          </div>
        </div>
      )}
    </div>
  );
}
