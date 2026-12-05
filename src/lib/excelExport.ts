import XLSX from 'xlsx-js-style';
import {
  WORK_REPORT_STATUS_LABEL,
  type WorkOrder,
  type WorkReport,
} from '../types/domain';
import { formatUnitPart } from './validation';

interface ExportWorkReportsExcelParams {
  reports: WorkReport[];
  siteTitle: string;
  startDate: string;
  endDate: string;
  fileName: string;
}

const THIN_BORDER_COLOR = { rgb: 'CBD5E1' };
const HEADER_BORDER_COLOR = { rgb: '64748B' };
const NAVY_BORDER_COLOR = { rgb: '1D3C85' };

const TITLE_STYLE = {
  font: { name: '맑은 고딕', sz: 16, bold: true, color: { rgb: 'FFFFFF' } },
  fill: { patternType: 'solid', fgColor: { rgb: '1D3C85' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'medium', color: NAVY_BORDER_COLOR },
    bottom: { style: 'medium', color: NAVY_BORDER_COLOR },
    left: { style: 'medium', color: NAVY_BORDER_COLOR },
    right: { style: 'medium', color: NAVY_BORDER_COLOR },
  },
};

const META_STYLE = {
  font: { name: '맑은 고딕', sz: 11, bold: true, color: { rgb: '142952' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'F1F5FB' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: {
    top: { style: 'thin', color: HEADER_BORDER_COLOR },
    bottom: { style: 'thin', color: HEADER_BORDER_COLOR },
    left: { style: 'thin', color: HEADER_BORDER_COLOR },
    right: { style: 'thin', color: HEADER_BORDER_COLOR },
  },
};

const COLUMN_HEADER_STYLE = {
  font: { name: '맑은 고딕', sz: 10.5, bold: true, color: { rgb: '142952' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'D6E4F5' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: {
    top: { style: 'thin', color: HEADER_BORDER_COLOR },
    bottom: { style: 'medium', color: NAVY_BORDER_COLOR },
    left: { style: 'thin', color: HEADER_BORDER_COLOR },
    right: { style: 'thin', color: HEADER_BORDER_COLOR },
  },
};

function makeDataCellStyle(isEvenRow: boolean, align: 'left' | 'center') {
  return {
    font: { name: '맑은 고딕', sz: 10, color: { rgb: '0F172A' } },
    fill: {
      patternType: 'solid',
      fgColor: { rgb: isEvenRow ? 'FAFBFD' : 'FFFFFF' },
    },
    alignment: { horizontal: align, vertical: 'center', wrapText: true },
    border: {
      top: { style: 'thin', color: THIN_BORDER_COLOR },
      bottom: { style: 'thin', color: THIN_BORDER_COLOR },
      left: { style: 'thin', color: THIN_BORDER_COLOR },
      right: { style: 'thin', color: THIN_BORDER_COLOR },
    },
  };
}

function toDotDate(dateStr: string): string {
  return dateStr.replace(/-/g, '.');
}

function resolvePeriodLabel(
  reports: WorkReport[],
  startDate: string,
  endDate: string
): string {
  const sortedDates = reports
    .map((r) => r.workDate)
    .filter(Boolean)
    .sort();
  const effectiveStart = startDate || sortedDates[0] || '';
  const effectiveEnd = endDate || sortedDates[sortedDates.length - 1] || '';

  if (effectiveStart && effectiveEnd) {
    return `${toDotDate(effectiveStart)} ~ ${toDotDate(effectiveEnd)} 까지`;
  }
  if (effectiveStart) {
    return `${toDotDate(effectiveStart)} ~ 까지`;
  }
  if (effectiveEnd) {
    return `~ ${toDotDate(effectiveEnd)} 까지`;
  }
  return '전체 기간';
}

function buildStyledSheet(params: {
  titleText: string;
  metaText: string;
  headers: string[];
  colWidths: number[];
  centerColIndices: Set<number>;
  rows: Array<Array<string | number>>;
}): XLSX.WorkSheet {
  const { titleText, metaText, headers, colWidths, centerColIndices, rows } =
    params;
  const colCount = headers.length;

  const aoa: Array<Array<string | number>> = [
    [titleText, ...Array(colCount - 1).fill('')],
    [metaText, ...Array(colCount - 1).fill('')],
    headers,
    ...rows,
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Merge Row 1 (작업완료 내역서) and Row 2 (현장명 / 작업기간) across full width
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } },
  ];

  // Column widths
  ws['!cols'] = colWidths.map((wch) => ({ wch }));

  // Row heights
  ws['!rows'] = [
    { hpt: 34 }, // Row 1: Title
    { hpt: 25 }, // Row 2: Site & Period
    { hpt: 25 }, // Row 3: Column Headers (1번 메뉴)
    ...rows.map(() => ({ hpt: 21 })),
  ];

  // Apply styles to every cell including merged spans
  for (let c = 0; c < colCount; c += 1) {
    const titleAddr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[titleAddr]) ws[titleAddr] = { t: 's', v: '' };
    ws[titleAddr].s = TITLE_STYLE;

    const metaAddr = XLSX.utils.encode_cell({ r: 1, c });
    if (!ws[metaAddr]) ws[metaAddr] = { t: 's', v: '' };
    ws[metaAddr].s = META_STYLE;

    const headerAddr = XLSX.utils.encode_cell({ r: 2, c });
    if (!ws[headerAddr]) ws[headerAddr] = { t: 's', v: '' };
    ws[headerAddr].s = COLUMN_HEADER_STYLE;
  }

  for (let r = 0; r < rows.length; r += 1) {
    const excelRowIdx = r + 3;
    const isEven = r % 2 === 1;
    for (let c = 0; c < colCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: excelRowIdx, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      const align = centerColIndices.has(c) ? 'center' : 'left';
      ws[addr].s = makeDataCellStyle(isEven, align);
    }
  }

  return ws;
}

/**
 * Generates and downloads a styled 2-sheet Excel (.xlsx) work completion report
 * with titled header banner, site/period info row, and colored column headers.
 */
export function exportWorkReportsToExcel({
  reports,
  siteTitle,
  startDate,
  endDate,
  fileName,
}: ExportWorkReportsExcelParams): void {
  if (reports.length === 0) return;

  const periodLabel = resolvePeriodLabel(reports, startDate, endDate);
  const metaText = `현장명 : ${siteTitle}     작업기간 : ${periodLabel}`;

  // Sheet 1: 보수항목별 내역
  const detailHeaders = [
    '순번',
    '작업일',
    '현장명',
    '동',
    '호수',
    '완료처리건',
    '위치',
    '원인',
    '하자내용',
    '보수방법',
    '단위',
    '수량',
    '비고',
    '작업자',
    '세대주 성함',
    '세대주 서명',
    '현장담당자',
    '담당자 확인',
  ];

  const detailRows: Array<Array<string | number>> = [];
  let rowSeq = 1;
  for (const rep of reports) {
    for (const item of rep.items) {
      detailRows.push([
        rowSeq,
        rep.workDate,
        rep.siteName,
        formatUnitPart(rep.dong, '동'),
        formatUnitPart(rep.ho, '호'),
        rep.completedCount ?? 1,
        item.location,
        item.cause,
        item.defectContent,
        item.repairMethod,
        item.unit,
        item.quantity,
        item.note,
        rep.workerNames,
        rep.residentName || '',
        rep.residentSignature ? '서명완료' : '미서명',
        rep.managerName || '',
        WORK_REPORT_STATUS_LABEL[rep.status],
      ]);
      rowSeq += 1;
    }
  }

  const detailSheet = buildStyledSheet({
    titleText: '작업완료 내역서',
    metaText,
    headers: detailHeaders,
    colWidths: [7, 12, 22, 10, 10, 11, 12, 14, 22, 18, 8, 8, 22, 18, 12, 12, 12, 18],
    centerColIndices: new Set([0, 1, 3, 4, 5, 10, 11, 14, 15, 16, 17]),
    rows: detailRows,
  });

  // Sheet 2: 세대별 완료확인서
  const summaryHeaders = [
    '순번',
    '작업일',
    '현장명',
    '동',
    '호수',
    '완료처리건',
    '보수 항목 수',
    '대표 하자내용',
    '작업자',
    '소속팀',
    '세대주 성함',
    '세대주 서명',
    '현장담당자',
    '담당자 확인',
  ];

  const summaryRows: Array<Array<string | number>> = reports.map((rep, idx) => [
    idx + 1,
    rep.workDate,
    rep.siteName,
    formatUnitPart(rep.dong, '동'),
    formatUnitPart(rep.ho, '호'),
    rep.completedCount ?? 1,
    rep.items.length,
    rep.items
      .map((i) => i.defectContent)
      .filter(Boolean)
      .join(', '),
    rep.workerNames,
    rep.teamName,
    rep.residentName || '',
    rep.residentSignature ? '서명완료' : '미서명',
    rep.managerName || '',
    WORK_REPORT_STATUS_LABEL[rep.status],
  ]);

  const summarySheet = buildStyledSheet({
    titleText: '작업완료 내역서',
    metaText,
    headers: summaryHeaders,
    colWidths: [7, 12, 22, 10, 10, 11, 12, 32, 18, 14, 12, 12, 12, 18],
    centerColIndices: new Set([0, 1, 3, 4, 5, 6, 9, 10, 11, 12, 13]),
    rows: summaryRows,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, detailSheet, '보수항목별 내역');
  XLSX.utils.book_append_sheet(wb, summarySheet, '세대별 완료확인서');

  XLSX.writeFile(wb, fileName);
}

interface ExportWorkOrdersExcelParams {
  orders: WorkOrder[];
  siteTitle: string;
  startDate: string;
  endDate: string;
  fileName: string;
}

export function exportWorkOrdersToExcel({
  orders,
  siteTitle,
  startDate,
  endDate,
  fileName,
}: ExportWorkOrdersExcelParams): void {
  if (orders.length === 0) return;

  const sortedDates = orders
    .map((o) => o.workDate)
    .filter(Boolean)
    .sort();
  const effectiveStart = startDate || sortedDates[0] || '';
  const effectiveEnd = endDate || sortedDates[sortedDates.length - 1] || '';
  const periodLabel =
    effectiveStart && effectiveEnd
      ? `${toDotDate(effectiveStart)} ~ ${toDotDate(effectiveEnd)} 까지`
      : '전체 기간';
  const metaText = `현장명 : ${siteTitle}     작업기간 : ${periodLabel}`;

  const headers = [
    '순번',
    '작성일',
    '현장명',
    '동',
    '호수',
    '위치',
    '원인',
    '하자내용',
    '보수방법',
    '단위',
    '수량',
    '항목 비고',
    '종합 비고',
    '사진 수',
    '확인자(작업자)',
    '현장담당자',
    '담당자 서명',
  ];

  const rows: Array<Array<string | number>> = [];
  let rowSeq = 1;
  for (const order of orders) {
    const managerSigned = Boolean(
      order.status === 'manager_signed' || order.managerSignature
    );
    const managerStatusLabel = managerSigned ? '서명완료' : '서명대기';

    if (order.items.length === 0) {
      rows.push([
        rowSeq,
        order.workDate,
        order.siteName,
        formatUnitPart(order.dong, '동'),
        formatUnitPart(order.ho, '호'),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        order.remarks,
        `${order.photoCount}장`,
        order.workerNames,
        order.managerName || '',
        managerStatusLabel,
      ]);
      rowSeq += 1;
    } else {
      for (const item of order.items) {
        rows.push([
          rowSeq,
          order.workDate,
          order.siteName,
          formatUnitPart(order.dong, '동'),
          formatUnitPart(order.ho, '호'),
          item.location,
          item.cause,
          item.defectContent,
          item.repairMethod,
          item.unit,
          item.quantity,
          item.note,
          order.remarks,
          `${order.photoCount}장`,
          order.workerNames,
          order.managerName || '',
          managerStatusLabel,
        ]);
        rowSeq += 1;
      }
    }
  }

  const sheet = buildStyledSheet({
    titleText: '작업지시서 내역서',
    metaText,
    headers,
    colWidths: [7, 12, 22, 10, 10, 12, 14, 22, 18, 8, 8, 20, 28, 10, 18, 13, 12],
    centerColIndices: new Set([0, 1, 3, 4, 9, 10, 13, 15, 16]),
    rows,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, '작업지시서 내역');
  XLSX.writeFile(wb, fileName);
}

export interface TeamMonthlySiteRow {
  siteId: string;
  siteName: string;
  dailyCounts: number[]; // length === daysInMonth (index 0 => day 1)
  totalDays: number;
  dailyRate: number | null;
  totalAmount: number;
}

export interface ExportTeamMonthlyAttendanceParams {
  teamLabel: string;
  year: number;
  monthZeroBased: number;
  daysInMonth: number;
  siteRows: TeamMonthlySiteRow[];
  dailyTotals: number[];
  grandTotalDays: number;
  grandTotalAmount: number;
  showApprovalLine?: boolean;
  approvalRoles?: string[];
  fileName: string;
}

const TOTAL_ROW_STYLE = (align: 'left' | 'center' | 'right', numFmt?: string) => ({
  font: { name: '맑은 고딕', sz: 10.5, bold: true, color: { rgb: '142952' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'E5ECF7' } },
  alignment: { horizontal: align, vertical: 'center' },
  ...(numFmt ? { numFmt } : {}),
  border: {
    top: { style: 'medium', color: NAVY_BORDER_COLOR },
    bottom: { style: 'medium', color: NAVY_BORDER_COLOR },
    left: { style: 'thin', color: HEADER_BORDER_COLOR },
    right: { style: 'thin', color: HEADER_BORDER_COLOR },
  },
});

function makeStyledNumericCell(
  isEvenRow: boolean,
  align: 'left' | 'center' | 'right',
  bold = false,
  numFmt?: string
) {
  return {
    font: {
      name: '맑은 고딕',
      sz: 10,
      bold,
      color: { rgb: bold ? '142952' : '0F172A' },
    },
    fill: {
      patternType: 'solid',
      fgColor: { rgb: isEvenRow ? 'FAFBFD' : 'FFFFFF' },
    },
    alignment: { horizontal: align, vertical: 'center', wrapText: true },
    ...(numFmt ? { numFmt } : {}),
    border: {
      top: { style: 'thin', color: THIN_BORDER_COLOR },
      bottom: { style: 'thin', color: THIN_BORDER_COLOR },
      left: { style: 'thin', color: THIN_BORDER_COLOR },
      right: { style: 'thin', color: THIN_BORDER_COLOR },
    },
  };
}

const APPROVAL_HEADER_STYLE = {
  font: { name: '맑은 고딕', sz: 9.5, bold: true, color: { rgb: '142952' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'F3F6FB' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: {
    top: { style: 'thin', color: NAVY_BORDER_COLOR },
    bottom: { style: 'thin', color: HEADER_BORDER_COLOR },
    left: { style: 'thin', color: NAVY_BORDER_COLOR },
    right: { style: 'thin', color: NAVY_BORDER_COLOR },
  },
};

const APPROVAL_STAMP_STYLE = {
  font: { name: '맑은 고딕', sz: 9.5, color: { rgb: '0F172A' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'thin', color: HEADER_BORDER_COLOR },
    bottom: { style: 'thin', color: NAVY_BORDER_COLOR },
    left: { style: 'thin', color: NAVY_BORDER_COLOR },
    right: { style: 'thin', color: NAVY_BORDER_COLOR },
  },
};

function sanitizeApprovalRoles(roles?: string[]): string[] {
  const cleaned = (roles ?? [])
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
    .slice(0, 8);
  return cleaned.length > 0 ? cleaned : ['담당', '팀장', '부장', '대표이사'];
}

function applyExcelApprovalBlock(params: {
  ws: XLSX.WorkSheet;
  merges: XLSX.Range[];
  startRow: number;
  colCount: number;
  roles: string[];
  spanPerRole?: number;
}): number {
  const { ws, merges, startRow, colCount, roles, spanPerRole = 1 } = params;
  const totalColsNeeded = 1 + roles.length * spanPerRole;
  const startCol = Math.max(0, colCount - totalColsNeeded);
  let maxUsedCol = colCount - 1;

  // Vertical "결재" label merged over 2 rows
  merges.push({
    s: { r: startRow, c: startCol },
    e: { r: startRow + 1, c: startCol },
  });
  const labelTopAddr = XLSX.utils.encode_cell({ r: startRow, c: startCol });
  const labelBotAddr = XLSX.utils.encode_cell({ r: startRow + 1, c: startCol });
  ws[labelTopAddr] = { t: 's', v: '결\n재', s: APPROVAL_HEADER_STYLE };
  ws[labelBotAddr] = {
    t: 's',
    v: '',
    s: {
      ...APPROVAL_HEADER_STYLE,
      border: {
        ...APPROVAL_HEADER_STYLE.border,
        bottom: { style: 'thin', color: NAVY_BORDER_COLOR },
      },
    },
  };

  for (let i = 0; i < roles.length; i += 1) {
    const roleStartCol = startCol + 1 + i * spanPerRole;
    const roleEndCol = roleStartCol + spanPerRole - 1;
    if (roleEndCol > maxUsedCol) {
      maxUsedCol = roleEndCol;
    }

    if (roleEndCol > roleStartCol) {
      merges.push({
        s: { r: startRow, c: roleStartCol },
        e: { r: startRow, c: roleEndCol },
      });
      merges.push({
        s: { r: startRow + 1, c: roleStartCol },
        e: { r: startRow + 1, c: roleEndCol },
      });
    }

    for (let c = roleStartCol; c <= roleEndCol; c += 1) {
      const hAddr = XLSX.utils.encode_cell({ r: startRow, c });
      ws[hAddr] = {
        t: 's',
        v: c === roleStartCol ? roles[i] : '',
        s: APPROVAL_HEADER_STYLE,
      };
      const bAddr = XLSX.utils.encode_cell({ r: startRow + 1, c });
      ws[bAddr] = { t: 's', v: '', s: APPROVAL_STAMP_STYLE };
    }
  }

  // Expand sheet !ref if approval block spans past existing table columns (e.g. 7-8 roles on a 6-col sheet)
  if (ws['!ref'] && maxUsedCol >= colCount) {
    const decoded = XLSX.utils.decode_range(ws['!ref']);
    if (maxUsedCol > decoded.e.c) {
      decoded.e.c = maxUsedCol;
      ws['!ref'] = XLSX.utils.encode_range(decoded);
    }
  }

  return maxUsedCol + 1;
}

/**
 * Exports a 2-sheet styled Excel (.xlsx) workbook for Team Monthly Attendance:
 * - Sheet 1: 현장별 일자별 출력현황 (1일 ~ 말일 매트릭스 + 합계)
 * - Sheet 2: 현장별 출력일수 · 단가 · 금액 합계
 */
export function exportTeamMonthlyAttendanceToExcel({
  teamLabel,
  year,
  monthZeroBased,
  daysInMonth,
  siteRows,
  dailyTotals,
  grandTotalDays,
  grandTotalAmount,
  showApprovalLine = false,
  approvalRoles,
  fileName,
}: ExportTeamMonthlyAttendanceParams): void {
  const monthNum = monthZeroBased + 1;
  const monthLabel = `${year}년 ${monthNum}월`;
  const effectiveRoles = sanitizeApprovalRoles(approvalRoles);
  const approvalOffset = showApprovalLine ? 2 : 0;

  // ---------- Sheet 1: 현장별 일자별 출력현황 ----------
  const dayHeaders = Array.from({ length: daysInMonth }, (_, i) => `${i + 1}일`);
  const s1Headers = ['순번', '현장명', ...dayHeaders, '합계'];
  const s1ColCount = s1Headers.length;
  const s1Meta = `소속팀 : ${teamLabel}     대상월 : ${monthLabel}     현장 수 : ${siteRows.length}개     총 출력일수 : ${grandTotalDays}일`;

  const s1DataRows: Array<Array<string | number>> = siteRows.map((row, idx) => [
    idx + 1,
    row.siteName,
    ...row.dailyCounts.map((c) => (c > 0 ? c : '')),
    row.totalDays,
  ]);
  const s1TotalRow: Array<string | number> = [
    '',
    '합계',
    ...dailyTotals.map((c) => (c > 0 ? c : '')),
    grandTotalDays,
  ];

  const s1Aoa: Array<Array<string | number>> = [
    [`${teamLabel} ${monthLabel} 현장별 일자별 출력현황`, ...Array(s1ColCount - 1).fill('')],
    ...(showApprovalLine
      ? [Array(s1ColCount).fill(''), Array(s1ColCount).fill('')]
      : []),
    [s1Meta, ...Array(s1ColCount - 1).fill('')],
    s1Headers,
    ...s1DataRows,
    s1TotalRow,
  ];

  const s1MetaRow = 1 + approvalOffset;
  const s1HeaderRow = 2 + approvalOffset;
  const s1DataStartRow = 3 + approvalOffset;

  const ws1 = XLSX.utils.aoa_to_sheet(s1Aoa);
  const s1Merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: s1ColCount - 1 } },
    { s: { r: s1MetaRow, c: 0 }, e: { r: s1MetaRow, c: s1ColCount - 1 } },
  ];
  if (showApprovalLine) {
    applyExcelApprovalBlock({
      ws: ws1,
      merges: s1Merges,
      startRow: 1,
      colCount: s1ColCount,
      roles: effectiveRoles,
      spanPerRole: 2,
    });
  }
  ws1['!merges'] = s1Merges;
  ws1['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    ...Array.from({ length: daysInMonth }, () => ({ wch: 4.8 })),
    { wch: 8 },
  ];
  ws1['!rows'] = [
    { hpt: 32 },
    ...(showApprovalLine ? [{ hpt: 21 }, { hpt: 44 }] : []),
    { hpt: 24 },
    { hpt: 24 },
    ...s1DataRows.map(() => ({ hpt: 21 })),
    { hpt: 24 },
  ];

  for (let c = 0; c < s1ColCount; c += 1) {
    const tAddr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws1[tAddr]) ws1[tAddr] = { t: 's', v: '' };
    ws1[tAddr].s = TITLE_STYLE;

    const mAddr = XLSX.utils.encode_cell({ r: s1MetaRow, c });
    if (!ws1[mAddr]) ws1[mAddr] = { t: 's', v: '' };
    ws1[mAddr].s = META_STYLE;

    const hAddr = XLSX.utils.encode_cell({ r: s1HeaderRow, c });
    if (!ws1[hAddr]) ws1[hAddr] = { t: 's', v: '' };
    if (c >= 2 && c < s1ColCount - 1) {
      const dayNum = c - 1;
      const dow = new Date(year, monthZeroBased, dayNum).getDay();
      const dayColor = dow === 0 ? 'B91C1C' : dow === 6 ? '1D4ED8' : '142952';
      ws1[hAddr].s = {
        ...COLUMN_HEADER_STYLE,
        font: { ...COLUMN_HEADER_STYLE.font, sz: 9.5, color: { rgb: dayColor } },
      };
    } else {
      ws1[hAddr].s = COLUMN_HEADER_STYLE;
    }
  }

  for (let r = 0; r < s1DataRows.length; r += 1) {
    const excelRow = r + s1DataStartRow;
    const isEven = r % 2 === 1;
    for (let c = 0; c < s1ColCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: excelRow, c });
      if (!ws1[addr]) ws1[addr] = { t: 's', v: '' };
      if (c === 1) {
        ws1[addr].s = makeStyledNumericCell(isEven, 'left');
      } else if (c === s1ColCount - 1) {
        ws1[addr].s = makeStyledNumericCell(isEven, 'center', true, '#,##0');
      } else {
        ws1[addr].s = makeStyledNumericCell(isEven, 'center');
      }
    }
  }

  const s1TotalRowIdx = s1DataRows.length + s1DataStartRow;
  for (let c = 0; c < s1ColCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: s1TotalRowIdx, c });
    if (!ws1[addr]) ws1[addr] = { t: 's', v: '' };
    ws1[addr].s = TOTAL_ROW_STYLE(
      c === 1 ? 'center' : 'center',
      c === s1ColCount - 1 ? '#,##0' : undefined
    );
  }

  // ---------- Sheet 2: 현장별 출력일수 · 단가 · 금액 합계 ----------
  const s2Headers = ['순번', '현장명', '출력일수', '단가', '금액', '비고'];
  const s2ColCount = s2Headers.length;
  const s2Meta = `소속팀 : ${teamLabel}     대상월 : ${monthLabel}     총 출력일수 : ${grandTotalDays}일     합계 금액 : ${grandTotalAmount.toLocaleString('ko-KR')}원`;

  const s2DataRows: Array<Array<string | number>> = siteRows.map((row, idx) => [
    idx + 1,
    row.siteName,
    row.totalDays,
    row.dailyRate !== null ? row.dailyRate : '',
    row.dailyRate !== null ? row.totalAmount : '',
    row.dailyRate === null ? '단가 미등록' : '',
  ]);

  const s2TotalRow: Array<string | number> = [
    '',
    '합계',
    grandTotalDays,
    '',
    grandTotalAmount,
    '',
  ];

  const s2Aoa: Array<Array<string | number>> = [
    [`${teamLabel} ${monthLabel} 현장별 출력일수·단가·금액 합계`, ...Array(s2ColCount - 1).fill('')],
    ...(showApprovalLine
      ? [Array(s2ColCount).fill(''), Array(s2ColCount).fill('')]
      : []),
    [s2Meta, ...Array(s2ColCount - 1).fill('')],
    s2Headers,
    ...s2DataRows,
    s2TotalRow,
  ];

  const s2MetaRow = 1 + approvalOffset;
  const s2HeaderRow = 2 + approvalOffset;
  const s2DataStartRow = 3 + approvalOffset;

  const ws2 = XLSX.utils.aoa_to_sheet(s2Aoa);
  const s2Merges: XLSX.Range[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: s2ColCount - 1 } },
    { s: { r: s2MetaRow, c: 0 }, e: { r: s2MetaRow, c: s2ColCount - 1 } },
  ];
  let s2EffectiveCols = s2ColCount;
  if (showApprovalLine) {
    s2EffectiveCols = applyExcelApprovalBlock({
      ws: ws2,
      merges: s2Merges,
      startRow: 1,
      colCount: s2ColCount,
      roles: effectiveRoles,
      spanPerRole: 1,
    });
  }
  ws2['!merges'] = s2Merges;
  ws2['!cols'] = [
    { wch: 8 },
    { wch: 28 },
    { wch: 13 },
    { wch: 16 },
    { wch: 18 },
    { wch: 20 },
    ...Array.from({ length: Math.max(0, s2EffectiveCols - s2ColCount) }, () => ({ wch: 11 })),
  ];
  ws2['!rows'] = [
    { hpt: 32 },
    ...(showApprovalLine ? [{ hpt: 21 }, { hpt: 44 }] : []),
    { hpt: 24 },
    { hpt: 24 },
    ...s2DataRows.map(() => ({ hpt: 22 })),
    { hpt: 25 },
  ];

  for (let c = 0; c < s2ColCount; c += 1) {
    const tAddr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws2[tAddr]) ws2[tAddr] = { t: 's', v: '' };
    ws2[tAddr].s = TITLE_STYLE;

    const mAddr = XLSX.utils.encode_cell({ r: s2MetaRow, c });
    if (!ws2[mAddr]) ws2[mAddr] = { t: 's', v: '' };
    ws2[mAddr].s = META_STYLE;

    const hAddr = XLSX.utils.encode_cell({ r: s2HeaderRow, c });
    if (!ws2[hAddr]) ws2[hAddr] = { t: 's', v: '' };
    ws2[hAddr].s = COLUMN_HEADER_STYLE;
  }

  for (let r = 0; r < s2DataRows.length; r += 1) {
    const excelRow = r + s2DataStartRow;
    const isEven = r % 2 === 1;
    for (let c = 0; c < s2ColCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: excelRow, c });
      if (!ws2[addr]) ws2[addr] = { t: 's', v: '' };
      if (c === 0) {
        ws2[addr].s = makeStyledNumericCell(isEven, 'center');
      } else if (c === 1 || c === 5) {
        ws2[addr].s = makeStyledNumericCell(isEven, 'left');
      } else if (c === 2) {
        ws2[addr].s = makeStyledNumericCell(isEven, 'center', true, '#,##0');
      } else if (c === 3) {
        ws2[addr].s = makeStyledNumericCell(isEven, 'right', false, '#,##0');
      } else if (c === 4) {
        ws2[addr].s = makeStyledNumericCell(isEven, 'right', true, '#,##0');
      }
    }
  }

  const s2TotalRowIdx = s2DataRows.length + s2DataStartRow;
  for (let c = 0; c < s2ColCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: s2TotalRowIdx, c });
    if (!ws2[addr]) ws2[addr] = { t: 's', v: '' };
    if (c === 2) {
      ws2[addr].s = TOTAL_ROW_STYLE('center', '#,##0');
    } else if (c === 4) {
      ws2[addr].s = TOTAL_ROW_STYLE('right', '#,##0');
    } else {
      ws2[addr].s = TOTAL_ROW_STYLE('center');
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, '현장별 일자별 출력현황');
  XLSX.utils.book_append_sheet(wb, ws2, '현장별 출력일수 및 금액');
  XLSX.writeFile(wb, fileName);
}

export interface DailyAttendanceSiteSummaryRow {
  rowKey: string;
  siteId: string;
  siteName: string;
  teamId: string;
  teamName: string;
  workerCount: number;
  workerNames: string[];
  dailyRate: number | null;
  totalAmount: number;
}

export interface DailyAttendanceWorkerRow {
  dateKey: string;
  teamName: string;
  workerName: string;
  siteName: string;
  checkInLabel: string;
  checkOutLabel: string;
  durationLabel: string;
  statusLabel: string;
  checkOutByAdmin?: boolean;
  dailyRate: number | null;
}

export interface ExportDailyAttendanceParams {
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
  showApprovalLine?: boolean;
  approvalRoles?: string[];
  fileName: string;
}

const SECTION_TITLE_STYLE = {
  font: { name: '맑은 고딕', sz: 10.5, bold: true, color: { rgb: '142952' } },
  fill: { patternType: 'solid', fgColor: { rgb: 'EEF3FA' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: {
    top: { style: 'medium', color: NAVY_BORDER_COLOR },
    bottom: { style: 'thin', color: HEADER_BORDER_COLOR },
    left: { style: 'thin', color: HEADER_BORDER_COLOR },
    right: { style: 'thin', color: HEADER_BORDER_COLOR },
  },
};

/**
 * Exports a single-sheet styled Excel (.xlsx) workbook for Daily Attendance Output Status
 * so the approval line, Section 1 (팀·현장별 요약), and Section 2 (작업자별 상세) all appear together on one sheet.
 */
export function exportDailyAttendanceToExcel({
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
  showApprovalLine = false,
  approvalRoles,
  fileName,
}: ExportDailyAttendanceParams): void {
  const effectiveRoles = sanitizeApprovalRoles(approvalRoles);
  const colCount = 9; // Unified 9-column grid: 순번, 소속팀, 현장명, 인원/출력자, 출력자(출근/퇴근/근무), 일일단가/상태, 금액합계/일일단가
  const unratedSiteCount = new Set(
    siteRows.filter((r) => r.dailyRate === null).map((r) => r.siteId)
  ).size;

  const metaText = `기준일자 : ${dateLabel}     소속팀 : ${teamLabel}     현장 : ${siteLabel}     총 출력인원 : ${totalWorkers}명 (출근중 ${checkedInCount}명 / 퇴근완료 ${checkedOutCount}명)     일일 금액 합계 : ${totalAmount.toLocaleString('ko-KR')}원`;

  const totalSummaryNote =
    unratedSiteCount > 0
      ? `총 출력인원 ${totalWorkers}명 (단가 미등록 ${unratedSiteCount}개 현장 제외)`
      : `총 출력인원 ${totalWorkers}명`;

  const aoa: Array<Array<string | number>> = [];
  const rowHeights: Array<{ hpt: number }> = [];
  const merges: XLSX.Range[] = [];

  // Row 0: Document Title
  aoa.push([`${dateLabel} 일일 출력 현황`, ...Array(colCount - 1).fill('')]);
  rowHeights.push({ hpt: 32 });
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } });

  // Optional Approval Line (Rows 1..2)
  if (showApprovalLine) {
    aoa.push(Array(colCount).fill(''));
    aoa.push(Array(colCount).fill(''));
    rowHeights.push({ hpt: 21 }, { hpt: 44 });
  }

  // Metadata Bar Row
  const metaRow = aoa.length;
  aoa.push([metaText, ...Array(colCount - 1).fill('')]);
  rowHeights.push({ hpt: 24 });
  merges.push({ s: { r: metaRow, c: 0 }, e: { r: metaRow, c: colCount - 1 } });

  // ---------- Section 1: 소속팀 · 현장별 일일 출력 요약 ----------
  const s1TitleRow = aoa.length;
  aoa.push([
    `1. 소속팀 · 현장별 일일 출력 요약 (${uniqueSiteCount}개 현장)`,
    ...Array(colCount - 1).fill(''),
  ]);
  rowHeights.push({ hpt: 23 });
  merges.push({ s: { r: s1TitleRow, c: 0 }, e: { r: s1TitleRow, c: colCount - 1 } });

  const s1HeaderRow = aoa.length;
  aoa.push(['순번', '소속팀', '현장명', '인원', '출력자', '', '', '일일단가', '금액 합계']);
  rowHeights.push({ hpt: 24 });
  merges.push({ s: { r: s1HeaderRow, c: 4 }, e: { r: s1HeaderRow, c: 6 } });

  const s1DataStartRow = aoa.length;
  for (let i = 0; i < siteRows.length; i += 1) {
    const row = siteRows[i];
    const rowIdx = aoa.length;
    aoa.push([
      i + 1,
      row.teamName,
      row.siteName,
      row.workerCount,
      row.workerNames.join(', '),
      '',
      '',
      row.dailyRate !== null ? row.dailyRate : '—',
      row.dailyRate !== null ? row.totalAmount : '—',
    ]);
    rowHeights.push({ hpt: 22 });
    merges.push({ s: { r: rowIdx, c: 4 }, e: { r: rowIdx, c: 6 } });
  }

  const s1TotalRow = aoa.length;
  aoa.push([
    '',
    '합 계',
    `${uniqueSiteCount}개 현장`,
    workerRows.length,
    totalSummaryNote,
    '',
    '',
    totalAmount,
    '',
  ]);
  rowHeights.push({ hpt: 25 });
  merges.push({ s: { r: s1TotalRow, c: 4 }, e: { r: s1TotalRow, c: 6 } });
  merges.push({ s: { r: s1TotalRow, c: 7 }, e: { r: s1TotalRow, c: 8 } });

  // Spacer Row between Section 1 & Section 2
  aoa.push(Array(colCount).fill(''));
  rowHeights.push({ hpt: 12 });

  // ---------- Section 2: 작업자별 출퇴근 상세 내역 ----------
  const s2TitleRow = aoa.length;
  aoa.push([
    `2. 작업자별 출퇴근 상세 내역 (${workerRows.length}명)`,
    ...Array(colCount - 1).fill(''),
  ]);
  rowHeights.push({ hpt: 23 });
  merges.push({ s: { r: s2TitleRow, c: 0 }, e: { r: s2TitleRow, c: colCount - 1 } });

  const s2HeaderRow = aoa.length;
  aoa.push([
    '순번',
    '소속팀',
    '현장명',
    '출력자',
    '출근 시각',
    '퇴근 시각',
    '근무 시간',
    '상태',
    '일일단가',
  ]);
  rowHeights.push({ hpt: 24 });

  const s2DataStartRow = aoa.length;
  for (let i = 0; i < workerRows.length; i += 1) {
    const row = workerRows[i];
    aoa.push([
      i + 1,
      row.teamName,
      row.siteName,
      row.workerName,
      row.checkInLabel,
      row.checkOutLabel,
      row.durationLabel,
      row.statusLabel,
      row.dailyRate !== null ? row.dailyRate : '—',
    ]);
    rowHeights.push({ hpt: 21 });
  }

  const s2TotalRow = aoa.length;
  aoa.push([
    '',
    '합 계',
    `${uniqueSiteCount}개 현장`,
    workerRows.length,
    `총 출력인원 ${totalWorkers}명`,
    '',
    '',
    totalAmount,
    '',
  ]);
  rowHeights.push({ hpt: 25 });
  merges.push({ s: { r: s2TotalRow, c: 4 }, e: { r: s2TotalRow, c: 6 } });
  merges.push({ s: { r: s2TotalRow, c: 7 }, e: { r: s2TotalRow, c: 8 } });

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  if (showApprovalLine) {
    applyExcelApprovalBlock({
      ws,
      merges,
      startRow: 1,
      colCount,
      roles: effectiveRoles,
      spanPerRole: 1,
    });
  }

  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 7 },  // 순번
    { wch: 20 }, // 소속팀
    { wch: 24 }, // 현장명
    { wch: 12 }, // 인원 / 출력자
    { wch: 11 }, // 출력자(1) / 출근 시각
    { wch: 11 }, // 출력자(2) / 퇴근 시각
    { wch: 13 }, // 출력자(3) / 근무 시간
    { wch: 14 }, // 일일단가 / 상태
    { wch: 16 }, // 금액 합계 / 일일단가
  ];
  ws['!rows'] = rowHeights;

  // Page setup: A4 Portrait, Fit all columns onto 1 page wide
  (ws as Record<string, unknown>)['!pageSetup'] = {
    paperSize: 9,
    orientation: 'portrait',
    fitToWidth: 1,
    fitToHeight: 1,
  };
  (ws as Record<string, unknown>)['!margins'] = {
    left: 0.35,
    right: 0.35,
    top: 0.4,
    bottom: 0.4,
    header: 0.2,
    footer: 0.2,
  };

  // Style Title, Meta, Section Titles, and Column Headers
  for (let c = 0; c < colCount; c += 1) {
    const tAddr = XLSX.utils.encode_cell({ r: 0, c });
    if (!ws[tAddr]) ws[tAddr] = { t: 's', v: '' };
    ws[tAddr].s = TITLE_STYLE;

    const mAddr = XLSX.utils.encode_cell({ r: metaRow, c });
    if (!ws[mAddr]) ws[mAddr] = { t: 's', v: '' };
    ws[mAddr].s = META_STYLE;

    const s1tAddr = XLSX.utils.encode_cell({ r: s1TitleRow, c });
    if (!ws[s1tAddr]) ws[s1tAddr] = { t: 's', v: '' };
    ws[s1tAddr].s = SECTION_TITLE_STYLE;

    const s1hAddr = XLSX.utils.encode_cell({ r: s1HeaderRow, c });
    if (!ws[s1hAddr]) ws[s1hAddr] = { t: 's', v: '' };
    ws[s1hAddr].s = COLUMN_HEADER_STYLE;

    const s2tAddr = XLSX.utils.encode_cell({ r: s2TitleRow, c });
    if (!ws[s2tAddr]) ws[s2tAddr] = { t: 's', v: '' };
    ws[s2tAddr].s = SECTION_TITLE_STYLE;

    const s2hAddr = XLSX.utils.encode_cell({ r: s2HeaderRow, c });
    if (!ws[s2hAddr]) ws[s2hAddr] = { t: 's', v: '' };
    ws[s2hAddr].s = COLUMN_HEADER_STYLE;
  }

  // Style Section 1 Data Rows
  for (let r = 0; r < siteRows.length; r += 1) {
    const excelRow = s1DataStartRow + r;
    const isEven = r % 2 === 1;
    const row = siteRows[r];
    for (let c = 0; c < colCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: excelRow, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      if (c === 0 || c === 1) {
        ws[addr].s = makeStyledNumericCell(isEven, 'center');
      } else if (c === 3) {
        ws[addr].s = makeStyledNumericCell(isEven, 'center', true, '#,##0"명"');
      } else if (c === 7) {
        ws[addr].s =
          row.dailyRate !== null
            ? makeStyledNumericCell(isEven, 'right', false, '#,##0"원"')
            : makeStyledNumericCell(isEven, 'center');
      } else if (c === 8) {
        ws[addr].s =
          row.dailyRate !== null
            ? makeStyledNumericCell(isEven, 'right', true, '#,##0"원"')
            : makeStyledNumericCell(isEven, 'center');
      } else {
        ws[addr].s = makeStyledNumericCell(isEven, 'left');
      }
    }
  }

  // Style Section 1 Total Row
  for (let c = 0; c < colCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: s1TotalRow, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    if (c === 3) {
      ws[addr].s = TOTAL_ROW_STYLE('center', '#,##0"명"');
    } else if (c >= 4 && c <= 6) {
      ws[addr].s = TOTAL_ROW_STYLE('left');
    } else if (c >= 7) {
      ws[addr].s = TOTAL_ROW_STYLE('right', '#,##0"원"');
    } else {
      ws[addr].s = TOTAL_ROW_STYLE('center');
    }
  }

  // Style Section 2 Data Rows
  for (let r = 0; r < workerRows.length; r += 1) {
    const excelRow = s2DataStartRow + r;
    const isEven = r % 2 === 1;
    const row = workerRows[r];
    for (let c = 0; c < colCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: excelRow, c });
      if (!ws[addr]) ws[addr] = { t: 's', v: '' };
      if (c === 8) {
        ws[addr].s =
          row.dailyRate !== null
            ? makeStyledNumericCell(isEven, 'right', false, '#,##0"원"')
            : makeStyledNumericCell(isEven, 'center');
      } else if (c === 2) {
        ws[addr].s = makeStyledNumericCell(isEven, 'left');
      } else {
        ws[addr].s = makeStyledNumericCell(isEven, 'center');
      }
      if (row.checkOutByAdmin) {
        ws[addr].s = {
          ...ws[addr].s,
          fill: { patternType: 'solid', fgColor: { rgb: 'F5F3FF' } },
          ...(c === 5 || c === 7
            ? {
                font: {
                  ...ws[addr].s.font,
                  bold: true,
                  color: { rgb: '6D28D9' },
                },
              }
            : {}),
        };
      }
    }
  }

  // Style Section 2 Total Row
  for (let c = 0; c < colCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: s2TotalRow, c });
    if (!ws[addr]) ws[addr] = { t: 's', v: '' };
    if (c === 3) {
      ws[addr].s = TOTAL_ROW_STYLE('center', '#,##0"명"');
    } else if (c >= 4 && c <= 6) {
      ws[addr].s = TOTAL_ROW_STYLE('left');
    } else if (c >= 7) {
      ws[addr].s = TOTAL_ROW_STYLE('right', '#,##0"원"');
    } else {
      ws[addr].s = TOTAL_ROW_STYLE('center');
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '일일 출력 현황');
  XLSX.writeFile(wb, fileName);
}


