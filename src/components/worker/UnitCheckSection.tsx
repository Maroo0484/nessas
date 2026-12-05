import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardSignature,
  Loader2,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_WORK_DROPDOWN_OPTIONS,
  type Site,
  type SiteDailyRoster,
  type WorkDropdownOptions,
  type WorkOrder,
  type WorkOrderPhoto,
  type Worker,
} from '../../types/domain';
import {
  fetchWorkOrderPhotos,
  signWorkOrderManager,
  subscribeSiteWorkOrders,
  subscribeTodaySiteRoster,
  subscribeWorkDropdowns,
} from '../../lib/firestoreService';
import { getLocalDateKey } from '../../lib/geo';
import { useBackHandler } from '../../lib/mobileBackNav';
import { computeDocumentSequenceMap, formatDongHo } from '../../lib/validation';
import { SignaturePadModal } from '../shared/SignaturePadModal';
import { WorkOrderDocumentView } from '../shared/WorkOrderDocumentView';
import {
  PhotoZoomLightbox,
  WorkOrderPhotoViewerModal,
} from '../shared/WorkOrderPhotoViewerModal';
import { WorkOrderFormModal } from './WorkOrderFormModal';

interface UnitCheckSectionProps {
  worker: Worker;
  site: Site;
}

function isOrderManagerSigned(order: WorkOrder): boolean {
  return Boolean(order.status === 'manager_signed' || order.managerSignature);
}

function buildOrderSearchText(order: WorkOrder): string {
  const dongRaw = order.dong.trim();
  const hoRaw = order.ho.trim();
  const dongNum = dongRaw.replace(/동$/, '');
  const hoNum = hoRaw.replace(/호$/, '');
  const signedLabel = isOrderManagerSigned(order)
    ? '서명완료 담당자확인'
    : '서명대기 미서명';

  const itemsText = order.items
    .map(
      (i) =>
        `${i.location} ${i.cause} ${i.defectContent} ${i.repairMethod} ${i.unit} ${i.quantity} ${i.note}`
    )
    .join(' ');

  return [
    order.siteName,
    order.workDate,
    dongRaw,
    hoRaw,
    `${dongNum}동`,
    `${hoNum}호`,
    `${dongNum}동 ${hoNum}호`,
    `${dongNum}-${hoNum}`,
    order.workerNames,
    order.createdByWorkerName,
    order.teamName,
    order.managerName || '',
    signedLabel,
    order.remarks,
    `사진 ${order.photoCount}장`,
    itemsText,
  ]
    .join(' ')
    .toLowerCase();
}

export function UnitCheckSection({ worker, site }: UnitCheckSectionProps) {
  const todayKey = getLocalDateKey();

  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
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
  const [editingOrder, setEditingOrder] = useState<WorkOrder | null>(null);

  // Full document preview modal state
  const [viewingOrder, setViewingOrder] = useState<WorkOrder | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState<WorkOrderPhoto[]>([]);
  const [viewingPhotosLoading, setViewingPhotosLoading] = useState(false);
  const [docZoomIndex, setDocZoomIndex] = useState<number | null>(null);

  // Dedicated "사진만 보기" modal state
  const [photoOnlyOrder, setPhotoOnlyOrder] = useState<WorkOrder | null>(null);
  const [photoOnlyList, setPhotoOnlyList] = useState<WorkOrderPhoto[]>([]);
  const [photoOnlyLoading, setPhotoOnlyLoading] = useState(false);

  // Per-order site manager signature modal state
  const [signingOrder, setSigningOrder] = useState<WorkOrder | null>(null);
  const [managerNameInput, setManagerNameInput] = useState('');
  const [managerSigInput, setManagerSigInput] = useState('');
  const [managerSigPadOpen, setManagerSigPadOpen] = useState(false);
  const [signSubmitting, setSignSubmitting] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  useBackHandler(
    managerSigPadOpen,
    () => {
      setManagerSigPadOpen(false);
      return true;
    },
    30
  );
  useBackHandler(
    docZoomIndex !== null,
    () => {
      setDocZoomIndex(null);
      return true;
    },
    30
  );
  useBackHandler(
    signingOrder !== null,
    () => {
      if (!signSubmitting) {
        setManagerSigPadOpen(false);
        setSigningOrder(null);
      }
      return true;
    },
    25
  );
  useBackHandler(
    photoOnlyOrder !== null,
    () => {
      setPhotoOnlyOrder(null);
      return true;
    },
    20
  );
  useBackHandler(
    viewingOrder !== null,
    () => {
      setViewingOrder(null);
      return true;
    },
    20
  );

  useEffect(() => {
    const unsubOrders = subscribeSiteWorkOrders(
      site.id,
      (list) => {
        setOrders(list);
        setOrdersLoading(false);
      },
      () => setOrdersLoading(false)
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
      unsubOrders();
      unsubDropdowns();
      unsubRoster();
    };
  }, [site.id, todayKey]);

  // Keep viewingOrder synchronized when live Firestore updates occur (e.g., manager signs)
  useEffect(() => {
    if (!viewingOrder) return;
    const latest = orders.find((o) => o.id === viewingOrder.id);
    if (latest && latest !== viewingOrder) {
      setViewingOrder(latest);
    }
  }, [orders, viewingOrder]);

  // Fetch photos whenever a 작업지시서 full preview modal opens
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

  // Fetch photos whenever "사진만 보기" modal opens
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

  const signedCount = useMemo(
    () => orders.filter((o) => isOrderManagerSigned(o)).length,
    [orders]
  );
  const pendingCount = orders.length - signedCount;

  const orderSeqMap = useMemo(
    () => computeDocumentSequenceMap(orders),
    [orders]
  );

  // Site-wide multi-keyword full-content search
  const filteredOrders = useMemo(() => {
    const tokens = search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return orders.filter((order) => {
      const signed = isOrderManagerSigned(order);
      if (statusFilter === 'pending_manager' && signed) return false;
      if (statusFilter === 'manager_signed' && !signed) return false;

      if (tokens.length === 0) return true;
      const haystack = buildOrderSearchText(order);
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [orders, search, statusFilter]);

  const openPerOrderSignModal = (order: WorkOrder) => {
    setSigningOrder(order);
    setManagerNameInput(order.managerName ?? '');
    setManagerSigInput(order.managerSignature ?? '');
    setSignError(null);
  };

  const handleSavePerOrderSignature = async () => {
    if (!signingOrder) return;
    setSignError(null);
    if (!managerSigInput || managerSigInput.length <= 20) {
      setSignError('현장담당자 서명을 입력해 주세요.');
      return;
    }

    setSignSubmitting(true);
    try {
      await signWorkOrderManager(signingOrder.id, {
        managerName: managerNameInput,
        managerSignature: managerSigInput,
      });
      setSigningOrder(null);
    } catch (err) {
      setSignError(
        err instanceof Error
          ? err.message
          : '담당자 서명 저장 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setSignSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Primary Action Strip: 작업지시서 추가 + 전체 내용 검색 + 서명 상태 필터 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">
              세대확인 (작업지시서)
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 flex items-center gap-1.5 flex-wrap">
              <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>오늘 출력 작업자:</span>
              <strong className="text-slate-800 font-semibold">
                {defaultWorkerNames}
              </strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingOrder(null);
              setFormOpen(true);
            }}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-timber-700 hover:bg-timber-800 active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            작업지시서 추가
          </button>
        </div>

        {/* Comprehensive Site-Wide Search & Status Filter */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="이 현장 전체 검색 (동·호수, 위치, 원인, 하자내용, 보수방법, 비고, 담당자, 날짜...)"
                aria-label="현장 작업지시서 전체 내용 검색"
                className="w-full min-h-[42px] pl-10 pr-9 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="검색어 지우기"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
              {(
                [
                  { id: 'all', label: `전체 ${orders.length}` },
                  { id: 'pending_manager', label: `서명대기 ${pendingCount}` },
                  { id: 'manager_signed', label: `서명완료 ${signedCount}` },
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

          {search.trim() && (
            <p className="text-xs text-slate-500 tabular-nums">
              &lsquo;{search.trim()}&rsquo; 검색 결과:{' '}
              <strong className="text-slate-800">{filteredOrders.length}건</strong>{' '}
              (띄어쓰기로 여러 조건 동시 검색 가능)
            </p>
          )}
        </div>
      </div>

      {/* Work Orders List */}
      {ordersLoading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse"
            />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h4 className="text-base font-semibold text-slate-900">
              아직 등록된 작업지시서가 없습니다
            </h4>
            <p className="text-sm text-slate-500">
              상단의 <strong>작업지시서 추가</strong> 버튼을 눌러 세대별 하자 내용,
              비고 및 현장 사진(최대 30장)을 등록하세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingOrder(null);
              setFormOpen(true);
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-timber-700 hover:bg-timber-800 text-white text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            첫 작업지시서 작성하기
          </button>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          검색 조건에 해당하는 작업지시서가 없습니다.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const firstItem = order.items[0];
            const isSigned = isOrderManagerSigned(order);

            return (
              <div
                key={order.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                    <span className="font-mono font-medium text-slate-700">
                      {order.workDate}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold ${
                        isSigned ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isSigned
                        ? order.managerName
                          ? `담당자 서명완료 (${order.managerName})`
                          : '담당자 서명완료'
                        : '담당자 서명대기'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1D3C85]">
                      <Camera className="w-3.5 h-3.5" />
                      사진 {order.photoCount}장
                    </span>
                  </div>

                  <h4 className="text-base sm:text-lg font-bold text-slate-900">
                    {formatDongHo(order.dong, order.ho)}
                    <span className="ml-2 text-xs font-medium text-slate-500">
                      보수 지시 {order.items.length}건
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
                      {order.items.length > 1
                        ? ` 외 ${order.items.length - 1}건`
                        : ''}
                    </p>
                  )}

                  {order.remarks && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5 line-clamp-2">
                      비고: {order.remarks}
                    </p>
                  )}

                  <p className="text-xs text-slate-500">
                    확인자: {order.workerNames}
                  </p>
                </div>

                {/* Per-Order Action Bar: 담당자 서명 / 사진만 보기 / 수정 / 지시서 보기 */}
                <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openPerOrderSignModal(order)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                      isSigned
                        ? 'border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                        : 'bg-timber-700 hover:bg-timber-800 text-white'
                    }`}
                  >
                    {isSigned ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        담당자 재서명
                      </>
                    ) : (
                      <>
                        <ClipboardSignature className="w-3.5 h-3.5" />
                        담당자 서명
                      </>
                    )}
                  </button>

                  {order.photoCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setPhotoOnlyOrder(order)}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      사진만 보기 ({order.photoCount})
                    </button>
                  )}

                  <div className="flex items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOrder(order);
                        setFormOpen(true);
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      수정
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewingOrder(order)}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
                    >
                      지시서 보기
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit 작업지시서 Modal */}
      {formOpen && (
        <WorkOrderFormModal
          site={site}
          worker={worker}
          dropdowns={dropdowns}
          defaultWorkerNames={defaultWorkerNames}
          editingOrder={editingOrder}
          onClose={() => {
            setFormOpen(false);
            setEditingOrder(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditingOrder(null);
          }}
        />
      )}

      {/* Dedicated "사진만 보기" Gallery Modal (with Zoom Lightbox) */}
      {photoOnlyOrder && (
        <WorkOrderPhotoViewerModal
          order={photoOnlyOrder}
          photos={photoOnlyList}
          loading={photoOnlyLoading}
          onClose={() => setPhotoOnlyOrder(null)}
        />
      )}

      {/* Full 작업지시서 Document Modal (with "사진만 보기", "담당자 서명", and Click-to-Zoom) */}
      {viewingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="작업지시서 상세"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-sm font-bold text-slate-900 truncate">
                {formatDongHo(viewingOrder.dong, viewingOrder.ho)} 작업지시서
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {viewingOrder.photoCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingOrder;
                      setViewingOrder(null);
                      setPhotoOnlyOrder(target);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#1D3C85]/30 bg-[#EEF3FA] hover:bg-[#DFE9F7] text-[#142952] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    사진만 보기
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openPerOrderSignModal(viewingOrder)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-timber-700 hover:bg-timber-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ClipboardSignature className="w-3.5 h-3.5" />
                  {isOrderManagerSigned(viewingOrder)
                    ? '담당자 재서명'
                    : '담당자 서명'}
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
            <div className="flex-1 overflow-y-auto p-3 sm:p-6">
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
      )}

      {/* Full-Screen Zoom Lightbox triggered from inside Document Preview */}
      {viewingOrder && docZoomIndex !== null && viewingPhotos.length > 0 && (
        <PhotoZoomLightbox
          photos={viewingPhotos}
          initialIndex={docZoomIndex}
          title={`${viewingOrder.siteName} · ${formatDongHo(viewingOrder.dong, viewingOrder.ho)}`}
          onClose={() => setDocZoomIndex(null)}
        />
      )}

      {/* Per-Order Site Manager Signature Modal (건별 담당자 서명) */}
      {signingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="건별 현장담당자 서명"
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
        >
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  현장담당자 확인 서명
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {signingOrder.siteName} ·{' '}
                  {formatDongHo(signingOrder.dong, signingOrder.ho)} (
                  {signingOrder.workDate})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManagerSigPadOpen(false);
                  setSigningOrder(null);
                }}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="wo-single-manager-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  현장담당자 성함 (선택)
                </label>
                <input
                  id="wo-single-manager-name"
                  type="text"
                  maxLength={40}
                  placeholder="예: 박소장"
                  value={managerNameInput}
                  onChange={(e) => setManagerNameInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  현장담당자 서명 <span className="text-red-500">*</span>
                </span>
                {managerSigInput ? (
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                    <img
                      src={managerSigInput}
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
                    className="w-full min-h-[54px] rounded-xl border-2 border-dashed border-slate-300 hover:border-slate-500 hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ClipboardSignature className="w-4 h-4" />
                    여기를 눌러 현장담당자 서명 입력
                  </button>
                )}
              </div>

              {signError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{signError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setManagerSigPadOpen(false);
                  setSigningOrder(null);
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
              >
                취소
              </button>
              <button
                type="button"
                disabled={signSubmitting || !managerSigInput}
                onClick={() => void handleSavePerOrderSignature()}
                className="min-h-[42px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-semibold inline-flex items-center gap-1.5"
              >
                {signSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                서명 저장
              </button>
            </div>
          </div>
        </div>
      )}

      {managerSigPadOpen && signingOrder && (
        <SignaturePadModal
          title="현장담당자 확인 서명"
          subtitle={`${formatDongHo(signingOrder.dong, signingOrder.ho)} 작업지시서에 적용됩니다.`}
          initialSignature={managerSigInput}
          onConfirm={(dataUrl) => {
            setManagerSigInput(dataUrl);
            setManagerSigPadOpen(false);
          }}
          onClose={() => setManagerSigPadOpen(false)}
        />
      )}
    </div>
  );
}
