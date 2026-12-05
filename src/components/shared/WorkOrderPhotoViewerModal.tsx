import React, { useEffect, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  WorkOrder,
  WorkOrderPhoto,
  WorkReport,
  WorkReportPhoto,
} from '../../types/domain';
import { exportPhotosToZip } from '../../lib/photoExport';
import { formatDongHo, formatUnitPart } from '../../lib/validation';

export interface ViewerPhotoItem {
  id?: string;
  seq?: number;
  caption: string;
  dataUrl: string;
}

interface PhotoDownloadMeta {
  docTypeLabel: string;
  siteName: string;
  workDate: string;
  dong: string;
  ho: string;
}

interface PhotoZoomLightboxProps {
  photos: ViewerPhotoItem[];
  initialIndex: number;
  title?: string;
  onClose: () => void;
}

const ZOOM_LEVELS = [1, 1.5, 2, 2.75] as const;

/**
 * Full-screen photo zoom & navigation lightbox supporting tap-to-zoom,
 * zoom controls, thumbnail jumping, and keyboard navigation.
 */
export function PhotoZoomLightbox({
  photos,
  initialIndex,
  title,
  onClose,
}: PhotoZoomLightboxProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );
  const [zoomIndex, setZoomIndex] = useState<number>(0);

  const zoom = ZOOM_LEVELS[zoomIndex];
  const current = photos[index];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        setZoomIndex(0);
        setIndex((prev) => (prev - 1 + photos.length) % photos.length);
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        setZoomIndex(0);
        setIndex((prev) => (prev + 1) % photos.length);
      } else if (e.key === '+' || e.key === '=') {
        setZoomIndex((prev) => Math.min(ZOOM_LEVELS.length - 1, prev + 1));
      } else if (e.key === '-') {
        setZoomIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, photos.length]);

  if (!current) return null;

  const goPrev = () => {
    setZoomIndex(0);
    setIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const goNext = () => {
    setZoomIndex(0);
    setIndex((prev) => (prev + 1) % photos.length);
  };

  const handleToggleImageZoom = () => {
    setZoomIndex((prev) => (prev === 0 ? 2 : 0));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="사진 확대 보기"
      className="fixed inset-0 z-[70] bg-slate-950/95 flex flex-col select-none"
    >
      {/* Top Toolbar */}
      <div className="px-3 sm:px-5 py-3 bg-slate-950/90 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-bold text-white truncate">
            {title || '현장 사진'}
            <span className="ml-2 font-mono text-slate-300 tabular-nums">
              {index + 1} / {photos.length}
            </span>
          </div>
          {current.caption && (
            <p className="text-xs text-slate-300 truncate mt-0.5">
              {current.caption}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={zoomIndex === 0}
            onClick={() => setZoomIndex((prev) => Math.max(0, prev - 1))}
            aria-label="축소"
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center transition-colors"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setZoomIndex(0)}
            title="원래 크기로"
            className="min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-mono tabular-nums inline-flex items-center gap-1 transition-colors"
          >
            {Math.round(zoom * 100)}%
            {zoomIndex > 0 && <RotateCcw className="w-3 h-3" />}
          </button>

          <button
            type="button"
            disabled={zoomIndex === ZOOM_LEVELS.length - 1}
            onClick={() =>
              setZoomIndex((prev) => Math.min(ZOOM_LEVELS.length - 1, prev + 1))
            }
            aria-label="확대"
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center transition-colors"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-9 h-9 ml-1 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Zoomable Image Viewport */}
      <div className="relative flex-1 overflow-auto flex items-center justify-center p-3 sm:p-6">
        {photos.length > 1 && zoomIndex === 0 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="이전 사진"
              className="fixed left-3 sm:left-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="다음 사진"
              className="fixed right-3 sm:right-5 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}

        <div
          className={
            zoom === 1
              ? 'flex items-center justify-center max-w-full max-h-full'
              : 'inline-block m-auto'
          }
        >
          <img
            src={current.dataUrl}
            alt={current.caption || `현장 사진 ${index + 1}`}
            onClick={handleToggleImageZoom}
            style={
              zoom === 1
                ? undefined
                : {
                    width: `${Math.round(zoom * 100)}vw`,
                    maxWidth: `${Math.round(zoom * 900)}px`,
                    height: 'auto',
                  }
            }
            className={
              zoom === 1
                ? 'max-h-[74vh] max-w-[92vw] object-contain rounded-lg shadow-2xl cursor-zoom-in'
                : 'rounded-lg shadow-2xl cursor-zoom-out'
            }
          />
        </div>
      </div>

      {/* Bottom Thumbnail Strip & Caption */}
      <div className="px-4 py-3 bg-slate-950/90 border-t border-white/10 space-y-2 shrink-0">
        <p className="text-[11px] text-slate-400 text-center">
          사진을 누르면 확대/원래 크기로 전환됩니다. 확대 후 드래그하여 세부 부위를 확인하세요.
        </p>

        {photos.length > 1 && (
          <div className="flex items-center justify-start sm:justify-center gap-2 overflow-x-auto pb-0.5">
            {photos.map((ph, idx) => (
              <button
                key={ph.id || idx}
                type="button"
                onClick={() => {
                  setZoomIndex(0);
                  setIndex(idx);
                }}
                aria-label={`${idx + 1}번 사진 보기`}
                className={`relative w-14 h-11 rounded-md overflow-hidden border-2 shrink-0 transition-all ${
                  idx === index
                    ? 'border-white ring-2 ring-white/40 scale-105'
                    : 'border-transparent opacity-55 hover:opacity-90'
                }`}
              >
                <img
                  src={ph.dataUrl}
                  alt={`썸네일 ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-slate-950/75 text-[9px] font-mono text-white">
                  {idx + 1}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface DocumentPhotoViewerModalProps {
  heading: string;
  subtitle: string;
  lightboxTitle: string;
  photos: ViewerPhotoItem[];
  loading: boolean;
  downloadMeta?: PhotoDownloadMeta;
  onClose: () => void;
}

function sanitizeZipPart(raw: string): string {
  return raw.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || '문서';
}

export function DocumentPhotoViewerModal({
  heading,
  subtitle,
  lightboxTitle,
  photos,
  loading,
  downloadMeta,
  onClose,
}: DocumentPhotoViewerModalProps) {
  const [zoomPhotoIndex, setZoomPhotoIndex] = useState<number | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const handleDownloadAllPhotos = async () => {
    if (!downloadMeta || photos.length === 0 || downloadingZip) return;
    setDownloadingZip(true);
    try {
      const zipFileName = `${sanitizeZipPart(downloadMeta.docTypeLabel)}_사진_${sanitizeZipPart(downloadMeta.siteName)}_${sanitizeZipPart(formatUnitPart(downloadMeta.dong, '동'))}_${sanitizeZipPart(formatUnitPart(downloadMeta.ho, '호'))}_${downloadMeta.workDate}.zip`;
      await exportPhotosToZip({
        groups: [
          {
            siteName: downloadMeta.siteName,
            workDate: downloadMeta.workDate,
            dong: downloadMeta.dong,
            ho: downloadMeta.ho,
            photos,
          },
        ],
        zipFileName,
        singleUnitMode: true,
      });
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      >
        <div className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 my-auto max-h-[92vh] flex flex-col overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#1D3C85] shrink-0" />
                <span>
                  {heading} ({photos.length}장)
                </span>
              </h3>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {subtitle}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {downloadMeta && !loading && photos.length > 0 && (
                <button
                  type="button"
                  disabled={downloadingZip}
                  onClick={() => void handleDownloadAllPhotos()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#1D3C85] hover:bg-[#142952] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {downloadingZip ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  사진 전체 저장 (.zip)
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {loading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-sm text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-[#1D3C85]" />
                현장 사진을 불러오는 중입니다...
              </div>
            ) : photos.length === 0 ? (
              <div className="py-16 text-center space-y-2 text-slate-500">
                <Camera className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-700">
                  첨부된 현장 사진이 없습니다.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {photos.map((photo, idx) => (
                  <button
                    key={photo.id || idx}
                    type="button"
                    onClick={() => setZoomPhotoIndex(idx)}
                    className="group text-left rounded-xl border border-slate-200 overflow-hidden bg-white hover:border-[#1D3C85] hover:shadow-md transition-all flex flex-col"
                  >
                    <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                      <img
                        src={photo.dataUrl}
                        alt={photo.caption || `현장 사진 ${idx + 1}`}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-900/75 text-white text-[11px] font-mono font-bold tabular-nums">
                        사진 {idx + 1}
                      </span>
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-slate-900/75 group-hover:bg-[#1D3C85] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors">
                        <ZoomIn className="w-3.5 h-3.5" />
                        확대
                      </span>
                    </div>
                    <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/70">
                      <p className="text-xs font-medium text-slate-700 truncate">
                        {photo.caption || `현장 사진 #${idx + 1}`}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {zoomPhotoIndex !== null && photos.length > 0 && (
        <PhotoZoomLightbox
          photos={photos}
          initialIndex={zoomPhotoIndex}
          title={lightboxTitle}
          onClose={() => setZoomPhotoIndex(null)}
        />
      )}
    </>
  );
}

interface WorkOrderPhotoViewerModalProps {
  order: WorkOrder;
  photos: WorkOrderPhoto[];
  loading: boolean;
  onClose: () => void;
}

/**
 * Dedicated "사진만 보기" gallery modal showing only the inspection photos for a
 * 작업지시서, with one-tap full-screen zoom via PhotoZoomLightbox.
 */
export function WorkOrderPhotoViewerModal({
  order,
  photos,
  loading,
  onClose,
}: WorkOrderPhotoViewerModalProps) {
  const unitLabel = formatDongHo(order.dong, order.ho);
  return (
    <DocumentPhotoViewerModal
      heading={`${unitLabel} 현장 사진`}
      subtitle={`${order.siteName} · ${order.workDate} · 사진을 클릭하면 확대해서 볼 수 있습니다.`}
      lightboxTitle={`${order.siteName} · ${unitLabel}`}
      photos={photos}
      loading={loading}
      downloadMeta={{
        docTypeLabel: '작업지시서',
        siteName: order.siteName,
        workDate: order.workDate,
        dong: order.dong,
        ho: order.ho,
      }}
      onClose={onClose}
    />
  );
}

interface WorkReportPhotoViewerModalProps {
  report: WorkReport;
  photos: WorkReportPhoto[];
  loading: boolean;
  onClose: () => void;
}

/**
 * Dedicated "사진만 보기" gallery modal showing only the completion photos for a
 * 작업완료확인서, with one-tap full-screen zoom via PhotoZoomLightbox.
 */
export function WorkReportPhotoViewerModal({
  report,
  photos,
  loading,
  onClose,
}: WorkReportPhotoViewerModalProps) {
  const unitLabel = formatDongHo(report.dong, report.ho);
  return (
    <DocumentPhotoViewerModal
      heading={`${unitLabel} 완료 사진`}
      subtitle={`${report.siteName} · ${report.workDate} · 사진을 클릭하면 확대해서 볼 수 있습니다.`}
      lightboxTitle={`${report.siteName} · ${unitLabel}`}
      photos={photos}
      loading={loading}
      downloadMeta={{
        docTypeLabel: '완료확인서',
        siteName: report.siteName,
        workDate: report.workDate,
        dong: report.dong,
        ho: report.ho,
      }}
      onClose={onClose}
    />
  );
}
