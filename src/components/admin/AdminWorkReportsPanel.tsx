import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  Camera,
  Columns2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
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
  WorkReport,
  WorkReportPhoto,
} from '../../types/domain';
import {
  deleteWorkReportByAdmin,
  fetchWorkReportPhotos,
} from '../../lib/firestoreService';
import { getLocalDateKey } from '../../lib/geo';
import {
  computeDocumentSequenceMap,
  formatDongHo,
  formatUnitPart,
} from '../../lib/validation';
import { exportWorkReportsToExcel } from '../../lib/excelExport';
import {
  generatePdfFromElements,
  type PdfPageLayout,
} from '../../lib/pdfExport';
import { printDocumentPages } from '../../lib/printDocument';
import {
  exportPhotosToZip,
  type PhotoExportUnitGroup,
} from '../../lib/photoExport';
import {
  PhotoZoomLightbox,
  WorkReportPhotoViewerModal,
} from '../shared/WorkOrderPhotoViewerModal';
import { WorkReportDocumentView } from '../shared/WorkReportDocumentView';
import { PairedWorkDocumentModal } from './PairedWorkDocumentModal';

interface AdminWorkReportsPanelProps {
  reports: WorkReport[];
  orders?: WorkOrder[];
  sites: Site[];
  loading: boolean;
}

interface PdfReportEntry {
  report: WorkReport;
  photos: WorkReportPhoto[];
}

interface ExportJob {
  mode: 'pdf' | 'print';
  layout: PdfPageLayout;
  entries: PdfReportEntry[];
  fileName: string;
  printTitle: string;
}

const PHOTOS_PER_PDF_PAGE = 6;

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

export function AdminWorkReportsPanel({
  reports,
  orders = [],
  sites,
  loading,
}: AdminWorkReportsPanelProps) {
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
  const [pairedModalReportId, setPairedModalReportId] = useState<string | null>(
    null
  );
  const [pairedModalOpen, setPairedModalOpen] = useState<boolean>(false);

  const [viewingReport, setViewingReport] = useState<WorkReport | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState<WorkReportPhoto[]>([]);
  const [viewingPhotosLoading, setViewingPhotosLoading] = useState(false);
  const [docZoomIndex, setDocZoomIndex] = useState<number | null>(null);

  const [photoOnlyReport, setPhotoOnlyReport] = useState<WorkReport | null>(null);
  const [photoOnlyList, setPhotoOnlyList] = useState<WorkReportPhoto[]>([]);
  const [photoOnlyLoading, setPhotoOnlyLoading] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Off-screen A4 Print/PDF rendering queue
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

  const reportSeqMap = useMemo(
    () => computeDocumentSequenceMap(reports),
    [reports]
  );

  // Load photos when viewing a single 완료 확인서
  useEffect(() => {
    setDocZoomIndex(null);
    if (!viewingReport || (viewingReport.photoCount ?? 0) <= 0) {
      setViewingPhotos([]);
      setViewingPhotosLoading(false);
      return;
    }
    let cancelled = false;
    setViewingPhotosLoading(true);
    fetchWorkReportPhotos(viewingReport.id)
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
  }, [viewingReport]);

  // Load photos when opening "사진만 보기" modal
  useEffect(() => {
    if (!photoOnlyReport || (photoOnlyReport.photoCount ?? 0) <= 0) {
      setPhotoOnlyList([]);
      setPhotoOnlyLoading(false);
      return;
    }
    let cancelled = false;
    setPhotoOnlyLoading(true);
    fetchWorkReportPhotos(photoOnlyReport.id)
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
  }, [photoOnlyReport]);

  useEffect(() => {
    if (!exportJob) return;
    let cancelled = false;

    const runExport = async () => {
      try {
        // Wait two frames so off-screen A4 container & embedded photo images are painted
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
          throw new Error('출력할 완료 확인서가 없습니다.');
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
          setPreparingPdf(false);
          setPdfProgress(null);
        }
      }
    };

    void runExport();

    return () => {
      cancelled = true;
    };
  }, [exportJob]);

  // Combine all registered sites + sites appearing in reports with report counts
  const allSiteOptions = useMemo(() => {
    const map = new Map<
      string,
      { siteId: string; siteName: string; count: number }
    >();
    for (const s of sites) {
      map.set(s.id, { siteId: s.id, siteName: s.name, count: 0 });
    }
    for (const rep of reports) {
      const existing = map.get(rep.siteId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(rep.siteId, {
          siteId: rep.siteId,
          siteName: rep.siteName,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.siteName.localeCompare(b.siteName, 'ko');
    });
  }, [sites, reports]);

  const matchedSiteOptions = useMemo(() => {
    const sq = siteSearch.trim().toLowerCase();
    if (!sq) {
      // Show sites that have reports first; if none, show first 12 sites
      const withReports = allSiteOptions.filter((item) => item.count > 0);
      return withReports.length > 0 ? withReports : allSiteOptions.slice(0, 12);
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

  const filteredReports = useMemo(() => {
    const sq = siteSearch.trim().toLowerCase();
    const q = siteFilter !== 'all' ? search.trim().toLowerCase() : '';

    return reports.filter((rep) => {
      if (siteFilter !== 'all') {
        if (rep.siteId !== siteFilter) return false;
      } else if (sq) {
        if (!rep.siteName.toLowerCase().includes(sq)) return false;
      }

      if (statusFilter !== 'all' && rep.status !== statusFilter) return false;
      if (startDate && rep.workDate < startDate) return false;
      if (endDate && rep.workDate > endDate) return false;
      if (!q) return true;

      const itemsBlob = rep.items
        .map(
          (i) =>
            `${i.location} ${i.cause} ${i.defectContent} ${i.repairMethod} ${i.unit} ${i.quantity} ${i.note}`
        )
        .join(' ')
        .toLowerCase();

      return (
        rep.dong.toLowerCase().includes(q) ||
        rep.ho.toLowerCase().includes(q) ||
        formatDongHo(rep.dong, rep.ho).toLowerCase().includes(q) ||
        rep.workerNames.toLowerCase().includes(q) ||
        (rep.residentName || '').toLowerCase().includes(q) ||
        rep.managerName.toLowerCase().includes(q) ||
        itemsBlob.includes(q)
      );
    });
  }, [reports, siteFilter, siteSearch, statusFilter, startDate, endDate, search]);

  const totalItemCount = useMemo(
    () => filteredReports.reduce((acc, rep) => acc + rep.items.length, 0),
    [filteredReports]
  );

  const totalPhotoCount = useMemo(
    () => filteredReports.reduce((acc, rep) => acc + (rep.photoCount || 0), 0),
    [filteredReports]
  );

  const signedCount = filteredReports.filter(
    (r) => r.status === 'manager_signed'
  ).length;
  const pendingCount = filteredReports.length - signedCount;

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    if (val && endDate && val > endDate) setEndDate(val);
  };

  const handleEndDateChange = (val: string) => {
    setEndDate(val);
    if (val && startDate && val < startDate) setStartDate(val);
  };

  const isExportingPdf = preparingPdf || Boolean(exportJob);

  const selectedFilteredReports = useMemo(
    () => filteredReports.filter((rep) => selectedIds.has(rep.id)),
    [filteredReports, selectedIds]
  );

  const batchTargetReports =
    selectedFilteredReports.length > 0
      ? selectedFilteredReports
      : filteredReports;

  const allFilteredSelected =
    filteredReports.length > 0 &&
    selectedFilteredReports.length === filteredReports.length;

  const toggleSelectReport = (reportId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(reportId)) {
        next.delete(reportId);
      } else {
        next.add(reportId);
      }
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredReports.map((r) => r.id)));
    }
  };

  const handleExportSingle = async (
    rep: WorkReport,
    mode: 'pdf' | 'print',
    layoutOverride?: PdfPageLayout
  ) => {
    if (isExportingPdf) return;
    const layout = layoutOverride ?? pageLayout;
    setPdfError(null);
    setPreparingPdf(true);
    const estPhotoPages = Math.ceil((rep.photoCount || 0) / PHOTOS_PER_PDF_PAGE);
    setPdfProgress({ current: 1, total: 1 + estPhotoPages });

    try {
      const photos =
        viewingReport?.id === rep.id && !viewingPhotosLoading
          ? viewingPhotos
          : (rep.photoCount ?? 0) > 0
            ? await fetchWorkReportPhotos(rep.id)
            : [];

      const actualPhotoPages = Math.ceil(photos.length / PHOTOS_PER_PDF_PAGE);
      setPdfProgress({ current: 1, total: 1 + actualPhotoPages });

      const baseTitle = `완료확인서_${sanitizeFileSegment(rep.siteName)}_${sanitizeFileSegment(formatUnitPart(rep.dong, '동'))}_${sanitizeFileSegment(formatUnitPart(rep.ho, '호'))}_${rep.workDate}`;
      setExportJob({
        mode,
        layout,
        entries: [{ report: rep, photos }],
        fileName: `${baseTitle}.pdf`,
        printTitle: `${rep.siteName} ${formatDongHo(rep.dong, rep.ho)} 완료확인서`,
      });
    } catch {
      setPdfError('완료 확인서 사진을 불러오는 중 오류가 발생했습니다.');
      setPreparingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleExportBatch = async (mode: 'pdf' | 'print') => {
    if (isExportingPdf || batchTargetReports.length === 0) return;
    setPdfError(null);
    setPreparingPdf(true);
    setPdfProgress({ current: 0, total: batchTargetReports.length });

    try {
      const entries: PdfReportEntry[] = [];
      for (const rep of batchTargetReports) {
        const photos =
          (rep.photoCount ?? 0) > 0 ? await fetchWorkReportPhotos(rep.id) : [];
        entries.push({ report: rep, photos });
      }

      const selectedSiteObj = sites.find((s) => s.id === siteFilter);
      const siteLabel = selectedSiteObj
        ? sanitizeFileSegment(selectedSiteObj.name)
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
      const fileName = `네스에프엔씨_완료확인서${layoutTag}_${siteLabel}_${dateLabel}.pdf`;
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
        printTitle: `완료확인서 ${siteLabel} (${batchTargetReports.length}건)`,
      });
    } catch {
      setPdfError('일괄 출력을 위한 사진 로딩에 실패했습니다.');
      setPreparingPdf(false);
      setPdfProgress(null);
    }
  };

  const handleExportExcel = () => {
    if (filteredReports.length === 0) return;

    const uniqueSiteNames = Array.from(
      new Set(filteredReports.map((r) => r.siteName).filter(Boolean))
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

    exportWorkReportsToExcel({
      reports: filteredReports,
      siteTitle,
      startDate,
      endDate,
      fileName: `네스에프엔씨_작업완료내역서_${siteFileLabel}_${dateLabel}.xlsx`,
    });
  };

  const handleDownloadBatchPhotos = async () => {
    if (downloadingPhotos || totalPhotoCount === 0) return;
    const targets = filteredReports.filter((rep) => (rep.photoCount ?? 0) > 0);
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
        const rep = targets[i];
        setPhotoZipProgress({
          current: i + 1,
          total: targets.length,
          phase: 'fetching',
        });
        const photos = await fetchWorkReportPhotos(rep.id);
        if (photos.length > 0) {
          groups.push({
            siteName: rep.siteName,
            workDate: rep.workDate,
            dong: rep.dong,
            ho: rep.ho,
            photos,
          });
        }
      }

      const uniqueSiteNames = Array.from(
        new Set(targets.map((r) => r.siteName).filter(Boolean))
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
        zipFileName: `네스에프엔씨_완료확인서_사진_${siteFileLabel}_${dateLabel}.zip`,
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

  const handleDelete = async (reportId: string) => {
    setBusyId(reportId);
    try {
      await deleteWorkReportByAdmin(reportId);
      setConfirmDeleteId(null);
      if (viewingReport?.id === reportId) {
        setViewingReport(null);
      }
      if (photoOnlyReport?.id === reportId) {
        setPhotoOnlyReport(null);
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
              현장을 선택하면 아래 검색창에서 해당 현장 내 세대·하자 검색이 활성화됩니다.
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
            전체 현장 ({reports.length})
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

      {/* Main Filters (In-Site Search) & Export Buttons (PDF + Excel) */}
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
                    ? `[${selectedSiteOption.siteName}] 동·호수, 하자내용, 세대주, 작업자 검색...`
                    : '현장을 먼저 선택하면 해당 현장 내 검색이 가능합니다'
                }
                aria-label="선택한 현장 내 검색"
                className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
              />
            </div>

            <select
              aria-label="서명 상태 필터"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | 'pending_manager' | 'manager_signed'
                )
              }
              className="min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-700"
            >
              <option value="all">전체 서명 상태</option>
              <option value="pending_manager">현장담당자 서명대기</option>
              <option value="manager_signed">완료확인 서명완료</option>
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
                setPairedModalReportId(selectedFilteredReports[0]?.id ?? null);
                setPairedModalOpen(true);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#142952]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] disabled:opacity-40 text-[#142952] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Columns2 className="w-4 h-4" />
              지시서+확인서 한장
            </button>

            <button
              type="button"
              disabled={batchTargetReports.length === 0 || isExportingPdf}
              onClick={() => void handleExportBatch('print')}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {selectedFilteredReports.length > 0
                ? `선택 인쇄 (${selectedFilteredReports.length}건)`
                : `일괄 인쇄 (${filteredReports.length}건)`}
            </button>

            <button
              type="button"
              disabled={batchTargetReports.length === 0 || isExportingPdf}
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
                  {selectedFilteredReports.length > 0
                    ? `선택 PDF (${selectedFilteredReports.length}건)`
                    : `PDF 일괄 출력 (${filteredReports.length}건)`}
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
              disabled={filteredReports.length === 0}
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
            작업 기간
          </span>
          <div className="inline-flex items-center gap-1.5 flex-wrap">
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                aria-label="작업 시작일"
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
                aria-label="작업 종료일"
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
          완료 확인서{' '}
          <strong className="text-slate-900">{filteredReports.length}세대</strong>{' '}
          (총 보수 항목{' '}
          <strong className="text-slate-900">{totalItemCount}건</strong>
          {totalPhotoCount > 0 ? (
            <>
              {' '}· 첨부 사진{' '}
              <strong className="text-[#1D3C85]">{totalPhotoCount}장</strong>
            </>
          ) : null}
          )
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

      {/* Reports Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                등록된 완료 확인서가 아직 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                작업자가 스마트폰의 <strong>작업진행 &gt; 작업 추가</strong>에서
                완료 확인서를 등록하면 현장별 리스트로 자동 누적됩니다.
              </p>
            </div>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            검색 조건에 맞는 완료 확인서가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="전체 완료 확인서 선택"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="w-4 h-4 rounded border-slate-300 text-[#142952] focus:ring-[#142952]"
                    />
                  </th>
                  <th className="py-3 px-4">작업일</th>
                  <th className="py-3 px-4">현장명</th>
                  <th className="py-3 px-4">동 · 호수</th>
                  <th className="py-3 px-4">보수 내역</th>
                  <th className="py-3 px-4">작업자</th>
                  <th className="py-3 px-4">세대주</th>
                  <th className="py-3 px-4">현장담당자</th>
                  <th className="py-3 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredReports.map((rep) => {
                  const isBusy = busyId === rep.id;
                  const first = rep.items[0];
                  const isSigned = rep.status === 'manager_signed';
                  const isSelected = selectedIds.has(rep.id);

                  return (
                    <tr
                      key={rep.id}
                      className={`${
                        isSelected
                          ? 'bg-[#EEF3FA]/60 hover:bg-[#EEF3FA]'
                          : 'hover:bg-slate-50/80'
                      } transition-colors`}
                    >
                      <td className="py-3.5 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          aria-label={`${formatDongHo(rep.dong, rep.ho)} 선택`}
                          checked={isSelected}
                          onChange={() => toggleSelectReport(rep.id)}
                          className="w-4 h-4 rounded border-slate-300 text-[#142952] focus:ring-[#142952]"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {rep.workDate}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800 max-w-[170px] truncate">
                        {rep.siteName}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {formatDongHo(rep.dong, rep.ho)}
                      </td>
                      <td className="py-3.5 px-4 max-w-[260px]">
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
                          완료처리 {rep.completedCount ?? 1}건 · 보수 {rep.items.length}개 항목
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 max-w-[140px] truncate">
                        {rep.workerNames}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                        <span
                          className={
                            rep.residentSignature
                              ? 'text-emerald-700 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {rep.residentSignature
                            ? rep.residentName
                              ? `${rep.residentName} (완료)`
                              : '서명완료'
                            : '미서명'}
                        </span>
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
                            ? rep.managerName
                              ? `${rep.managerName} (완료)`
                              : '서명완료'
                            : '서명대기'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === rep.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">
                              삭제할까요?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(rep.id)}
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
                            {(rep.photoCount ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => setPhotoOnlyReport(rep)}
                                aria-label={`${formatDongHo(rep.dong, rep.ho)} 사진만 보기`}
                                className="px-2.5 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                사진 ({rep.photoCount})
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isExportingPdf}
                              onClick={() => void handleExportSingle(rep, 'pdf')}
                              aria-label={`${formatDongHo(rep.dong, rep.ho)} PDF 저장`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewingReport(rep)}
                              aria-label={`${formatDongHo(rep.dong, rep.ho)} 확인서 보기`}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              보기
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(rep.id)}
                              aria-label={`${formatDongHo(rep.dong, rep.ho)} 삭제`}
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
      {photoOnlyReport && (
        <WorkReportPhotoViewerModal
          report={photoOnlyReport}
          photos={photoOnlyList}
          loading={photoOnlyLoading}
          onClose={() => setPhotoOnlyReport(null)}
        />
      )}

      {/* Official Document Modal with PDF Export, Print & Photo Zoom */}
      {viewingReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="완료 확인서 상세 보기"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 truncate">
                {viewingReport.siteName} ·{' '}
                {formatDongHo(viewingReport.dong, viewingReport.ho)} 완료 확인서
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                {(viewingReport.photoCount ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingReport;
                      setViewingReport(null);
                      setPhotoOnlyReport(target);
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
                    setPairedModalReportId(viewingReport.id);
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
                  onClick={() => void handleExportSingle(viewingReport, 'pdf')}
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
                  onClick={() =>
                    void handleExportSingle(viewingReport, 'print')
                  }
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {pageLayout === 'two-up-landscape' ? '인쇄 (2장 좌우)' : '인쇄'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewingReport(null)}
                  aria-label="닫기"
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div>
                <WorkReportDocumentView
                  report={viewingReport}
                  photos={viewingPhotos}
                  photosLoading={viewingPhotosLoading}
                  documentSequence={reportSeqMap.get(viewingReport.id)}
                  onPhotoClick={(idx) => setDocZoomIndex(idx)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Photo Zoom Lightbox from Document Preview */}
      {viewingReport && docZoomIndex !== null && viewingPhotos.length > 0 && (
        <PhotoZoomLightbox
          photos={viewingPhotos}
          initialIndex={docZoomIndex}
          title={`${viewingReport.siteName} · ${formatDongHo(viewingReport.dong, viewingReport.ho)}`}
          onClose={() => setDocZoomIndex(null)}
        />
      )}

      {/* Paired Side-by-Side (작업지시서 좌 + 완료확인서 우) A4 Landscape Modal */}
      {pairedModalOpen && (
        <PairedWorkDocumentModal
          orders={orders}
          reports={reports}
          initialReportId={pairedModalReportId ?? undefined}
          initialSiteId={siteFilter}
          onClose={() => {
            setPairedModalOpen(false);
            setPairedModalReportId(null);
          }}
        />
      )}

      {/* Hidden Fixed-Width A4 Render Staging Area: Page 1 = Report, Page 2+ = Photos (6 per page) */}
      {exportJob && (
        <div
          ref={pdfContainerRef}
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 w-[794px] bg-white pointer-events-none"
        >
          {exportJob.entries.map(({ report, photos }) => {
            const photoChunks: WorkReportPhoto[][] = [];
            for (let i = 0; i < photos.length; i += PHOTOS_PER_PDF_PAGE) {
              photoChunks.push(photos.slice(i, i + PHOTOS_PER_PDF_PAGE));
            }
            return (
              <React.Fragment key={report.id}>
                <div data-pdf-page="true" className="w-[794px] bg-white p-7">
                  <WorkReportDocumentView
                    report={report}
                    photos={photos}
                    documentSequence={reportSeqMap.get(report.id)}
                    forPdf
                    sectionMode="document-only"
                  />
                </div>

                {photoChunks.map((chunk, chunkIdx) => (
                  <div
                    key={`${report.id}-ph-${chunkIdx}`}
                    data-pdf-page="true"
                    className="w-[794px] bg-white p-7"
                  >
                    <WorkReportDocumentView
                      report={report}
                      photos={chunk}
                      documentSequence={reportSeqMap.get(report.id)}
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
