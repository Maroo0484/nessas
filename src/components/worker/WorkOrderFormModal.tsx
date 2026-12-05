import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardSignature,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  MAX_DOCUMENT_PHOTOS,
  type Site,
  type WorkDropdownOptions,
  type WorkOrder,
  type WorkOrderPhoto,
  type WorkReportItem,
  type Worker,
} from '../../types/domain';
import {
  createWorkOrder,
  fetchWorkOrderPhotos,
  updateWorkOrder,
  type DraftOrderPhoto,
} from '../../lib/firestoreService';
import { getLocalDateKey } from '../../lib/geo';
import { useBackHandler } from '../../lib/mobileBackNav';
import { compressPhotoToDataUrl } from '../../lib/imageCompression';
import {
  formatDongHo,
  formatKoreanDateLabel,
  sanitizeWorkReportItems,
} from '../../lib/validation';
import { ComboInput } from '../shared/ComboInput';
import { SignaturePadModal } from '../shared/SignaturePadModal';

interface WorkOrderFormModalProps {
  site: Site;
  worker: Worker;
  dropdowns: WorkDropdownOptions;
  defaultWorkerNames: string;
  editingOrder?: WorkOrder | null;
  onClose: () => void;
  onSaved: () => void;
}

type RepairDraft = Omit<WorkReportItem, 'seq'>;

const MAX_PHOTOS = MAX_DOCUMENT_PHOTOS;

const EMPTY_DRAFT: RepairDraft = {
  location: '',
  cause: '',
  defectContent: '',
  repairMethod: '',
  unit: '',
  quantity: '',
  note: '',
};

export function WorkOrderFormModal({
  site,
  worker,
  dropdowns,
  defaultWorkerNames,
  editingOrder = null,
  onClose,
  onSaved,
}: WorkOrderFormModalProps) {
  const workDate = editingOrder?.workDate || getLocalDateKey();
  const [dong, setDong] = useState(editingOrder?.dong ?? '');
  const [ho, setHo] = useState(editingOrder?.ho ?? '');
  const [items, setItems] = useState<WorkReportItem[]>(() =>
    editingOrder?.items
      ? editingOrder.items.map((it, i) => ({ ...it, seq: i + 1 }))
      : []
  );
  const [remarks, setRemarks] = useState(editingOrder?.remarks ?? '');
  const [workerNames, setWorkerNames] = useState(
    editingOrder?.workerNames || defaultWorkerNames || worker.name
  );
  const [managerName, setManagerName] = useState(
    editingOrder?.managerName ?? ''
  );
  const [managerSignature, setManagerSignature] = useState(
    editingOrder?.managerSignature ?? ''
  );
  const [managerSigPadOpen, setManagerSigPadOpen] = useState(false);

  // Photos state (0~30 photos)
  const [photos, setPhotos] = useState<DraftOrderPhoto[]>([]);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<string[]>([]);
  const [loadingExistingPhotos, setLoadingExistingPhotos] = useState<boolean>(
    Boolean(editingOrder && editingOrder.photoCount > 0)
  );
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [photoProgress, setPhotoProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Single repair-area add/edit popup state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<RepairDraft>(EMPTY_DRAFT);
  const [itemError, setItemError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useBackHandler(
    managerSigPadOpen,
    () => {
      setManagerSigPadOpen(false);
      return true;
    },
    30
  );
  useBackHandler(
    itemModalOpen,
    () => {
      setItemModalOpen(false);
      return true;
    },
    30
  );
  useBackHandler(
    true,
    () => {
      if (!saving) onClose();
      return true;
    },
    20
  );

  // Load existing photos when editing an existing 작업지시서
  useEffect(() => {
    if (!editingOrder || editingOrder.photoCount <= 0) {
      setLoadingExistingPhotos(false);
      return;
    }
    let cancelled = false;
    setLoadingExistingPhotos(true);

    fetchWorkOrderPhotos(editingOrder.id)
      .then((loaded: WorkOrderPhoto[]) => {
        if (cancelled) return;
        setPhotos(
          loaded.map((p) => ({
            id: p.id,
            caption: p.caption,
            dataUrl: p.dataUrl,
          }))
        );
      })
      .catch(() => {
        if (!cancelled) {
          setPhotoError('기존 첨부 사진을 불러오지 못했습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingExistingPhotos(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [editingOrder]);

  const openAddItemModal = () => {
    if (items.length >= 20) {
      setErrorMessage('보수 부위는 최대 20건까지 추가할 수 있습니다.');
      return;
    }
    setEditingItemIndex(null);
    setDraft(EMPTY_DRAFT);
    setItemError(null);
    setItemModalOpen(true);
  };

  const openEditItemModal = (idx: number) => {
    const target = items[idx];
    if (!target) return;
    setEditingItemIndex(idx);
    setDraft({
      location: target.location,
      cause: target.cause,
      defectContent: target.defectContent,
      repairMethod: target.repairMethod,
      unit: target.unit,
      quantity: target.quantity,
      note: target.note,
    });
    setItemError(null);
    setItemModalOpen(true);
  };

  const saveDraftItem = (keepOpenForNext: boolean) => {
    setItemError(null);
    const hasAnyValue = Boolean(
      draft.location.trim() ||
        draft.cause.trim() ||
        draft.defectContent.trim() ||
        draft.repairMethod.trim() ||
        draft.unit.trim() ||
        draft.quantity.trim() ||
        draft.note.trim()
    );

    if (!hasAnyValue) {
      setItemError('위치, 하자내용, 보수방법 중 최소 1가지 이상을 입력해 주세요.');
      return;
    }

    const cleaned: RepairDraft = {
      location: draft.location.trim(),
      cause: draft.cause.trim(),
      defectContent: draft.defectContent.trim(),
      repairMethod: draft.repairMethod.trim(),
      unit: draft.unit.trim(),
      quantity: draft.quantity.trim(),
      note: draft.note.trim(),
    };

    if (editingItemIndex !== null) {
      setItems((prev) =>
        prev.map((it, i) =>
          i === editingItemIndex ? { ...cleaned, seq: i + 1 } : it
        )
      );
      setItemModalOpen(false);
      setEditingItemIndex(null);
      return;
    }

    const nextLength = items.length + 1;
    setItems((prev) => [...prev, { ...cleaned, seq: prev.length + 1 }]);
    setErrorMessage(null);

    if (keepOpenForNext && nextLength < 20) {
      setDraft(EMPTY_DRAFT);
    } else {
      setItemModalOpen(false);
    }
  };

  const handleDeleteItem = (idx: number) => {
    setItems((prev) =>
      prev.filter((_, i) => i !== idx).map((it, i) => ({ ...it, seq: i + 1 }))
    );
  };

  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    // Reset input value so the same camera photo / file can be selected again
    e.target.value = '';

    setPhotoError(null);
    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      setPhotoError(`사진은 세대당 최대 ${MAX_PHOTOS}장까지 첨부할 수 있습니다.`);
      return;
    }

    const targets = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setPhotoError(
        `최대 ${MAX_PHOTOS}장까지 첨부 가능하여 ${targets.length}장만 추가됩니다.`
      );
    }

    setProcessingPhotos(true);
    setPhotoProgress({ current: 0, total: targets.length });
    try {
      const added: DraftOrderPhoto[] = [];
      for (let i = 0; i < targets.length; i += 1) {
        setPhotoProgress({ current: i + 1, total: targets.length });
        const dataUrl = await compressPhotoToDataUrl(targets[i]);
        added.push({ caption: '', dataUrl });
      }
      setPhotos((prev) => [...prev, ...added].slice(0, MAX_PHOTOS));
      setErrorMessage(null);
    } catch (err) {
      setPhotoError(
        err instanceof Error
          ? err.message
          : '사진 처리 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setProcessingPhotos(false);
      setPhotoProgress(null);
    }
  };

  const handleRemovePhoto = (idx: number) => {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target?.id) {
        setRemovedPhotoIds((old) =>
          old.includes(target.id!) ? old : [...old, target.id!]
        );
      }
      return prev.filter((_, i) => i !== idx);
    });
    setPhotoError(null);
  };

  const handleCaptionChange = (idx: number, caption: string) => {
    setPhotos((prev) =>
      prev.map((ph, i) => (i === idx ? { ...ph, caption } : ph))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!dong.trim()) {
      setErrorMessage('동을 입력해 주세요.');
      return;
    }
    if (!ho.trim()) {
      setErrorMessage('호수를 입력해 주세요.');
      return;
    }
    if (!workerNames.trim()) {
      setErrorMessage('확인자(작업자) 이름을 입력해 주세요.');
      return;
    }

    const cleanedItems = sanitizeWorkReportItems(items);
    const cleanRemarks = remarks.trim();
    if (cleanedItems.length === 0 && !cleanRemarks && photos.length === 0) {
      setErrorMessage(
        '보수부위, 비고, 또는 현장 사진 중 최소 1가지 이상을 입력해 주세요.'
      );
      return;
    }

    setSaving(true);
    try {
      if (editingOrder) {
        await updateWorkOrder(editingOrder.id, {
          siteId: site.id,
          workDate,
          dong,
          ho,
          items: cleanedItems,
          remarks: cleanRemarks,
          workerNames,
          photos,
          removedPhotoIds,
          managerName,
          managerSignature,
        });
      } else {
        await createWorkOrder({
          site,
          worker,
          workDate,
          dong,
          ho,
          items: cleanedItems,
          remarks: cleanRemarks,
          workerNames,
          photos,
          managerName,
          managerSignature,
        });
      }
      onSaved();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '작업지시서 저장 중 오류가 발생했습니다. 다시 시도해 주세요.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="작업지시서 작성"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 overflow-hidden"
    >
      <div className="w-full max-w-2xl bg-slate-50 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {editingOrder ? '작업지시서 수정' : '작업지시서 작성 (세대확인)'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {site.name} · {formatKoreanDateLabel(workDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Mobile-First Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4"
        >
          {/* Card 1: 현장 및 세대 기본 정보 */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-baseline gap-2 pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-600 shrink-0">
                현장명 :
              </span>
              <span className="text-sm font-bold text-slate-900 truncate">
                {site.name}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="wo-dong-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  동 <span className="text-red-500">*</span>
                </label>
                <input
                  id="wo-dong-input"
                  type="text"
                  maxLength={30}
                  placeholder="예: 101동"
                  value={dong}
                  onChange={(e) => setDong(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="wo-ho-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  호수 <span className="text-red-500">*</span>
                </label>
                <input
                  id="wo-ho-input"
                  type="text"
                  maxLength={30}
                  placeholder="예: 1204호"
                  value={ho}
                  onChange={(e) => setHo(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wo-workers-input"
                className="block text-xs font-semibold text-slate-700"
              >
                확인자(작업자) (오늘 출력 인원 자동 입력 · 입주자 서명 불필요)
              </label>
              <input
                id="wo-workers-input"
                type="text"
                maxLength={200}
                value={workerNames}
                onChange={(e) => setWorkerNames(e.target.value)}
                placeholder="오늘 출력 작업자 이름"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-timber-600"
              />
            </div>
          </section>

          {/* Card 2: 보수 부위 내역 (One-by-one popup reusing Admin dropdowns) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  보수 지시 부위{' '}
                  <span className="text-timber-700 font-mono tabular-nums">
                    ({items.length}건)
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  확인된 하자 부위와 보수 방법을 하나씩 추가하세요.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddItemModal}
                disabled={items.length >= 20}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-timber-700 hover:bg-timber-800 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                보수부위 추가
              </button>
            </div>

            {items.length === 0 ? (
              <button
                type="button"
                onClick={openAddItemModal}
                className="w-full py-6 px-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-timber-600 hover:bg-timber-50/40 text-center space-y-1.5 transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-timber-100 text-timber-700 mx-auto flex items-center justify-center">
                  <Plus className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold text-slate-800">
                  보수부위 추가하기
                </div>
                <p className="text-xs text-slate-500">
                  위치, 원인, 하자내용, 보수방법, 단위·수량을 한눈에 입력합니다.
                </p>
              </button>
            ) : (
              <div className="space-y-2">
                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-sm font-bold text-slate-900">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-slate-800 text-white text-[11px] font-mono tabular-nums shrink-0">
                          {idx + 1}
                        </span>
                        <span>{item.location || '위치 미입력'}</span>
                        {item.defectContent && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-timber-800">
                              {item.defectContent}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-slate-600">
                        {item.cause && <span>원인: {item.cause}</span>}
                        {item.repairMethod && (
                          <span>보수: {item.repairMethod}</span>
                        )}
                        {(item.quantity || item.unit) && (
                          <span className="font-semibold text-slate-800 tabular-nums">
                            수량: {item.quantity || '-'}
                            {item.unit}
                          </span>
                        )}
                      </div>

                      {item.note && (
                        <p className="text-[11px] text-slate-500">
                          비고: {item.note}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditItemModal(idx)}
                        aria-label={`${idx + 1}번 보수부위 수정`}
                        className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(idx)}
                        aria-label={`${idx + 1}번 보수부위 삭제`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Card 3: 현장 확인 사진 촬영 / 첨부 (최대 30장) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  현장 확인 사진{' '}
                  <span className="text-[#1D3C85] font-mono tabular-nums">
                    ({photos.length} / {MAX_PHOTOS}장)
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  하자 부위와 주변 상태를 최대 {MAX_PHOTOS}장까지 촬영하거나 앨범에서 여러 장 첨부하세요.
                </p>
              </div>
            </div>

            {/* Hidden Native Camera & Gallery Inputs */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void handleFilesSelected(e)}
              className="hidden"
            />

            {/* Two Primary Photo Action Buttons */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={
                  processingPhotos ||
                  loadingExistingPhotos ||
                  photos.length >= MAX_PHOTOS
                }
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {processingPhotos ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                {processingPhotos && photoProgress
                  ? `처리 중 (${photoProgress.current}/${photoProgress.total})`
                  : '사진 촬영'}
              </button>

              <button
                type="button"
                disabled={
                  processingPhotos ||
                  loadingExistingPhotos ||
                  photos.length >= MAX_PHOTOS
                }
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[48px] px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ImagePlus className="w-4 h-4" />
                앨범에서 선택
              </button>
            </div>

            {photoError && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                <span>{photoError}</span>
              </div>
            )}

            {loadingExistingPhotos ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-timber-700" />
                기존 사진을 불러오는 중입니다...
              </div>
            ) : photos.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {photos.map((photo, idx) => (
                  <div
                    key={photo.id ?? `new-${idx}`}
                    className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex flex-col"
                  >
                    <div className="relative aspect-[4/3] bg-slate-200">
                      <img
                        src={photo.dataUrl}
                        alt={`첨부 사진 ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px] font-mono font-bold tabular-nums">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        aria-label={`${idx + 1}번 사진 삭제`}
                        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-slate-900/75 hover:bg-red-600 text-white flex items-center justify-center transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={100}
                      value={photo.caption}
                      onChange={(e) => handleCaptionChange(idx, e.target.value)}
                      placeholder="사진 메모 (예: 거실 찍힘)"
                      aria-label={`${idx + 1}번 사진 메모`}
                      className="w-full px-2.5 py-1.5 bg-white border-t border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:bg-timber-50/30"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 text-center py-2">
                아직 첨부된 사진이 없습니다. 위 버튼으로 현장 사진을 추가해 주세요.
              </p>
            )}
          </section>

          {/* Card 4: 비고 / 전달사항 */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="wo-remarks-textarea"
                className="text-sm font-bold text-slate-900"
              >
                비고 / 전달사항
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {remarks.length} / 600
              </span>
            </div>
            <textarea
              id="wo-remarks-textarea"
              rows={3}
              maxLength={600}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="자재 준비사항, 방문 가능 시간, 작업 시 주의사항 등 작업지시서에 남길 비고 내용을 입력하세요."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600 resize-y leading-relaxed"
            />
          </section>

          {/* Card 5: 현장담당자 확인 서명 (건별 · 선택) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                현장담당자 서명 (건별 확인 · 선택)
              </h3>
              <p className="text-[11px] text-slate-500">
                지금 바로 서명을 받거나 저장 후 목록에서 건별로 서명받을 수 있습니다.
              </p>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="wo-manager-name"
                className="block text-xs font-semibold text-slate-700"
              >
                현장담당자 성함 (선택)
              </label>
              <input
                id="wo-manager-name"
                type="text"
                maxLength={40}
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder="예: 박소장"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
              />
            </div>

            {managerSignature ? (
              <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-emerald-800">
                      담당자 서명 완료
                      {managerName ? ` · ${managerName}` : ''}
                    </div>
                    <img
                      src={managerSignature}
                      alt="현장담당자 서명"
                      className="h-11 max-w-[140px] object-contain mt-1 bg-white rounded border border-emerald-200/70 px-1"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setManagerSigPadOpen(true)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                >
                  다시 서명
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setManagerSigPadOpen(true)}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border-2 border-dashed border-slate-300 hover:border-slate-500 hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ClipboardSignature className="w-4 h-4" />
                현장담당자 서명 입력
              </button>
            )}
          </section>

          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Footer Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1 pb-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={saving || processingPhotos || loadingExistingPhotos}
              className="flex-1 min-h-[48px] px-6 py-2.5 rounded-xl bg-timber-700 hover:bg-timber-800 disabled:opacity-50 text-white text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingOrder ? '작업지시서 수정 저장' : '작업지시서 저장'}
            </button>
          </div>
        </form>
      </div>

      {/* Single Repair Area Add/Edit Popup (All fields visible at a glance) */}
      {itemModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingItemIndex !== null ? '보수부위 수정' : '보수부위 추가'}
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingItemIndex !== null
                    ? `${editingItemIndex + 1}번 보수부위 수정`
                    : `보수부위 추가 (#${items.length + 1})`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  직접 입력하거나 우측 화살표(▼)로 선택하세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setItemModalOpen(false);
                  setEditingItemIndex(null);
                }}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
              {/* Row 1: 위치 & 원인 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-700">
                    위치
                  </span>
                  <ComboInput
                    variant="field"
                    value={draft.location}
                    onChange={(v) => setDraft((prev) => ({ ...prev, location: v }))}
                    options={dropdowns.locations}
                    placeholder="예: 거실"
                    ariaLabel="위치"
                    maxLength={60}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-700">
                    원인
                  </span>
                  <ComboInput
                    variant="field"
                    value={draft.cause}
                    onChange={(v) => setDraft((prev) => ({ ...prev, cause: v }))}
                    options={dropdowns.causes}
                    placeholder="예: 찍힘/충격"
                    ariaLabel="원인"
                    maxLength={60}
                  />
                </div>
              </div>

              {/* Row 2: 하자내용 */}
              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-700">
                  하자내용
                </span>
                <ComboInput
                  variant="field"
                  value={draft.defectContent}
                  onChange={(v) =>
                    setDraft((prev) => ({ ...prev, defectContent: v }))
                  }
                  options={dropdowns.defectContents}
                  placeholder="예: 마루 찍힘"
                  ariaLabel="하자내용"
                  maxLength={100}
                />
              </div>

              {/* Row 3: 보수방법 */}
              <div className="space-y-1">
                <span className="block text-xs font-semibold text-slate-700">
                  보수방법
                </span>
                <ComboInput
                  variant="field"
                  value={draft.repairMethod}
                  onChange={(v) =>
                    setDraft((prev) => ({ ...prev, repairMethod: v }))
                  }
                  options={dropdowns.repairMethods}
                  placeholder="예: 부분 교체"
                  ariaLabel="보수방법"
                  maxLength={80}
                />
              </div>

              {/* Row 4: 단위 & 수량 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-700">
                    단위
                  </span>
                  <ComboInput
                    variant="field"
                    value={draft.unit}
                    onChange={(v) => setDraft((prev) => ({ ...prev, unit: v }))}
                    options={dropdowns.units}
                    placeholder="예: 장"
                    ariaLabel="단위"
                    maxLength={30}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-700">
                    수량
                  </span>
                  <ComboInput
                    variant="field"
                    value={draft.quantity}
                    onChange={(v) =>
                      setDraft((prev) => ({ ...prev, quantity: v }))
                    }
                    options={dropdowns.quantities}
                    placeholder="예: 1"
                    ariaLabel="수량"
                    maxLength={30}
                  />
                </div>
              </div>

              {/* Row 5: 비고 */}
              <div className="space-y-1">
                <label
                  htmlFor="wo-item-note"
                  className="block text-xs font-semibold text-slate-700"
                >
                  항목 비고 (선택)
                </label>
                <input
                  id="wo-item-note"
                  type="text"
                  maxLength={120}
                  value={draft.note}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, note: e.target.value }))
                  }
                  placeholder="부위별 특이사항이 있으면 입력해 주세요"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
                />
              </div>

              {itemError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{itemError}</span>
                </div>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
              {editingItemIndex === null && items.length < 19 && (
                <button
                  type="button"
                  onClick={() => saveDraftItem(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-timber-700 bg-white hover:bg-timber-50 text-timber-800 text-xs sm:text-sm font-semibold whitespace-nowrap"
                >
                  저장 후 계속 추가
                </button>
              )}
              <button
                type="button"
                onClick={() => saveDraftItem(false)}
                className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 rounded-xl bg-timber-700 hover:bg-timber-800 text-white text-sm font-bold whitespace-nowrap"
              >
                {editingItemIndex !== null ? '수정 완료' : '목록에 추가'}
              </button>
            </div>
          </div>
        </div>
      )}
      {managerSigPadOpen && (
        <SignaturePadModal
          title="현장담당자 확인 서명"
          subtitle={`${site.name} · ${dong.trim() || ho.trim() ? formatDongHo(dong, ho) : '동 · 호수'} 작업지시서`}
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
