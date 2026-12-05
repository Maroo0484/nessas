import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Columns2,
  Download,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import type { WorkOrder, WorkReport } from '../../types/domain';
import {
  computeDocumentSequenceMap,
  formatDongHo,
  formatUnitPart,
} from '../../lib/validation';
import { generatePdfFromElements } from '../../lib/pdfExport';
import { printDocumentPages } from '../../lib/printDocument';
import { WorkOrderDocumentView } from '../shared/WorkOrderDocumentView';
import { WorkReportDocumentView } from '../shared/WorkReportDocumentView';

interface PairedWorkDocumentModalProps {
  orders: WorkOrder[];
  reports: WorkReport[];
  initialOrderId?: string;
  initialReportId?: string;
  initialSiteId?: string;
  onClose: () => void;
}

function normalizeUnitKey(dong: string, ho: string): string {
  const d = (dong || '').replace(/동$/g, '').trim().toLowerCase();
  const h = (ho || '').replace(/호$/g, '').trim().toLowerCase();
  return `${d}::${h}`;
}

function sanitizeFileSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '문서';
}

export function findMatchingReportForOrder(
  order: WorkOrder,
  reports: WorkReport[]
): WorkReport | null {
  const targetUnit = normalizeUnitKey(order.dong, order.ho);
  const sameSiteAndUnit = reports.filter(
    (r) =>
      r.siteId === order.siteId &&
      normalizeUnitKey(r.dong, r.ho) === targetUnit
  );
  if (sameSiteAndUnit.length === 0) return null;
  const exactDate = sameSiteAndUnit.find((r) => r.workDate === order.workDate);
  return exactDate ?? sameSiteAndUnit[0];
}

export function findMatchingOrderForReport(
  report: WorkReport,
  orders: WorkOrder[]
): WorkOrder | null {
  const targetUnit = normalizeUnitKey(report.dong, report.ho);
  const sameSiteAndUnit = orders.filter(
    (o) =>
      o.siteId === report.siteId &&
      normalizeUnitKey(o.dong, o.ho) === targetUnit
  );
  if (sameSiteAndUnit.length === 0) return null;
  const exactDate = sameSiteAndUnit.find((o) => o.workDate === report.workDate);
  return exactDate ?? sameSiteAndUnit[0];
}

export function PairedWorkDocumentModal({
  orders,
  reports,
  initialOrderId,
  initialReportId,
  initialSiteId,
  onClose,
}: PairedWorkDocumentModalProps) {
  const orderSeqMap = useMemo(
    () => computeDocumentSequenceMap(orders),
    [orders]
  );
  const reportSeqMap = useMemo(
    () => computeDocumentSequenceMap(reports),
    [reports]
  );

  const initialPair = useMemo(() => {
    if (initialOrderId) {
      const ord = orders.find((o) => o.id === initialOrderId) ?? null;
      if (ord) {
        const matched = findMatchingReportForOrder(ord, reports);
        const fallback =
          reports.find((r) => r.siteId === ord.siteId) ?? reports[0] ?? null;
        return {
          siteId: ord.siteId,
          orderId: ord.id,
          reportId: matched?.id ?? fallback?.id ?? '',
        };
      }
    }

    if (initialReportId) {
      const rep = reports.find((r) => r.id === initialReportId) ?? null;
      if (rep) {
        const matched = findMatchingOrderForReport(rep, orders);
        const fallback =
          orders.find((o) => o.siteId === rep.siteId) ?? orders[0] ?? null;
        return {
          siteId: rep.siteId,
          orderId: matched?.id ?? fallback?.id ?? '',
          reportId: rep.id,
        };
      }
    }

    const scopedOrders =
      initialSiteId && initialSiteId !== 'all'
        ? orders.filter((o) => o.siteId === initialSiteId)
        : orders;
    const scopedReports =
      initialSiteId && initialSiteId !== 'all'
        ? reports.filter((r) => r.siteId === initialSiteId)
        : reports;

    for (const ord of scopedOrders) {
      const matched = findMatchingReportForOrder(ord, scopedReports);
      if (matched) {
        return {
          siteId: initialSiteId && initialSiteId !== 'all' ? initialSiteId : 'all',
          orderId: ord.id,
          reportId: matched.id,
        };
      }
    }

    return {
      siteId: initialSiteId && initialSiteId !== 'all' ? initialSiteId : 'all',
      orderId: scopedOrders[0]?.id ?? orders[0]?.id ?? '',
      reportId: scopedReports[0]?.id ?? reports[0]?.id ?? '',
    };
  }, [orders, reports, initialOrderId, initialReportId, initialSiteId]);

  const [siteFilter, setSiteFilter] = useState<string>(initialPair.siteId);
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    initialPair.orderId
  );
  const [selectedReportId, setSelectedReportId] = useState<string>(
    initialPair.reportId
  );
  const [exportingPdf, setExportingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stagingRef = useRef<HTMLDivElement | null>(null);

  const siteOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of orders) {
      if (!map.has(o.siteId)) map.set(o.siteId, o.siteName);
    }
    for (const r of reports) {
      if (!map.has(r.siteId)) map.set(r.siteId, r.siteName);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [orders, reports]);

  const visibleOrders = useMemo(() => {
    if (siteFilter === 'all') return orders;
    return orders.filter((o) => o.siteId === siteFilter);
  }, [orders, siteFilter]);

  const visibleReports = useMemo(() => {
    if (siteFilter === 'all') return reports;
    return reports.filter((r) => r.siteId === siteFilter);
  }, [reports, siteFilter]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) ?? null,
    [reports, selectedReportId]
  );

  const handleChangeSiteFilter = (nextSiteId: string) => {
    setSiteFilter(nextSiteId);
    const nextOrders =
      nextSiteId === 'all'
        ? orders
        : orders.filter((o) => o.siteId === nextSiteId);
    const nextReports =
      nextSiteId === 'all'
        ? reports
        : reports.filter((r) => r.siteId === nextSiteId);

    for (const ord of nextOrders) {
      const matched = findMatchingReportForOrder(ord, nextReports);
      if (matched) {
        setSelectedOrderId(ord.id);
        setSelectedReportId(matched.id);
        return;
      }
    }
    setSelectedOrderId(nextOrders[0]?.id ?? '');
    setSelectedReportId(nextReports[0]?.id ?? '');
  };

  const handleSelectOrder = (nextId: string) => {
    setSelectedOrderId(nextId);
    const ord = orders.find((o) => o.id === nextId);
    if (ord) {
      const matched = findMatchingReportForOrder(ord, reports);
      if (matched) {
        setSelectedReportId(matched.id);
      }
    }
  };

  const handleSelectReport = (nextId: string) => {
    setSelectedReportId(nextId);
    const rep = reports.find((r) => r.id === nextId);
    if (rep) {
      const matched = findMatchingOrderForReport(rep, orders);
      if (matched) {
        setSelectedOrderId(matched.id);
      }
    }
  };

  const buildDocumentTitle = () => {
    const primary = selectedOrder ?? selectedReport;
    if (!primary) return '작업지시서_완료확인서';
    return `작업지시서_완료확인서_${sanitizeFileSegment(primary.siteName)}_${sanitizeFileSegment(formatUnitPart(primary.dong, '동'))}_${sanitizeFileSegment(formatUnitPart(primary.ho, '호'))}_${primary.workDate}`;
  };

  const getStagedPages = (): HTMLElement[] => {
    const container = stagingRef.current;
    if (!container) return [];
    return Array.from(
      container.querySelectorAll<HTMLElement>('[data-pdf-page="true"]')
    );
  };

  const handlePrint = () => {
    setError(null);
    const pages = getStagedPages();
    if (pages.length === 0) {
      setError('출력할 작업지시서 또는 완료확인서를 선택해 주세요.');
      return;
    }
    printDocumentPages(pages, {
      twoUpLandscape: true,
      title: buildDocumentTitle(),
    });
  };

  const handleDownloadPdf = async () => {
    if (exportingPdf) return;
    setError(null);
    const pages = getStagedPages();
    if (pages.length === 0) {
      setError('PDF로 저장할 작업지시서 또는 완료확인서를 선택해 주세요.');
      return;
    }
    setExportingPdf(true);
    try {
      await generatePdfFromElements({
        pageElements: pages,
        fileName: `${buildDocumentTitle()}.pdf`,
        twoUpLandscape: true,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'PDF 생성 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const isExactUnitMatch = Boolean(
    selectedOrder &&
      selectedReport &&
      selectedOrder.siteId === selectedReport.siteId &&
      normalizeUnitKey(selectedOrder.dong, selectedOrder.ho) ===
        normalizeUnitKey(selectedReport.dong, selectedReport.ho)
  );

  const canExport = Boolean(selectedOrder || selectedReport);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="작업지시서 · 완료확인서 A4 한 장 좌우 출력"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-[1240px] bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Action Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#142952] text-white flex items-center justify-center shrink-0">
              <Columns2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                작업지시서 + 완료확인서 한 장 출력 (A4 가로 좌·우)
              </h3>
              <p className="text-[11px] text-slate-500">
                왼쪽에 작업지시서, 오른쪽에 완료확인서를 A4 용지 한 장에 나란히 인쇄·PDF 저장합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canExport || exportingPdf}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              {exportingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  PDF 생성 중...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  PDF 저장 (A4 1장)
                </>
              )}
            </button>
            <button
              type="button"
              disabled={!canExport}
              onClick={handlePrint}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#142952] hover:bg-[#0d1c3a] disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              인쇄 (A4 1장)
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

        {/* Document Pair Selectors */}
        <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end shrink-0">
          <div className="md:col-span-3 space-y-1">
            <label
              htmlFor="paired-site-filter"
              className="block text-[11px] font-semibold text-slate-600"
            >
              현장 필터
            </label>
            <select
              id="paired-site-filter"
              value={siteFilter}
              onChange={(e) => handleChangeSiteFilter(e.target.value)}
              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="all">전체 현장</option>
              {siteOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-1">
            <label
              htmlFor="paired-left-order"
              className="block text-[11px] font-semibold text-[#142952]"
            >
              왼쪽 문서 · 작업지시서 ({visibleOrders.length}건)
            </label>
            <select
              id="paired-left-order"
              value={selectedOrderId}
              onChange={(e) => handleSelectOrder(e.target.value)}
              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="">(선택 안 함)</option>
              {visibleOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  [{o.workDate}] {o.siteName} · {formatDongHo(o.dong, o.ho)} (지시 {o.items.length}건)
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="paired-right-report"
                className="block text-[11px] font-semibold text-emerald-800"
              >
                오른쪽 문서 · 완료확인서 ({visibleReports.length}건)
              </label>
              {selectedOrder && selectedReport && (
                <span
                  className={`text-[10px] font-semibold ${
                    isExactUnitMatch ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {isExactUnitMatch
                    ? '동일 세대 매칭됨'
                    : '다른 세대 선택됨'}
                </span>
              )}
            </div>
            <select
              id="paired-right-report"
              value={selectedReportId}
              onChange={(e) => handleSelectReport(e.target.value)}
              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="">(선택 안 함)</option>
              {visibleReports.map((r) => (
                <option key={r.id} value={r.id}>
                  [{r.workDate}] {r.siteName} · {formatDongHo(r.dong, r.ho)} (보수 {r.items.length}건)
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mx-5 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2 shrink-0"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Live Side-by-Side A4 Landscape Preview */}
        <div className="flex-1 overflow-auto bg-slate-100/90 p-4 sm:p-5">
          <div className="mx-auto bg-white border border-slate-300 shadow-sm rounded-md p-4 sm:p-5 max-w-[1160px]">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 relative">
              {/* Visual center fold/cut line on desktop */}
              <div
                aria-hidden="true"
                className="hidden lg:block absolute top-0 bottom-0 left-1/2 -translate-x-1/2 border-l border-dashed border-slate-300 pointer-events-none"
              />

              {/* Left Half: 작업지시서 */}
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-0.5">
                  <span>좌측 · 작업지시서</span>
                  {selectedOrder && (
                    <span className="font-mono text-slate-600">
                      {formatDongHo(selectedOrder.dong, selectedOrder.ho)}
                    </span>
                  )}
                </div>
                {selectedOrder ? (
                  <div className="overflow-x-auto">
                    <WorkOrderDocumentView
                      order={selectedOrder}
                      photos={[]}
                      documentSequence={orderSeqMap.get(selectedOrder.id)}
                      forPdf
                      sectionMode="document-only"
                    />
                  </div>
                ) : (
                  <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50 min-h-[420px] flex items-center justify-center text-xs text-slate-400 p-6 text-center">
                    왼쪽에 배치할 작업지시서를 선택해 주세요.
                  </div>
                )}
              </div>

              {/* Right Half: 완료확인서 */}
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-0.5">
                  <span>우측 · 완료확인서</span>
                  {selectedReport && (
                    <span className="font-mono text-slate-600">
                      {formatDongHo(selectedReport.dong, selectedReport.ho)}
                    </span>
                  )}
                </div>
                {selectedReport ? (
                  <div className="overflow-x-auto">
                    <WorkReportDocumentView
                      report={selectedReport}
                      photos={[]}
                      documentSequence={reportSeqMap.get(selectedReport.id)}
                      forPdf
                      sectionMode="document-only"
                    />
                  </div>
                ) : (
                  <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50 min-h-[420px] flex items-center justify-center text-xs text-slate-400 p-6 text-center">
                    오른쪽에 배치할 완료확인서를 선택해 주세요.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hidden Fixed-Width 794px Staging Area for Crisp A4 Landscape 2-Up Print & PDF */}
      <div
        ref={stagingRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[794px] bg-white pointer-events-none"
      >
        {selectedOrder && (
          <div data-pdf-page="true" className="w-[794px] bg-white p-7">
            <WorkOrderDocumentView
              order={selectedOrder}
              photos={[]}
              documentSequence={orderSeqMap.get(selectedOrder.id)}
              forPdf
              sectionMode="document-only"
            />
          </div>
        )}
        {selectedReport && (
          <div data-pdf-page="true" className="w-[794px] bg-white p-7">
            <WorkReportDocumentView
              report={selectedReport}
              photos={[]}
              documentSequence={reportSeqMap.get(selectedReport.id)}
              forPdf
              sectionMode="document-only"
            />
          </div>
        )}
      </div>
    </div>
  );
}
