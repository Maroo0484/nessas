import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Camera,
  ClipboardCheck,
  Columns2,
  Download,
  Eye,
  FileSpreadsheet,
  ImageDown,
  Loader2,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Site,
  WorkOrder,
  WorkOrderPhoto,
  WorkReport,
} from '../../types/domain';
import {
  deleteWorkOrderByAdmin,
  fetchWorkOrderPhotos,
} from '../../lib/firestoreService';
import { getLocalDateKey } from '../../lib/geo';
import {
  computeDocumentSequenceMap,
  formatDongHo,
  formatUnitPart,
} from '../../lib/validation';
import { exportWorkOrdersToExcel } from '../../lib/excelExport';
import {
  generatePdfFromElements,
  type PdfPageLayout,
} from '../../lib/pdfExport';
import { printDocumentPages } from '../../lib/printDocument';
import {
  exportPhotosToZip,
  type PhotoExportUnitGroup,
} from '../../lib/photoExport';
import { WorkOrderDocumentView } from '../shared/WorkOrderDocumentView';
import {
  PhotoZoomLightbox,
  WorkOrderPhotoViewerModal,
} from '../shared/WorkOrderPhotoViewerModal';
import { PairedWorkDocumentModal } from './PairedWorkDocumentModal';

interface AdminWorkOrdersPanelProps {
  orders: WorkOrder[];
  reports?: WorkReport[];
  sites: Site[];
  loading: boolean;
}

interface PdfOrderEntry {
  order: WorkOrder;
  photos: WorkOrderPhoto[];
}

interface ExportJob {
  mode: 'pdf' | 'print';
  layout: PdfPageLayout;
  entries: PdfOrderEntry[];
  fileName: string;
  printTitle: string;
}

function getCurrentMonthRange(): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(lastDay).padStart(2, '0')}`,
  };
}

function sanitizeFileSegment(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '문서';
}

function isOrderManagerSigned(order: WorkOrder): boolean {
  return Boolean(order.status === 'manager_signed' || order.managerSignature);
}

export function AdminWorkOrdersPanel({
  orders,
  reports = [],
  sites,
  loading,
}: AdminWorkOrdersPanelProps) {
  const todayKey = getLocalDateKey();
  const currentMonth = getCurrentMonthRange();

  const [siteFilter, setSiteFilter] = useState<string>('all');
  const [siteSearch, setSiteSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_manager' | 'manager_signed'
  >('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');

  // Print/PDF layout mode: default 2-up landscape (A4 한 장에 좌우 2장)
  const [pageLayout, setPageLayout] = useState<PdfPageLayout>('two-up-landscape');
  // Optional row selection for printing/exporting specific documents
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  // Paired (작업지시서 좌 + 완료확인서 우) modal state
  const [pairedModalOrderId, setPairedModalOrderId] = useState<string | null>(
    null
  );
  const [pairedModalOpen, setPairedModalOpen] = useState<boolean>(false);

  // Full document preview modal state
  const [viewingOrder, setViewingOrder] = useState<WorkOrder | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState<WorkOrderPhoto[]>([]);
  const [viewingPhotosLoading, setViewingPhotosLoading] = useState(false);
  const [docZoomIndex, setDocZoomIndex] = useState<number | null>(null);

  // Dedicated "사진만 보기" modal state
  const [photoOnlyOrder, setPhotoOnlyOrder] = useState<WorkOrder | null>(null);
  const [photoOnlyList, setPhotoOnlyList] = useState<WorkOrderPhoto[]>([]);
  const [photoOnlyLoading, setPhotoOnlyLoading] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Off-screen A4 Print/PDF rendering queue (Page 1: Document, Page 2+: Photos)
  const [preparingPdf, setPreparingPdf] = useState(false);
  const [exportJob, setExportJob] = useState<ExportJob | null>(null);
  const [pdfProgress, setPdfProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement | null>(null);

  // Batch photo ZIP download state
  const [downloadingPhotos, setDownloadingPhotos] = useState(false);
  const [photoZipProgress, setPhotoZipProgress] = useState<{
    current: number;
    total: number;
    phase: 'fetching' | 'zipping';
  } | null>(null);

  const orderSeqMap = useMemo(
    () => computeDocumentSequenceMap(orders),
    [orders]
  );

  // Load photos when full preview modal opens
  useEffect(() => {
    if (!viewingOrder) {
      setViewingPhotos([]);
      setViewingPhotosLoading(false);
      setDocZoomIndex(null);
      return;
    }
    if (viewingOrder.photoCount <= 0) {
      setViewingPhotos([]);
      setViewingPhotosLoading(false);
      return;
    }

    let cancelled = false;
    setViewingPhotos([]);
    setViewingPhotosLoading(true);
    fetchWorkOrderPhotos(viewingOrder.id)
      .then((list) => {
        if (!cancelled) setViewingPhotos(list);
      })
      .catch(() => {
        if (!cancelled) setViewingPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setViewingPhotosLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [viewingOrder?.id, viewingOrder?.photoCount]);

  // Load photos when "사진만 보기" modal opens
  useEffect(() => {
    if (!photoOnlyOrder) {
      setPhotoOnlyList([]);
      setPhotoOnlyLoading(false);
      return;
    }
    if (photoOnlyOrder.photoCount <= 0) {
      setPhotoOnlyList([]);
      setPhotoOnlyLoading(false);
      return;
    }

    let cancelled = false;
    setPhotoOnlyList([]);
    setPhotoOnlyLoading(true);
    fetchWorkOrderPhotos(photoOnlyOrder.id)
      .then((list) => {
        if (!cancelled) setPhotoOnlyList(list);
      })
      .catch(() => {
        if (!cancelled) setPhotoOnlyList([]);
      })
      .finally(() => {
        if (!cancelled) setPhotoOnlyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [photoOnlyOrder?.id, photoOnlyOrder?.photoCount]);

  // Execute off-screen A4 Print or PDF export once pages are painted
  useEffect(() => {
    if (!exportJob) return;
    let cancelled = false;

    const runExport = async () => {
      try {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (cancelled) return;

        const container = pdfContainerRef.current;
        if (!container) {
          throw new Error('출력 영역을 찾을 수 없습니다.');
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
          throw new Error('출력할 작업지시서가 없습니다.');
        }

        const twoUp = exportJob.layout === 'two-up-landscape';

        if (exportJob.mode === 'print') {
          printDocumentPages(pageElements, {
            twoUpLandscape: twoUp,
            title: exportJob.printTitle,
          });
        } else {
          await generatePdfFromElements({
            pageElements,
            fileName: exportJob.fileName,
            twoUpLandscape: twoUp,
            onProgress: (current, total) => {
              if (!cancelled) {
                setPdfProgress({ current, total });
              }
            },
          });
        }
      } catch (err) {
        if (!cancelled) {
          setPdfError(
            err instanceof Error
              ? err.message
              : '출력 처리 중 오류가 발생했습니다. 다시 시도해 주세요.'
          );
        }
      } finally {
        if (!cancelled) {
          setExportJob(null);
          setPdfProgress(null);
          setPreparingPdf(false);
        }
      }
    };

    void runExport();

    return () => {
      cancelled = true;
    };
  }, [exportJob]);

  const allSiteOptions = useMemo(() => {
    const map = new Map<
      string,
      { siteId: string; siteName: string; count: number }
    >();
    for (const s of sites) {
      map.set(s.id, { siteId: s.id, siteName: s.name, count: 0 });
    }
    for (const ord of orders) {
      const existing = map.get(ord.siteId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(ord.siteId, {
          siteId: ord.siteId,
          siteName: ord.siteName,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.siteName.localeCompare(b.siteName, 'ko');
    });
  }, [sites, orders]);

  const matchedSiteOptions = useMemo(() => {
    const sq = siteSearch.trim().toLowerCase();
    if (!sq) {
      const withOrders = allSiteOptions.filter((item) => item.count > 0);
      return withOrders.length > 0 ? withOrders : allSiteOptions.slice(0, 12);
    }
    return allSiteOptions.filter((item) =>
      item.siteName.toLowerCase().includes(sq)
    );
  }, [allSiteOptions, siteSearch]);

  const selectedSiteOption = useMemo(
    () => allSiteOptions.find((item) => item.siteId === siteFilter) ?? null,
    [allSiteOptions, siteFilter]
  );

  const handleSelectSite = (nextSiteId: string) => {
    setSiteFilter(nextSiteId);
    setSearch('');
  };

  const filteredOrders = useMemo(() => {
    const sq = siteSearch.trim().toLowerCase();
    const tokens =
      siteFilter !== 'all'
        ? search.trim().toLowerCase().split(/\s+/).filter(Boolean)
        : [];

    return orders.filter((ord) => {
      if (siteFilter !== 'all') {
        if (ord.siteId !== siteFilter) return false;
      } else if (sq) {
        if (!ord.siteName.toLowerCase().includes(sq)) return false;
      }

      const signed = isOrderManagerSigned(ord);
      if (statusFilter === 'pending_manager' && signed) return false;
      if (statusFilter === 'manager_signed' && !signed) return false;

      if (startDate && ord.workDate < startDate) return false;
      if (endDate && ord.workDate > endDate) return false;
      if (tokens.length === 0) return true;

      const itemsBlob = ord.items
        .map(
          (i) =>
            `${i.location} ${i.cause} ${i.defectContent} ${i.repairMethod} ${i.unit} ${i.quantity} ${i.note}`
        )
        .join(' ');

      const haystack = [
        ord.dong,
        ord.ho,
        `${ord.dong.replace(/동$/, '')}동`,
        `${ord.ho.replace(/호$/, '')}호`,
        ord.workDate,
        ord.workerNames,
        ord.createdByWorkerName,
        ord.teamName,
        ord.managerName || '',
        signed ? '서명완료' : '서명대기',
        ord.remarks,
        itemsBlob,
      ]
        .join(' ')
        .toLowerCase();

      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [
    orders,
    siteFilter,
    siteSearch,
    statusFilter,
    startDate,
    endDate,
    search,
  ]);

  const totalItemCount = useMemo(
    () => filteredOrders.reduce((acc, ord) => acc + ord.items.length, 0),
    [filteredOrders]
  );

  const totalPhotoCount = useMemo(
    () => filteredOrders.reduce((acc, ord) => acc + (ord.photoCount || 0), 0),
    [filteredOrders]
  );

  const signedCount = filteredOrders.filter((o) =>
    isOrderManagerSigned(o)
  ).length;
  const pendingCount = filteredOrders.length - signedCount;

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    if (val && endDate && val > endDate) setEndDate(val);
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    if (val && startDate && val < startDate) setStartDate(val);
  };

  const isExportingPdf = preparingPdf || Boolean(exportJob);

  const selectedFilteredOrders = useMemo(
    () => filteredOrders.filter((ord) => selectedIds.has(ord.id)),
    [filteredOrders, selectedIds]
  );

  const batchTargetOrders =
    selectedFilteredOrders.length > 0 ? selectedFilteredOrders : filteredOrders;

  const allFilteredSelected =
    filteredOrders.length > 0 &&
    selectedFilteredOrders.length === filteredOrders.length;

  const toggleSelectOrder = (orderId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredOrders.map((o) => o.id)));
    }
  };

  const PHOTOS_PER_PDF_PAGE = 6;

  const handleExportSingle = async (
    ord: WorkOrder,
    mode: 'pdf' | 'print',
    layoutOverride?: PdfPageLayout
  ) => {
    if (isExportingPdf) return;
    const layout = layoutOverride ?? pageLayout;
    setPdfError(null);
    setPreparingPdf(true);
    const estPhotoPages = Math.ceil((ord.photoCount || 0) / PHOTOS_PER_PDF_PAGE);
    setPdfProgress({ current: 1, total: 1 + estPhotoPages });

    try {
      const photos =
        viewingOrder?.id === ord.id && !viewingPhotosLoading
          ? viewingPhotos
          : ord.photoCount > 0
            ? await fetchWorkOrderPhotos(ord.id)
            : [];

      const actualPhotoPages = Math.ceil(photos.length / PHOTOS_PER_PDF_PAGE);
      setPdfProgress({ current: 1, total: 1 + actualPhotoPages });

      const baseTitle = `작업지시서_${sanitizeFileSegment(ord.siteName)}_${sanitizeFileSegment(formatUnitPart(ord.dong, '동'))}_${sanitizeFileSegment(formatUnitPart(ord.ho, '호'))}_${ord.workDate}`;
      setExportJob({
        mode,
        layout,
        entries: [{ order: ord, photos }],
        fileName: `${baseTitle}.pdf`,
        printTitle: `${ord.siteName} ${formatDongHo(ord.dong, ord.ho)} 작업지시서`,
      });
    } catch {
      setPdfError('작업지시서 사진을 불러오는 중 오류가 발생했습니다.');
      setPreparingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleExportBatch = async (mode: 'pdf' | 'print') => {
    if (isExportingPdf || batchTargetOrders.length === 0) return;
    setPdfError(null);
    setPreparingPdf(true);
    setPdfProgress({ current: 0, total: batchTargetOrders.length });

    try {
      const entries: PdfOrderEntry[] = [];
      for (const ord of batchTargetOrders) {
        const photos =
          ord.photoCount > 0 ? await fetchWorkOrderPhotos(ord.id) : [];
        entries.push({ order: ord, photos });
      }

      const siteLabel = selectedSiteOption
        ? sanitizeFileSegment(selectedSiteOption.siteName)
        : '전체현장';
      const dateLabel =
        startDate && endDate
          ? `${startDate}_${endDate}`
          : startDate
            ? `${startDate}_이후`
            : endDate
              ? `${endDate}_이전`
              : todayKey;
      const layoutTag = pageLayout === 'two-up-landscape' ? '_2장모아' : '';
      const fileName = `네스에프엔씨_작업지시서${layoutTag}_${siteLabel}_${dateLabel}.pdf`;
      const totalPages = entries.reduce(
        (acc, e) => acc + 1 + Math.ceil(e.photos.length / PHOTOS_PER_PDF_PAGE),
        0
      );
      setPdfProgress({ current: 1, total: totalPages });
      setExportJob({
        mode,
        layout: pageLayout,
        entries,
        fileName,
        printTitle: `작업지시서 ${siteLabel} (${batchTargetOrders.length}건)`,
      });
    } catch {
      setPdfError('일괄 출력을 위한 사진 로딩에 실패했습니다.');
      setPreparingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleExportExcel = () => {
    if (filteredOrders.length === 0) return;

    const uniqueSiteNames = Array.from(
      new Set(filteredOrders.map((o) => o.siteName).filter(Boolean))
    );
    const siteTitle = selectedSiteOption
      ? selectedSiteOption.siteName
      : uniqueSiteNames.length === 1
        ? uniqueSiteNames[0]
        : '전체 현장';

    const siteFileLabel = selectedSiteOption
      ? sanitizeFileSegment(selectedSiteOption.siteName)
      : uniqueSiteNames.length === 1
        ? sanitizeFileSegment(uniqueSiteNames[0])
        : '전체현장';

    const dateLabel =
      startDate && endDate
        ? `${startDate}_${endDate}`
        : startDate
          ? `${startDate}_이후`
          : endDate
            ? `${endDate}_이전`
            : todayKey;

    exportWorkOrdersToExcel({
      orders: filteredOrders,
      siteTitle,
      startDate,
      endDate,
      fileName: `네스에프엔씨_작업지시서_${siteFileLabel}_${dateLabel}.xlsx`,
    });
  };

  const handleDownloadBatchPhotos = async () => {
    if (downloadingPhotos || totalPhotoCount === 0) return;
    const targets = filteredOrders.filter((ord) => (ord.photoCount ?? 0) > 0);
    if (targets.length === 0) {
      setPdfError('현재 조건에서 다운로드할 첨부 사진이 없습니다.');
      return;
    }

    setPdfError(null);
    setDownloadingPhotos(true);
    setPhotoZipProgress({ current: 0, total: targets.length, phase: 'fetching' });

    try {
      const groups: PhotoExportUnitGroup[] = [];
      for (let i = 0; i < targets.length; i += 1) {
        const ord = targets[i];
        setPhotoZipProgress({
          current: i + 1,
          total: targets.length,
          phase: 'fetching',
        });
        const photos = await fetchWorkOrderPhotos(ord.id);
        if (photos.length > 0) {
          groups.push({
            siteName: ord.siteName,
            workDate: ord.workDate,
            dong: ord.dong,
            ho: ord.ho,
            photos,
          });
        }
      }

      const uniqueSiteNames = Array.from(
        new Set(targets.map((o) => o.siteName).filter(Boolean))
      );
      const siteFileLabel = selectedSiteOption
        ? sanitizeFileSegment(selectedSiteOption.siteName)
        : uniqueSiteNames.length === 1
          ? sanitizeFileSegment(uniqueSiteNames[0])
          : '전체현장';

      const dateLabel =
        startDate && endDate
          ? `${startDate}_${endDate}`
          : startDate
            ? `${startDate}_이후`
            : endDate
              ? `${endDate}_이전`
              : todayKey;

      await exportPhotosToZip({
        groups,
        zipFileName: `네스에프엔씨_작업지시서_사진_${siteFileLabel}_${dateLabel}.zip`,
        onZipStart: () => {
          setPhotoZipProgress({
            current: targets.length,
            total: targets.length,
            phase: 'zipping',
          });
        },
      });
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : '사진 일괄 다운로드 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setDownloadingPhotos(false);
      setPhotoZipProgress(null);
    }
  };

  const handleDelete = async (orderId: string) => {
    setBusyId(orderId);
    try {
      await deleteWorkOrderByAdmin(orderId);
      setConfirmDeleteId(null);
      if (viewingOrder?.id === orderId) {
        setViewingOrder(null);
      }
      if (photoOnlyOrder?.id === orderId) {
        setPhotoOnlyOrder(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Site Name Search & Selection Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={siteSearch}
              onChange={(e) => setSiteSearch(e.target.value)}
              placeholder="현장명 검색 (예: 래미안, 힐스테이트...)"
              aria-label="현장명 검색"
              className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
            />
            {siteSearch && (
              <button
                type="button"
                onClick={() => setSiteSearch('')}
                aria-label="현장명 검색어 지우기"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {selectedSiteOption ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">선택된 현장:</span>
              <span className="font-bold text-timber-800 bg-timber-50 border border-timber-200 rounded-lg px-2.5 py-1">
                {selectedSiteOption.siteName} ({selectedSiteOption.count}건)
              </span>
              <button
                type="button"
                onClick={() => handleSelectSite('all')}
                className="text-slate-500 hover:text-slate-800 underline underline-offset-4"
              >
                전체 보기
              </button>
            </div>
          ) : (
            <span className="text-xs text-slate-500">
              현장을 선택하면 아래 검색창에서 해당 현장 내 세대·하자·비고·담당자 검색이 활성화됩니다.
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => handleSelectSite('all')}
            className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
              siteFilter === 'all'
                ? 'border-timber-600 bg-timber-50 text-timber-800 font-semibold'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
            }`}
          >
            전체 현장 ({orders.length})
          </button>

          {matchedSiteOptions.length === 0 ? (
            <span className="text-xs text-slate-400 px-2">
              &lsquo;{siteSearch}&rsquo;과 일치하는 현장이 없습니다.
            </span>
          ) : (
            matchedSiteOptions.map((item) => (
              <button
                key={item.siteId}
                type="button"
                onClick={() => handleSelectSite(item.siteId)}
                className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                  siteFilter === item.siteId
                    ? 'border-timber-600 bg-timber-50 text-timber-800 font-semibold'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                }`}
              >
                {item.siteName} ({item.count})
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Filters (In-Site Search + Manager Sign Filter) & Export Buttons */}
      <div className="space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                disabled={siteFilter === 'all'}
                value={siteFilter === 'all' ? '' : search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  selectedSiteOption
                    ? `[${selectedSiteOption.siteName}] 동·호수, 하자내용, 비고, 담당자 검색...`
                    : '현장을 먼저 선택하면 해당 현장 내 검색이 가능합니다'
                }
                aria-label="선택한 현장 내 검색"
                className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>

            <select
              aria-label="담당자 서명 상태 필터"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | 'pending_manager' | 'manager_signed'
                )
              }
              className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
            >
              <option value="all">전체 서명 상태</option>
              <option value="pending_manager">담당자 서명대기</option>
              <option value="manager_signed">담당자 서명완료</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* A4 Layout Toggle: 2장 좌우 (default) vs 1장 세로 */}
            <div
              role="group"
              aria-label="출력 용지 배치"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-100 p-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => setPageLayout('two-up-landscape')}
                className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  pageLayout === 'two-up-landscape'
                    ? 'bg-white text-[#142952] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 2장(좌우)
              </button>
              <button
                type="button"
                onClick={() => setPageLayout('single-portrait')}
                className={`min-h-[36px] px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  pageLayout === 'single-portrait'
                    ? 'bg-white text-[#142952] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 1장(세로)
              </button>
            </div>

            <button
              type="button"
              disabled={orders.length === 0 && reports.length === 0}
              onClick={() => {
                setPairedModalOrderId(selectedFilteredOrders[0]?.id ?? null);
                setPairedModalOpen(true);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#142952]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] disabled:opacity-40 text-[#142952] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Columns2 className="w-4 h-4" />
              지시서+확인서 한장
            </button>

            <button
              type="button"
              disabled={batchTargetOrders.length === 0 || isExportingPdf}
              onClick={() => void handleExportBatch('print')}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {selectedFilteredOrders.length > 0
                ? `선택 인쇄 (${selectedFilteredOrders.length}건)`
                : `일괄 인쇄 (${filteredOrders.length}건)`}
            </button>

            <button
              type="button"
              disabled={batchTargetOrders.length === 0 || isExportingPdf}
              onClick={() => void handleExportBatch('pdf')}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {isExportingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  출력 준비 중
                  {pdfProgress && pdfProgress.current > 0
                    ? ` (${pdfProgress.current}/${pdfProgress.total}p)`
                    : '...'}
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  {selectedFilteredOrders.length > 0
                    ? `선택 PDF (${selectedFilteredOrders.length}건)`
                    : `PDF 일괄 출력 (${filteredOrders.length}건)`}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={totalPhotoCount === 0 || downloadingPhotos}
              onClick={() => void handleDownloadBatchPhotos()}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#1D3C85] hover:bg-[#142952] disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {downloadingPhotos ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {photoZipProgress?.phase === 'zipping'
                    ? 'ZIP 파일 생성 중...'
                    : photoZipProgress
                      ? `사진 수집 중 (${photoZipProgress.current}/${photoZipProgress.total}세대)`
                      : '사진 준비 중...'}
                </>
              ) : (
                <>
                  <ImageDown className="w-4 h-4" />
                  사진 일괄 다운로드 ({totalPhotoCount}장)
                </>
              )}
            </button>

            <button
              type="button"
              disabled={filteredOrders.length === 0}
              onClick={handleExportExcel}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              엑셀(.xlsx) 다운로드
            </button>
          </div>
        </div>

        {/* Date Range Picker Row */}
        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
          <span className="text-xs font-semibold text-slate-600 whitespace-nowrap mr-1">
            작성 기간
          </span>
          <div className="inline-flex items-center gap-1.5 flex-wrap">
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="작성 시작일"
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
                aria-label="작성 종료일"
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
              onClick={() => {
                setStartDate(todayKey);
                setEndDate(todayKey);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                startDate === todayKey && endDate === todayKey
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              오늘
            </button>
            <button
              type="button"
              onClick={() => {
                setStartDate(currentMonth.start);
                setEndDate(currentMonth.end);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                startDate === currentMonth.start && endDate === currentMonth.end
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              이번 달
            </button>
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap ${
                !startDate && !endDate
                  ? 'border-timber-600 bg-timber-50 text-timber-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              전체 기간
            </button>
          </div>
        </div>
      </div>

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

      {/* Summary Line */}
      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs text-slate-500 tabular-nums">
        <span>
          작업지시서{' '}
          <strong className="text-slate-900">{filteredOrders.length}세대</strong>{' '}
          (보수 지시{' '}
          <strong className="text-slate-900">{totalItemCount}건</strong> · 첨부
          사진 <strong className="text-[#1D3C85]">{totalPhotoCount}장</strong>)
        </span>
        <span aria-hidden="true">·</span>
        <span className="text-emerald-700 font-medium">
          담당자 서명완료 {signedCount}건
        </span>
        <span aria-hidden="true">·</span>
        <span className="text-amber-700 font-medium">
          서명대기 {pendingCount}건
        </span>
      </div>

      {/* Work Orders Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                등록된 작업지시서가 아직 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                작업자가 스마트폰의 <strong>세대확인 &gt; 작업지시서 추가</strong>
                에서 현장 사진과 함께 등록하면 이곳에 자동 누적됩니다.
              </p>
            </div>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            검색 조건에 맞는 작업지시서가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="전체 작업지시서 선택"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="w-4 h-4 rounded border-slate-300 text-[#142952] focus:ring-[#142952]"
                    />
                  </th>
                  <th className="py-3 px-4">작성일</th>
                  <th className="py-3 px-4">현장명</th>
                  <th className="py-3 px-4">동 · 호수</th>
                  <th className="py-3 px-4">보수 지시 내용</th>
                  <th className="py-3 px-4">비고</th>
                  <th className="py-3 px-4">현장담당자</th>
                  <th className="py-3 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredOrders.map((ord) => {
                  const isBusy = busyId === ord.id;
                  const first = ord.items[0];
                  const isSigned = isOrderManagerSigned(ord);
                  const isSelected = selectedIds.has(ord.id);

                  return (
                    <tr
                      key={ord.id}
                      className={`${
                        isSelected
                          ? 'bg-[#EEF3FA]/60 hover:bg-[#EEF3FA]'
                          : 'hover:bg-slate-50/80'
                      } transition-colors`}
                    >
                      <td className="py-3.5 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          aria-label={`${formatDongHo(ord.dong, ord.ho)} 선택`}
                          checked={isSelected}
                          onChange={() => toggleSelectOrder(ord.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#142952] focus:ring-[#142952]"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {ord.workDate}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800 max-w-[155px] truncate">
                        {ord.siteName}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {formatDongHo(ord.dong, ord.ho)}
                      </td>
                      <td className="py-3.5 px-4 max-w-[220px]">
                        <div className="text-xs font-medium text-slate-800 truncate">
                          {first
                            ? [
                                first.location,
                                first.defectContent,
                                first.repairMethod,
                                first.quantity
                                  ? `${first.quantity}${first.unit || ''}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          지시 {ord.items.length}건 · 확인자: {ord.workerNames}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-[160px]">
                        <p className="text-xs text-slate-600 truncate">
                          {ord.remarks || '—'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                        <span
                          className={
                            isSigned
                              ? 'text-emerald-700 font-semibold'
                              : 'text-amber-700 font-semibold'
                          }
                        >
                          {isSigned
                            ? ord.managerName
                              ? `${ord.managerName} (완료)`
                              : '서명완료'
                            : '서명대기'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === ord.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">
                              삭제할까요?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(ord.id)}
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
                            {ord.photoCount > 0 && (
                              <button
                                type="button"
                                onClick={() => setPhotoOnlyOrder(ord)}
                                aria-label={`${formatDongHo(ord.dong, ord.ho)} 사진만 보기`}
                                className="px-2.5 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                사진 ({ord.photoCount})
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isExportingPdf}
                              onClick={() => void handleExportSingle(ord, 'pdf')}
                              aria-label={`${formatDongHo(ord.dong, ord.ho)} PDF 저장`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewingOrder(ord)}
                              aria-label={`${formatDongHo(ord.dong, ord.ho)} 작업지시서 보기`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              보기
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ord.id)}
                              aria-label={`${formatDongHo(ord.dong, ord.ho)} 삭제`}
                              className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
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

      {/* Dedicated "사진만 보기" Gallery Modal (with Zoom Lightbox) */}
      {photoOnlyOrder && (
        <WorkOrderPhotoViewerModal
          order={photoOnlyOrder}
          photos={photoOnlyList}
          loading={photoOnlyLoading}
          onClose={() => setPhotoOnlyOrder(null)}
        />
      )}

      {/* Official Document Modal with "사진만 보기", PDF Export (photos on back page), Print, and Photo Zoom */}
      {viewingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="작업지시서 상세 보기"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 truncate">
                {viewingOrder.siteName} ·{' '}
                {formatDongHo(viewingOrder.dong, viewingOrder.ho)} 작업지시서
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {viewingOrder.photoCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingOrder;
                      setViewingOrder(null);
                      setPhotoOnlyOrder(target);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-xs font-semibold text-[#142952] inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    사진만 보기
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPairedModalOrderId(viewingOrder.id);
                    setPairedModalOpen(true);
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#142952]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-xs font-semibold text-[#142952] inline-flex items-center gap-1.5"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  지시서+확인서 한장
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf || viewingPhotosLoading}
                  onClick={() => void handleExportSingle(viewingOrder, 'pdf')}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {pageLayout === 'two-up-landscape'
                    ? 'PDF 저장 (2장 좌우)'
                    : 'PDF 저장 (1장 세로)'}
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf || viewingPhotosLoading}
                  onClick={() => void handleExportSingle(viewingOrder, 'print')}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {pageLayout === 'two-up-landscape' ? '인쇄 (2장 좌우)' : '인쇄'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewingOrder(null)}
                  aria-label="닫기"
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div>
                <WorkOrderDocumentView
                  order={viewingOrder}
                  photos={viewingPhotos}
                  documentSequence={orderSeqMap.get(viewingOrder.id)}
                  photosLoading={viewingPhotosLoading}
                  onPhotoClick={(idx) => setDocZoomIndex(idx)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Photo Zoom Lightbox from Document Preview */}
      {viewingOrder && docZoomIndex !== null && viewingPhotos.length > 0 && (
        <PhotoZoomLightbox
          photos={viewingPhotos}
          initialIndex={docZoomIndex}
          title={`${viewingOrder.siteName} · ${formatDongHo(viewingOrder.dong, viewingOrder.ho)}`}
          onClose={() => setDocZoomIndex(null)}
        />
      )}

      {/* Paired Side-by-Side (작업지시서 좌 + 완료확인서 우) A4 Landscape Modal */}
      {pairedModalOpen && (
        <PairedWorkDocumentModal
          orders={orders}
          reports={reports}
          initialOrderId={pairedModalOrderId ?? undefined}
          initialSiteId={siteFilter}
          onClose={() => {
            setPairedModalOpen(false);
            setPairedModalOrderId(null);
          }}
        />
      )}

      {/* Hidden Fixed-Width A4 Staging Area: Page 1 = Work Order, Page 2+ (뒷장) = Photos (6 per page) */}
      {exportJob && (
        <div
          ref={pdfContainerRef}
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 w-[794px] bg-white pointer-events-none"
        >
          {exportJob.entries.map(({ order, photos }) => {
            const photoChunks: WorkOrderPhoto[][] = [];
            for (let i = 0; i < photos.length; i += PHOTOS_PER_PDF_PAGE) {
              photoChunks.push(photos.slice(i, i + PHOTOS_PER_PDF_PAGE));
            }
            return (
              <React.Fragment key={order.id}>
                {/* 앞장 (Page 1): 작업지시서 본문 + 비고 + 현장담당자 서명 */}
                <div data-pdf-page="true" className="w-[794px] bg-white p-7">
                  <WorkOrderDocumentView
                    order={order}
                    photos={photos}
                    documentSequence={orderSeqMap.get(order.id)}
                    forPdf
                    sectionMode="document-only"
                  />
                </div>

                {/* 뒷장 (Page 2+): 첨부 현장 사진 별지 (페이지당 최대 6장) */}
                {photoChunks.map((chunk, chunkIdx) => (
                  <div
                    key={`${order.id}-ph-${chunkIdx}`}
                    data-pdf-page="true"
                    className="w-[794px] bg-white p-7"
                  >
                    <WorkOrderDocumentView
                      order={order}
                      photos={chunk}
                      documentSequence={orderSeqMap.get(order.id)}
                      forPdf
                      sectionMode="photos-only"
                      photoStartIndex={chunkIdx * PHOTOS_PER_PDF_PAGE}
                      totalPhotoCount={photos.length}
                      photoPageLabel={
                        photoChunks.length > 1
                          ? `${chunkIdx + 1}/${photoChunks.length} 페이지`
                          : undefined
                      }
                    />
                  </div>
                ))}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
