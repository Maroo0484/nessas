import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ClipboardSignature,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_WORK_DROPDOWN_OPTIONS,
  WORK_REPORT_STATUS_LABEL,
  type Site,
  type SiteDailyRoster,
  type WorkDropdownOptions,
  type WorkReport,
  type WorkReportPhoto,
  type Worker,
} from '../../types/domain';
import {
  batchApplyManagerSignature,
  fetchWorkReportPhotos,
  subscribeSiteWorkReports,
  subscribeTodaySiteRoster,
  subscribeWorkDropdowns,
} from '../../lib/firestoreService';
import { getLocalDateKey } from '../../lib/geo';
import { useBackHandler } from '../../lib/mobileBackNav';
import { computeDocumentSequenceMap, formatDongHo } from '../../lib/validation';
import { SignaturePadModal } from '../shared/SignaturePadModal';
import {
  PhotoZoomLightbox,
  WorkReportPhotoViewerModal,
} from '../shared/WorkOrderPhotoViewerModal';
import { WorkReportDocumentView } from '../shared/WorkReportDocumentView';
import { WorkReportFormModal } from './WorkReportFormModal';

interface WorkProgressSectionProps {
  worker: Worker;
  site: Site;
}

export function WorkProgressSection({ worker, site }: WorkProgressSectionProps) {
  const todayKey = getLocalDateKey();

  const [reports, setReports] = useState<WorkReport[]>([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [dropdowns, setDropdowns] = useState<WorkDropdownOptions>(
    DEFAULT_WORK_DROPDOWN_OPTIONS
  );
  const [todayRoster, setTodayRoster] = useState<SiteDailyRoster[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_manager' | 'manager_signed'
  >('all');

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<WorkReport | null>(null);

  // Preview modal state + attached photos
  const [viewingReport, setViewingReport] = useState<WorkReport | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState<WorkReportPhoto[]>([]);
  const [viewingPhotosLoading, setViewingPhotosLoading] = useState(false);
  const [docZoomIndex, setDocZoomIndex] = useState<number | null>(null);

  // Dedicated "사진만 보기" modal state
  const [photoOnlyReport, setPhotoOnlyReport] = useState<WorkReport | null>(null);
  const [photoOnlyList, setPhotoOnlyList] = useState<WorkReportPhoto[]>([]);
  const [photoOnlyLoading, setPhotoOnlyLoading] = useState(false);

  // Batch site manager sign-off modal state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [managerName, setManagerName] = useState('');
  const [managerSignature, setManagerSignature] = useState('');
  const [managerSigPadOpen, setManagerSigPadOpen] = useState(false);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  useBackHandler(
    docZoomIndex !== null,
    () => {
      setDocZoomIndex(null);
      return true;
    },
    35
  );
  useBackHandler(
    managerSigPadOpen,
    () => {
      setManagerSigPadOpen(false);
      return true;
    },
    30
  );
  useBackHandler(
    batchModalOpen,
    () => {
      if (!batchSubmitting) setBatchModalOpen(false);
      return true;
    },
    20
  );
  useBackHandler(
    photoOnlyReport !== null,
    () => {
      setPhotoOnlyReport(null);
      return true;
    },
    20
  );
  useBackHandler(
    viewingReport !== null,
    () => {
      setViewingReport(null);
      return true;
    },
    20
  );

  // Load photos when opening a 완료 확인서 preview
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

  // Load photos when opening dedicated "사진만 보기" modal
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
    const unsubReports = subscribeSiteWorkReports(
      site.id,
      (list) => {
        setReports(list);
        setReportsLoading(false);
      },
      () => setReportsLoading(false)
    );

    const unsubDropdowns = subscribeWorkDropdowns((opts) => {
      setDropdowns(opts);
    });

    const unsubRoster = subscribeTodaySiteRoster(
      site.id,
      todayKey,
      (roster) => setTodayRoster(roster)
    );

    return () => {
      unsubReports();
      unsubDropdowns();
      unsubRoster();
    };
  }, [site.id, todayKey]);

  // Build auto-filled worker names string from today's checked-in workers
  const defaultWorkerNames = useMemo(() => {
    const names = todayRoster.map((r) => r.workerName).filter(Boolean);
    const unique: string[] = [];
    for (const n of names) {
      if (!unique.includes(n)) unique.push(n);
    }
    if (unique.length === 0) {
      return worker.name;
    }
    if (!unique.includes(worker.name)) {
      unique.push(worker.name);
    }
    return unique.join(', ');
  }, [todayRoster, worker.name]);

  const pendingReports = useMemo(
    () => reports.filter((r) => r.status === 'pending_manager'),
    [reports]
  );

  const reportSeqMap = useMemo(
    () => computeDocumentSequenceMap(reports),
    [reports]
  );

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((rep) => {
      if (statusFilter !== 'all' && rep.status !== statusFilter) return false;
      if (!q) return true;
      const itemText = rep.items
        .map((i) => `${i.location} ${i.cause} ${i.defectContent} ${i.repairMethod}`)
        .join(' ')
        .toLowerCase();
      return (
        rep.dong.toLowerCase().includes(q) ||
        rep.ho.toLowerCase().includes(q) ||
        formatDongHo(rep.dong, rep.ho).toLowerCase().includes(q) ||
        rep.workerNames.toLowerCase().includes(q) ||
        rep.workDate.includes(q) ||
        itemText.includes(q)
      );
    });
  }, [reports, statusFilter, search]);

  const openBatchSignModal = () => {
    setSelectedIds(pendingReports.map((r) => r.id));
    setManagerName('');
    setManagerSignature('');
    setBatchError(null);
    setBatchModalOpen(true);
  };

  const toggleSelectReport = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleApplyBatchSignature = async () => {
    setBatchError(null);
    if (selectedIds.length === 0) {
      setBatchError('일괄 서명할 완료 확인서를 1건 이상 선택해 주세요.');
      return;
    }
    if (!managerSignature) {
      setBatchError('현장담당자 서명을 먼저 입력해 주세요.');
      return;
    }

    setBatchSubmitting(true);
    try {
      await batchApplyManagerSignature({
        reportIds: selectedIds,
        managerName,
        managerSignature,
      });
      setBatchModalOpen(false);
    } catch {
      setBatchError('일괄 서명 저장 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setBatchSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Primary Action Strip: 작업 추가 + 현장담당자 일괄 서명 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">작업진행 (완료 확인서)</h3>
            <p className="text-xs sm:text-sm text-slate-500 flex items-center gap-1.5 flex-wrap">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>오늘 출력 작업자:</span>
              <strong className="text-slate-800 font-semibold">
                {defaultWorkerNames}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pendingReports.length === 0}
              onClick={openBatchSignModal}
              className="min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-900 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:border-slate-300 text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ClipboardSignature className="w-4 h-4" />
              현장담당자 일괄 서명 ({pendingReports.length}건)
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingReport(null);
                setFormOpen(true);
              }}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-timber-700 hover:bg-timber-800 active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              작업 추가
            </button>
          </div>
        </div>

        {/* Search & Status Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="동·호수, 하자내용, 작업자 검색..."
              className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            {(
              [
                { id: 'all', label: `전체 ${reports.length}` },
                { id: 'pending_manager', label: `서명대기 ${pendingReports.length}` },
                {
                  id: 'manager_signed',
                  label: `서명완료 ${reports.length - pendingReports.length}`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap transition-colors tabular-nums ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Report List */}
      {reportsLoading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : reports.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-slate-900">
              아직 등록된 작업 완료 확인서가 없습니다
            </h4>
            <p className="text-sm text-slate-500">
              우측 상단의 <strong>작업 추가</strong> 버튼을 눌러 세대별 완료 확인서를 작성하고 세대주 서명을 받으세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingReport(null);
              setFormOpen(true);
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-timber-700 hover:bg-timber-800 text-white text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            첫 작업 추가하기
          </button>
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          검색 조건에 해당하는 완료 확인서가 없습니다.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReports.map((rep) => {
            const firstItem = rep.items[0];
            const isSigned = rep.status === 'manager_signed';
            const photoCount = rep.photoCount ?? 0;

            return (
              <div
                key={rep.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono font-medium text-slate-700">
                        {rep.workDate}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          isSigned ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {WORK_REPORT_STATUS_LABEL[rep.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        세대주{' '}
                        {rep.residentSignature
                          ? rep.residentName
                            ? `${rep.residentName} (서명완료)`
                            : '서명완료'
                          : '미서명'}
                      </span>
                    </div>

                    <h4 className="text-base sm:text-lg font-bold text-slate-900">
                      {formatDongHo(rep.dong, rep.ho)}
                      <span className="ml-2 text-xs font-medium text-slate-500">
                        완료처리 {rep.completedCount ?? 1}건 · 보수 {rep.items.length}건
                        {photoCount > 0 ? ` · 사진 ${photoCount}장` : ''}
                      </span>
                    </h4>

                    {firstItem && (
                      <p className="text-xs sm:text-sm text-slate-600 line-clamp-1">
                        {[
                          firstItem.location,
                          firstItem.defectContent,
                          firstItem.repairMethod,
                          firstItem.quantity
                            ? `${firstItem.quantity}${firstItem.unit || ''}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        {rep.items.length > 1
                          ? ` 외 ${rep.items.length - 1}건`
                          : ''}
                      </p>
                    )}

                    <p className="text-xs text-slate-500">
                      작업자: {rep.workerNames}
                    </p>
                  </div>

                  <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                    {photoCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setPhotoOnlyReport(rep)}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        사진 ({photoCount})
                      </button>
                    )}
                    {!isSigned && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingReport(rep);
                          setFormOpen(true);
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        수정
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewingReport(rep)}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
                    >
                      확인서 보기
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit 완료 확인서 Modal */}
      {formOpen && (
        <WorkReportFormModal
          site={site}
          worker={worker}
          dropdowns={dropdowns}
          defaultWorkerNames={defaultWorkerNames}
          editingReport={editingReport}
          onClose={() => {
            setFormOpen(false);
            setEditingReport(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditingReport(null);
          }}
        />
      )}

      {/* Dedicated "사진만 보기" Gallery Modal */}
      {photoOnlyReport && (
        <WorkReportPhotoViewerModal
          report={photoOnlyReport}
          photos={photoOnlyList}
          loading={photoOnlyLoading}
          onClose={() => setPhotoOnlyReport(null)}
        />
      )}

      {/* Preview 완료 확인서 Document Modal */}
      {viewingReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="완료 확인서 상세"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-slate-900 truncate">
                {formatDongHo(viewingReport.dong, viewingReport.ho)} 완료 확인서
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {(viewingReport.photoCount ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingReport;
                      setViewingReport(null);
                      setPhotoOnlyReport(target);
                    }}
                    className="min-h-[34px] px-3 py-1 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    사진만 보기
                  </button>
                )}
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
            <div className="flex-1 overflow-y-auto p-3 sm:p-6">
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

      {/* Batch Site Manager Signature Modal */}
      {batchModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="현장담당자 일괄 서명"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  현장담당자 일괄 서명
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  작업이 끝난 완료 확인서들을 선택하고 한 번의 서명으로 일괄 확인 처리합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Report Checkbox List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    서명 대상 세대 ({selectedIds.length} / {pendingReports.length}건 선택)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.length === pendingReports.length
                          ? []
                          : pendingReports.map((r) => r.id)
                      )
                    }
                    className="font-medium text-timber-700 hover:underline underline-offset-4"
                  >
                    {selectedIds.length === pendingReports.length
                      ? '전체 해제'
                      : '전체 선택'}
                  </button>
                </div>

                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {pendingReports.map((rep) => {
                    const checked = selectedIds.includes(rep.id);
                    return (
                      <label
                        key={rep.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectReport(rep.id)}
                            className="w-4 h-4 rounded border-slate-300 text-timber-700 focus:ring-timber-600"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900">
                              {formatDongHo(rep.dong, rep.ho)}
                              <span className="ml-2 text-xs font-normal text-slate-500">
                                보수 {rep.items.length}건
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {rep.workDate} · 작업자: {rep.workerNames}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                          세대주 {rep.residentSignature ? '서명됨' : '미서명'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Site Manager Name & Signature */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="space-y-1.5">
                  <label
                    htmlFor="batch-manager-name"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    현장담당자 성함 (선택)
                  </label>
                  <input
                    id="batch-manager-name"
                    type="text"
                    maxLength={40}
                    placeholder="예: 박소장"
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    현장담당자 서명
                  </span>
                  {managerSignature ? (
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                      <img
                        src={managerSignature}
                        alt="현장담당자 서명"
                        className="h-14 max-w-[180px] object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setManagerSigPadOpen(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        다시 서명
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setManagerSigPadOpen(true)}
                      className="w-full min-h-[52px] rounded-xl border-2 border-dashed border-slate-300 hover:border-slate-500 hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <ClipboardSignature className="w-4 h-4" />
                      여기를 눌러 현장담당자 서명 입력
                    </button>
                  )}
                </div>
              </div>

              {batchError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{batchError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
              >
                취소
              </button>
              <button
                type="button"
                disabled={
                  batchSubmitting ||
                  selectedIds.length === 0 ||
                  !managerSignature
                }
                onClick={() => void handleApplyBatchSignature()}
                className="min-h-[42px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                {batchSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                선택한 {selectedIds.length}건 일괄 서명 적용
              </button>
            </div>
          </div>
        </div>
      )}

      {managerSigPadOpen && (
        <SignaturePadModal
          title="현장담당자 일괄 서명"
          subtitle={`선택된 ${selectedIds.length}건의 완료 확인서에 동일하게 적용됩니다.`}
          initialSignature={managerSignature}
          onConfirm={(dataUrl) => {
            setManagerSignature(dataUrl);
            setManagerSigPadOpen(false);
          }}
          onClose={() => setManagerSigPadOpen(false)}
        />
      )}
    </div>
  );
}
