import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  Users,
  X,
} from 'lucide-react';
import type { AttendanceRecord, Site, Team } from '../../types/domain';
import { formatKrw } from '../../lib/validation';
import {
  exportTeamMonthlyAttendanceToExcel,
  type TeamMonthlySiteRow,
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

interface TeamMonthlyAttendanceModalProps {
  records: AttendanceRecord[];
  sites: Site[];
  teams: Team[];
  initialYear: number;
  initialMonth: number; // 0-based
  initialTeamId: string; // 'all' or teamId
  onClose: () => void;
}

interface SiteRowWithTooltips extends TeamMonthlySiteRow {
  dailyWorkerNames: string[][];
}

const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토'] as const;

function sanitizeFileSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '출력현황';
}

interface SheetCommonProps {
  teamLabel: string;
  year: number;
  monthZeroBased: number;
  daysInMonth: number;
  siteRows: SiteRowWithTooltips[];
  dailyTotals: number[];
  grandTotalDays: number;
  grandTotalAmount: number;
  unratedSiteCount: number;
  showApprovalLine: boolean;
  approvalRoles: string[];
  forPdf?: boolean;
}

/**
 * 1장: 현장별 일자별 출력현황 (Site × Day 1..말일 매트릭스 + 합계)
 */
function DailyMatrixSheet({
  teamLabel,
  year,
  monthZeroBased,
  daysInMonth,
  siteRows,
  dailyTotals,
  grandTotalDays,
  showApprovalLine,
  approvalRoles,
  forPdf = false,
}: SheetCommonProps) {
  const monthNum = monthZeroBased + 1;
  const days = useMemo(
    () =>
      Array.from({ length: daysInMonth }, (_, idx) => {
        const day = idx + 1;
        const dow = new Date(year, monthZeroBased, day).getDay();
        return { day, dow, label: WEEKDAY_SHORT[dow] };
      }),
    [year, monthZeroBased, daysInMonth]
  );

  const minDisplayRows = Math.max(8, siteRows.length);

  return (
    <div
      className={`print-sheet-card bg-white border border-slate-300 text-slate-900 overflow-hidden ${
        forPdf ? '' : 'rounded-md shadow-[0_2px_12px_rgba(15,23,42,0.06)]'
      }`}
    >
      <div className="h-1.5 bg-[#142952]" />

      <div className={`${forPdf ? 'px-6 py-5' : 'px-4 sm:px-6 py-5'} space-y-4`}>
        {/* Top Meta, Double-Rule Title & Optional Approval Line */}
        <div className="space-y-2">
          {showApprovalLine ? (
            <div
              className={`flex ${
                forPdf
                  ? 'flex-row items-end justify-between gap-4'
                  : 'flex-col sm:flex-row sm:items-end justify-between gap-3'
              } pb-2`}
            >
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                  1장 / 2장 · 현장별 일자별 출력현황
                </p>
                <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.1em] text-[#142952] leading-snug">
                  {year}년 {monthNum}월 현장별 일자별 출력현황
                </h3>
              </div>
              <div className={forPdf ? 'shrink-0' : 'self-end shrink-0 overflow-x-auto max-w-full'}>
                <ApprovalLineBox roles={approvalRoles} compact />
              </div>
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                  1장 / 2장 · 현장별 일자별 출력현황
                </span>
              </div>
              <div className="text-center">
                <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.14em] text-[#142952] pb-2">
                  {year}년 {monthNum}월 현장별 일자별 출력현황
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
        <div className="border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs">
          <div className="flex items-center gap-4 flex-wrap">
            <span>
              <span className="text-slate-500 mr-1.5">소속팀</span>
              <strong className="text-[#142952] font-bold">{teamLabel}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">대상월</span>
              <strong className="text-slate-800 font-mono tabular-nums">
                {year}년 {String(monthNum).padStart(2, '0')}월
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-4 tabular-nums">
            <span>
              <span className="text-slate-500 mr-1.5">출력 현장</span>
              <strong className="text-slate-900 font-mono">{siteRows.length}개</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">총 출력일수</span>
              <strong className="text-[#142952] font-mono font-bold">
                {grandTotalDays}일
              </strong>
            </span>
          </div>
        </div>

        {/* Site × Day Matrix Table */}
        <div
          className={`${
            forPdf ? '' : 'overflow-x-auto'
          } border-t-2 border-b-2 border-[#142952] border-x border-x-slate-300`}
        >
          <table
            className={`w-full ${
              forPdf ? 'table-fixed' : 'min-w-[920px]'
            } border-collapse text-[11px]`}
          >
            <thead>
              <tr className="bg-[#F3F6FB] border-b border-slate-400 text-[#142952]">
                <th className="py-1.5 px-1 border-r border-slate-300 w-9 text-center font-bold">
                  순번
                </th>
                <th
                  className={`py-1.5 px-2 border-r border-slate-300 ${
                    forPdf ? 'w-36' : 'w-40'
                  } text-center font-bold`}
                >
                  현장명
                </th>
                {days.map((d) => (
                  <th
                    key={d.day}
                    className={`py-1 px-0.5 border-r border-slate-300 text-center font-mono tabular-nums leading-tight ${
                      d.dow === 0
                        ? 'text-red-600 bg-red-50/40'
                        : d.dow === 6
                          ? 'text-blue-700 bg-blue-50/40'
                          : 'text-[#142952]'
                    }`}
                  >
                    <div className="font-bold">{d.day}</div>
                    <div className="text-[9px] font-sans font-normal opacity-75">
                      {d.label}
                    </div>
                  </th>
                ))}
                <th className="py-1.5 px-1.5 w-12 text-center font-bold bg-[#E5ECF7] text-[#142952]">
                  합계
                </th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: minDisplayRows }).map((_, idx) => {
                const row = siteRows[idx];
                return (
                  <tr
                    key={row?.siteId ?? `empty-${idx}`}
                    className="border-b border-slate-200 h-7 even:bg-[#FAFBFD]"
                  >
                    <td className="py-1 px-1 border-r border-slate-200 text-center font-mono tabular-nums text-slate-400">
                      {row ? idx + 1 : ''}
                    </td>
                    <td className="py-1 px-2 border-r border-slate-200 font-semibold text-slate-800 truncate">
                      {row?.siteName ?? ''}
                    </td>
                    {days.map((d, dayIdx) => {
                      const count = row ? row.dailyCounts[dayIdx] : 0;
                      const names = row ? row.dailyWorkerNames[dayIdx] : [];
                      return (
                        <td
                          key={d.day}
                          title={
                            !forPdf && names.length > 0
                              ? `${row.siteName} (${monthNum}/${d.day}): ${names.join(', ')}`
                              : undefined
                          }
                          className={`py-1 px-0.5 border-r border-slate-200 text-center font-mono tabular-nums ${
                            count > 0
                              ? 'font-bold text-[#142952]'
                              : d.dow === 0
                                ? 'bg-red-50/20 text-slate-300'
                                : d.dow === 6
                                  ? 'bg-blue-50/20 text-slate-300'
                                  : 'text-slate-300'
                          }`}
                        >
                          {count > 0 ? count : ''}
                        </td>
                      );
                    })}
                    <td className="py-1 px-1.5 text-center font-mono font-bold tabular-nums text-[#142952] bg-[#F3F6FB]/70">
                      {row ? row.totalDays : ''}
                    </td>
                  </tr>
                );
              })}

              {/* Daily Totals Summary Row */}
              <tr className="bg-[#E5ECF7] border-t-2 border-[#142952] text-[#142952] font-bold h-8">
                <td className="py-1.5 px-1 border-r border-slate-300 text-center" />
                <td className="py-1.5 px-2 border-r border-slate-300 text-center tracking-widest">
                  합 계
                </td>
                {dailyTotals.map((val, idx) => (
                  <td
                    key={idx}
                    className="py-1.5 px-0.5 border-r border-slate-300 text-center font-mono tabular-nums"
                  >
                    {val > 0 ? val : ''}
                  </td>
                ))}
                <td className="py-1.5 px-1.5 text-center font-mono tabular-nums text-xs">
                  {grandTotalDays}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Bottom Centered Company Logo */}
        <div className="pt-4 pb-1 flex justify-center">
          <img
            src="/assets/aistudio/ness___01057c3d.png"
            alt="(주)네스에프엔씨"
            referrerPolicy="no-referrer"
            className="h-13 sm:h-14 w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}

/**
 * 2장: 현장별 출력일수 · 단가 · 금액 합계
 */
function SiteAmountSummarySheet({
  teamLabel,
  year,
  monthZeroBased,
  siteRows,
  grandTotalDays,
  grandTotalAmount,
  unratedSiteCount,
  showApprovalLine,
  approvalRoles,
  forPdf = false,
}: SheetCommonProps) {
  const monthNum = monthZeroBased + 1;
  const minDisplayRows = Math.max(10, siteRows.length);

  return (
    <div
      className={`print-sheet-card bg-white border border-slate-300 text-slate-900 overflow-hidden ${
        forPdf ? '' : 'rounded-md shadow-[0_2px_12px_rgba(15,23,42,0.06)]'
      }`}
    >
      <div className="h-1.5 bg-[#142952]" />

      <div className={`${forPdf ? 'px-7 py-6' : 'px-4 sm:px-7 py-5 sm:py-6'} space-y-4`}>
        {/* Top Meta, Double-Rule Title & Optional Approval Line */}
        <div className="space-y-2">
          {showApprovalLine ? (
            <div
              className={`flex ${
                forPdf
                  ? 'flex-row items-end justify-between gap-4'
                  : 'flex-col sm:flex-row sm:items-end justify-between gap-3'
              } pb-2`}
            >
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] text-slate-500 font-medium tabular-nums">
                  2장 / 2장 · 현장별 출력일수 및 금액 정산
                </p>
                <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.08em] text-[#142952] leading-snug">
                  {year}년 {monthNum}월 현장별 출력일수 · 단가 · 금액 합계
                </h3>
              </div>
              <div className={forPdf ? 'shrink-0' : 'self-end shrink-0 overflow-x-auto max-w-full'}>
                <ApprovalLineBox roles={approvalRoles} compact />
              </div>
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                  2장 / 2장 · 현장별 출력일수 및 금액 정산
                </span>
              </div>
              <div className="text-center">
                <h3 className="text-lg sm:text-[21px] font-bold tracking-[0.12em] text-[#142952] pb-2">
                  {year}년 {monthNum}월 현장별 출력일수 · 단가 · 금액 합계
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
        <div className="border border-slate-300 bg-[#F8FAFC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs">
          <div className="flex items-center gap-4 flex-wrap">
            <span>
              <span className="text-slate-500 mr-1.5">소속팀</span>
              <strong className="text-[#142952] font-bold">{teamLabel}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">대상월</span>
              <strong className="text-slate-800 font-mono tabular-nums">
                {year}년 {String(monthNum).padStart(2, '0')}월
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-4 tabular-nums">
            <span>
              <span className="text-slate-500 mr-1.5">총 출력일수</span>
              <strong className="text-slate-900 font-mono font-bold">
                {grandTotalDays}일
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              <span className="text-slate-500 mr-1.5">합계 금액</span>
              <strong className="text-[#142952] font-mono font-bold text-sm">
                {formatKrw(grandTotalAmount)}
              </strong>
            </span>
          </div>
        </div>

        {/* Settlement Table */}
        <div
          className={`${
            forPdf ? '' : 'overflow-x-auto'
          } border-t-2 border-b-2 border-[#142952] border-x border-x-slate-300`}
        >
          <table
            className={`w-full ${forPdf ? '' : 'min-w-[600px]'} border-collapse text-xs`}
          >
            <thead>
              <tr className="bg-[#F3F6FB] border-b border-slate-400 text-[#142952]">
                <th className="py-2.5 px-2 border-r border-slate-300 w-14 text-center font-bold">
                  순번
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 text-center font-bold">
                  현장명
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 w-28 text-center font-bold">
                  출력일수
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 w-36 text-center font-bold">
                  단가
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 w-40 text-center font-bold">
                  금액
                </th>
                <th className="py-2.5 px-3 w-36 text-center font-bold">비고</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: minDisplayRows }).map((_, idx) => {
                const row = siteRows[idx];
                return (
                  <tr
                    key={row?.siteId ?? `empty-s2-${idx}`}
                    className="border-b border-slate-200 h-8 even:bg-[#FAFBFD]"
                  >
                    <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono tabular-nums text-slate-400">
                      {row ? idx + 1 : ''}
                    </td>
                    <td className="py-1.5 px-3 border-r border-slate-200 font-semibold text-slate-800">
                      {row?.siteName ?? ''}
                    </td>
                    <td className="py-1.5 px-3 border-r border-slate-200 text-center font-mono font-semibold tabular-nums text-slate-900">
                      {row ? `${row.totalDays.toLocaleString('ko-KR')}일` : ''}
                    </td>
                    <td className="py-1.5 px-3 border-r border-slate-200 text-right font-mono tabular-nums text-slate-700">
                      {row
                        ? row.dailyRate !== null
                          ? formatKrw(row.dailyRate)
                          : '—'
                        : ''}
                    </td>
                    <td className="py-1.5 px-3 border-r border-slate-200 text-right font-mono font-bold tabular-nums text-[#142952]">
                      {row
                        ? row.dailyRate !== null
                          ? formatKrw(row.totalAmount)
                          : '—'
                        : ''}
                    </td>
                    <td className="py-1.5 px-3 text-xs text-slate-500">
                      {row && row.dailyRate === null ? '단가 미등록' : ''}
                    </td>
                  </tr>
                );
              })}

              {/* Grand Total Row */}
              <tr className="bg-[#E5ECF7] border-t-2 border-[#142952] text-[#142952] font-bold h-10">
                <td className="py-2 px-2 border-r border-slate-300 text-center" />
                <td className="py-2 px-3 border-r border-slate-300 text-center tracking-[0.2em]">
                  합 계
                </td>
                <td className="py-2 px-3 border-r border-slate-300 text-center font-mono tabular-nums text-sm">
                  {grandTotalDays.toLocaleString('ko-KR')}일
                </td>
                <td className="py-2 px-3 border-r border-slate-300 text-center text-slate-400">
                  —
                </td>
                <td className="py-2 px-3 border-r border-slate-300 text-right font-mono tabular-nums text-sm">
                  {formatKrw(grandTotalAmount)}
                </td>
                <td className="py-2 px-3 text-[11px] font-medium text-slate-600">
                  {unratedSiteCount > 0 ? `미등록 ${unratedSiteCount}개 현장 제외` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {unratedSiteCount > 0 && (
          <p className="text-[11px] text-slate-500">
            * 일일단가가 미등록된 현장은 현장관리 메뉴에서 일일단가를 입력하면 금액 합계에 자동 반영됩니다.
          </p>
        )}

        {/* Bottom Centered Company Logo */}
        <div className="pt-4 pb-1 flex justify-center">
          <img
            src="/assets/aistudio/ness___01057c3d.png"
            alt="(주)네스에프엔씨"
            referrerPolicy="no-referrer"
            className="h-13 sm:h-14 w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}

export function TeamMonthlyAttendanceModal({
  records,
  sites,
  teams,
  initialYear,
  initialMonth,
  initialTeamId,
  onClose,
}: TeamMonthlyAttendanceModalProps) {
  const [year, setYear] = useState<number>(initialYear);
  const [month, setMonth] = useState<number>(initialMonth);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(initialTeamId);
  const [sheetView, setSheetView] = useState<'both' | 'sheet1' | 'sheet2'>('both');
  const [showApprovalLine, setShowApprovalLine] = useState<boolean>(() =>
    loadSavedApprovalEnabled()
  );
  const [approvalRoles, setApprovalRoles] = useState<string[]>(() =>
    loadSavedApprovalRoles()
  );

  // Off-screen A4 landscape 2-page PDF export state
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

  // Merge registered teams with any team appearing in historical records
  const teamOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) {
      map.set(t.id, t.name);
    }
    for (const r of records) {
      if (r.teamId && !map.has(r.teamId)) {
        map.set(r.teamId, r.teamName || r.teamId);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [teams, records]);

  const teamLabel = useMemo(() => {
    if (selectedTeamId === 'all') return '전체 소속팀';
    return teamOptions.find((t) => t.id === selectedTeamId)?.name || '선택 팀';
  }, [selectedTeamId, teamOptions]);

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const daysInMonth = useMemo(
    () => new Date(year, month + 1, 0).getDate(),
    [year, month]
  );

  // Aggregate records for selected team & month into site-by-day matrix + amount settlement
  const {
    siteRows,
    dailyTotals,
    grandTotalDays,
    grandTotalAmount,
    unratedSiteCount,
  } = useMemo(() => {
    const siteLookup = new Map<string, Site>();
    for (const s of sites) {
      siteLookup.set(s.id, s);
    }

    const rowMap = new Map<string, SiteRowWithTooltips>();
    const totals = Array<number>(daysInMonth).fill(0);

    for (const rec of records) {
      if (!rec.dateKey.startsWith(monthKey)) continue;
      if (selectedTeamId !== 'all' && rec.teamId !== selectedTeamId) continue;

      const dayNum = Number(rec.dateKey.slice(8, 10));
      if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > daysInMonth) continue;

      let row = rowMap.get(rec.siteId);
      if (!row) {
        const siteInfo = siteLookup.get(rec.siteId);
        const dailyRate =
          siteInfo && typeof siteInfo.dailyRate === 'number'
            ? siteInfo.dailyRate
            : null;
        row = {
          siteId: rec.siteId,
          siteName: siteInfo?.name || rec.siteName || '미지정 현장',
          dailyCounts: Array<number>(daysInMonth).fill(0),
          dailyWorkerNames: Array.from({ length: daysInMonth }, () => []),
          totalDays: 0,
          dailyRate,
          totalAmount: 0,
        };
        rowMap.set(rec.siteId, row);
      }

      const dayIdx = dayNum - 1;
      row.dailyCounts[dayIdx] += 1;
      if (rec.workerName) {
        row.dailyWorkerNames[dayIdx].push(rec.workerName);
      }
      row.totalDays += 1;
      totals[dayIdx] += 1;
    }

    const rows = Array.from(rowMap.values())
      .map((row) => ({
        ...row,
        totalAmount:
          row.dailyRate !== null ? row.totalDays * row.dailyRate : 0,
      }))
      .sort((a, b) => {
        if (b.totalDays !== a.totalDays) return b.totalDays - a.totalDays;
        return a.siteName.localeCompare(b.siteName, 'ko');
      });

    let totalDaysSum = 0;
    let totalAmountSum = 0;
    let unratedCount = 0;
    for (const r of rows) {
      totalDaysSum += r.totalDays;
      if (r.dailyRate !== null) {
        totalAmountSum += r.totalAmount;
      } else {
        unratedCount += 1;
      }
    }

    return {
      siteRows: rows,
      dailyTotals: totals,
      grandTotalDays: totalDaysSum,
      grandTotalAmount: totalAmountSum,
      unratedSiteCount: unratedCount,
    };
  }, [records, sites, monthKey, daysInMonth, selectedTeamId]);

  const handlePrevMonth = () => {
    const d = new Date(year, month - 1, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const handleNextMonth = () => {
    const d = new Date(year, month + 1, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  const handleDownloadExcel = () => {
    const monthTag = `${year}년${String(month + 1).padStart(2, '0')}월`;
    const teamTag = sanitizeFileSegment(teamLabel);
    exportTeamMonthlyAttendanceToExcel({
      teamLabel,
      year,
      monthZeroBased: month,
      daysInMonth,
      siteRows,
      dailyTotals,
      grandTotalDays,
      grandTotalAmount,
      showApprovalLine,
      approvalRoles,
      fileName: `네스에프엔씨_월출력현황_${teamTag}_${monthTag}.xlsx`,
    });
  };

  // Run 2-page A4 landscape PDF capture when exportingPdf becomes true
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

        const monthTag = `${year}년${String(month + 1).padStart(2, '0')}월`;
        const teamTag = sanitizeFileSegment(teamLabel);
        await generatePdfFromElements({
          pageElements,
          fileName: `네스에프엔씨_월출력현황_${teamTag}_${monthTag}.pdf`,
          orientation: 'landscape',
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
  }, [exportingPdf, year, month, teamLabel]);

  const commonSheetProps: SheetCommonProps = {
    teamLabel,
    year,
    monthZeroBased: month,
    daysInMonth,
    siteRows,
    dailyTotals,
    grandTotalDays,
    grandTotalAmount,
    unratedSiteCount,
    showApprovalLine,
    approvalRoles,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="소속팀별 월 출력 현황"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[1220px] bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EEF3FA] text-[#142952] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                소속팀별 월 출력 현황 (2장 구성)
              </h2>
              <p className="text-xs text-slate-500 truncate">
                1장: 현장별 일자별 출력현황 · 2장: 현장별 출력일수 · 단가 · 금액 합계
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={siteRows.length === 0}
              onClick={handleDownloadExcel}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" />
              엑셀 다운로드 (.xlsx)
            </button>

            <button
              type="button"
              disabled={siteRows.length === 0 || exportingPdf}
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
                  PDF 저장 (2장)
                </>
              )}
            </button>

            <button
              type="button"
              disabled={siteRows.length === 0}
              onClick={() =>
                printDocumentElement(printContentRef.current, {
                  orientation: 'landscape',
                  title: `${teamLabel} ${year}년 ${month + 1}월 출력 현황`,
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

        {/* Filter & Page Selector Strip */}
        <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
              <span>소속팀</span>
              <select
                aria-label="소속팀 선택"
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-brand-600"
              >
                <option value="all">전체 소속팀</option>
                {teamOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="이전 달"
                className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-bold text-slate-900 font-mono tabular-nums min-w-[96px] text-center">
                {year}년 {month + 1}월
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="다음 달"
                className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'both', label: '전체 2장' },
                { id: 'sheet1', label: '1장: 일자별 현황' },
                { id: 'sheet2', label: '2장: 출력일수·금액' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSheetView(tab.id)}
                className={`min-h-[32px] px-3 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                  sheetView === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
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

        {/* Scrollable 2-Page Document Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70 space-y-6">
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

          {siteRows.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                {teamLabel} · {year}년 {month + 1}월 출퇴근 기록이 없습니다.
              </p>
              <p className="text-xs text-slate-500">
                상단에서 다른 소속팀 또는 다른 월을 선택해 조회해 주세요.
              </p>
            </div>
          ) : (
            <div ref={printContentRef} className="space-y-6">
              {(sheetView === 'both' || sheetView === 'sheet1') && (
                <div className={sheetView === 'both' ? 'print-page-break' : undefined}>
                  <DailyMatrixSheet {...commonSheetProps} />
                </div>
              )}
              {(sheetView === 'both' || sheetView === 'sheet2') && (
                <div>
                  <SiteAmountSummarySheet {...commonSheetProps} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hidden Fixed-Width A4 Landscape Staging Area (2 Pages) for PDF Export */}
      {exportingPdf && (
        <div
          ref={pdfContainerRef}
          aria-hidden="true"
          className="absolute -left-[9999px] top-0 w-[1122px] bg-white pointer-events-none"
        >
          <div data-pdf-page="true" className="w-[1122px] bg-white p-6">
            <DailyMatrixSheet {...commonSheetProps} forPdf />
          </div>
          <div data-pdf-page="true" className="w-[1122px] bg-white p-6">
            <SiteAmountSummarySheet {...commonSheetProps} forPdf />
          </div>
        </div>
      )}
    </div>
  );
}
