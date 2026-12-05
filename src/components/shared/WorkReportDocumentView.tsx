import React from 'react';
import { Camera, Loader2, ZoomIn } from 'lucide-react';
import type { WorkReport, WorkReportPhoto } from '../../types/domain';
import {
  formatDocumentNumber,
  formatDongHo,
  formatKoreanDateLabel,
  formatUnitPart,
} from '../../lib/validation';

interface WorkReportDocumentViewProps {
  report: WorkReport;
  photos?: WorkReportPhoto[];
  documentSequence?: number;
  photosLoading?: boolean;
  forPdf?: boolean;
  /**
   * Controls page composition:
   * - 'all': full on-screen preview (document + clickable photos)
   * - 'document-only': PDF Page 1 (앞장) without photos
   * - 'photos-only': PDF Back Page (뒷장) dedicated photo attachment sheet (up to 6 per page)
   */
  sectionMode?: 'all' | 'document-only' | 'photos-only';
  photoStartIndex?: number;
  totalPhotoCount?: number;
  photoPageLabel?: string;
  onPhotoClick?: (index: number) => void;
}

/**
 * Executive, print & A4-PDF ready 완료 확인서 document view styled with
 * (주)네스에프엔씨 corporate navy accents, supporting attached completion photos.
 */
export function WorkReportDocumentView({
  report,
  photos = [],
  documentSequence,
  photosLoading = false,
  forPdf = false,
  sectionMode = 'all',
  photoStartIndex = 0,
  totalPhotoCount,
  photoPageLabel,
  onPhotoClick,
}: WorkReportDocumentViewProps) {
  const displayRows = Math.max(10, report.items.length);
  const completedCount = report.completedCount ?? 1;
  const effectivePhotoCount =
    totalPhotoCount ??
    (photos.length > 0 ? photos.length : report.photoCount ?? 0);
  const documentNumber = formatDocumentNumber(
    report.siteName,
    report.workDate,
    documentSequence
  );

  // Dedicated PDF Back Page (뒷장): Attached Completion Photos Sheet (up to 6 per page)
  if (sectionMode === 'photos-only') {
    return (
      <div className="bg-white border border-slate-300 text-slate-900 text-xs sm:text-sm overflow-hidden">
        <div className="h-1.5 bg-[#142952]" />

        <div className="px-7 py-6 space-y-4">
          <div className="space-y-3">
            <div className="flex justify-start">
              <div className="text-[11px] text-slate-500 tabular-nums">
                <span className="font-semibold text-slate-500 mr-1.5">문서번호</span>
                <span className="font-mono text-slate-700">{documentNumber}</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-slate-600">첨부사진 {effectivePhotoCount}장</span>
                {photoPageLabel && (
                  <>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="font-semibold text-[#142952]">
                      {photoPageLabel}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="text-center">
              <h2 className="text-lg font-bold tracking-[0.26em] text-[#142952] pl-[0.26em] pb-2">
                완료 확인서 현장 사진
              </h2>
              <div className="border-b-2 border-[#142952]" />
              <div className="h-[2px] border-b border-slate-300" />
            </div>
          </div>

          {/* Compact Unit Reference Strip */}
          <div className="border border-slate-300 overflow-hidden text-xs">
            <div className="grid grid-cols-12">
              <div className="col-span-2 bg-[#F3F6FB] border-r border-slate-300 py-2 px-2 font-bold text-[#142952] text-center">
                현장명
              </div>
              <div className="col-span-5 border-r border-slate-300 py-2 px-3 font-bold text-slate-900 truncate">
                {report.siteName}
              </div>
              <div className="col-span-2 bg-[#F3F6FB] border-r border-slate-300 py-2 px-2 font-bold text-[#142952] text-center">
                동 · 호수
              </div>
              <div className="col-span-3 py-2 px-2.5 font-semibold text-slate-900 text-center">
                {formatDongHo(report.dong, report.ho)}
              </div>
            </div>
          </div>

          {/* 2-Column Photo Grid Sized to Fit 1~6 Photos Cleanly on A4 Back Page */}
          <div className="grid grid-cols-2 gap-3.5 pt-1">
            {photos.map((photo, idx) => {
              const displayIdx = photoStartIndex + idx + 1;
              return (
                <figure
                  key={photo.id || displayIdx}
                  className="border border-slate-300 overflow-hidden bg-white flex flex-col"
                >
                  <div className="bg-[#F3F6FB] border-b border-slate-300 px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-[#142952] font-mono tabular-nums shrink-0">
                      사진 {String(displayIdx).padStart(2, '0')}
                    </span>
                    {photo.caption && (
                      <span className="text-slate-700 font-medium truncate ml-2">
                        {photo.caption}
                      </span>
                    )}
                  </div>
                  <div className="aspect-[4/3] w-full bg-slate-100 flex items-center justify-center overflow-hidden">
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || `완료 현장 사진 ${displayIdx}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </figure>
              );
            })}
          </div>

          {/* Bottom Centered Company Logo */}
          <div className="pt-5 pb-1 flex justify-center">
            <img
              src="/assets/aistudio/ness___01057c3d.png"
              alt="(주)네스에프엔씨"
              referrerPolicy="no-referrer"
              className="h-14 w-auto object-contain"
            />
          </div>
        </div>
      </div>
    );
  }

  const showPhotosInline = sectionMode === 'all';

  return (
    <div
      className={`bg-white border border-slate-300 text-slate-900 text-xs sm:text-sm overflow-hidden ${
        forPdf ? '' : 'rounded-md shadow-[0_2px_12px_rgba(15,23,42,0.06)]'
      }`}
    >
      {/* Corporate Executive Top Bar */}
      <div className="h-1.5 bg-[#142952]" />

      <div
        className={`${
          forPdf ? 'px-7 py-6' : 'px-4 sm:px-8 py-5 sm:py-7'
        } space-y-5`}
      >
        {/* Top Document Number (Left) & Formal Double-Rule Title */}
        <div className="space-y-3">
          <div className="flex justify-start">
            <div className="text-[11px] text-slate-500 tabular-nums">
              <span className="font-semibold text-slate-500 mr-1.5">문서번호</span>
              <span className="font-mono text-slate-700">{documentNumber}</span>
              {effectivePhotoCount > 0 && (
                <>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="text-slate-600">
                    첨부사진 {effectivePhotoCount}장
                    {sectionMode === 'document-only' ? ' (뒷장)' : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="text-center">
            <h2 className="text-xl sm:text-[24px] font-bold tracking-[0.34em] text-[#142952] pl-[0.34em] pb-2.5">
              완 료 확 인 서
            </h2>
            <div className="border-b-2 border-[#142952]" />
            <div className="h-[2px] border-b border-slate-300" />
          </div>
        </div>

        {/* Basic Info Grid: 현장명 / 처리건수 / 동 / 호수 */}
        <div className="border border-slate-300 overflow-hidden">
          <div className="grid grid-cols-12 border-b border-slate-300">
            <div
              className={`${
                forPdf ? 'col-span-2' : 'col-span-3 sm:col-span-2'
              } bg-[#F3F6FB] border-r border-slate-300 py-2.5 px-2.5 font-bold text-[#142952] text-center flex items-center justify-center`}
            >
              현장명
            </div>
            <div
              className={`${
                forPdf ? 'col-span-6' : 'col-span-9 sm:col-span-6'
              } ${
                forPdf ? 'border-r border-slate-300' : 'sm:border-r border-slate-300'
              } py-2.5 px-3.5 font-bold text-slate-900 flex items-center`}
            >
              {report.siteName}
            </div>
            <div
              className={`${
                forPdf
                  ? 'col-span-2'
                  : 'col-span-3 sm:col-span-2 border-t sm:border-t-0'
              } bg-[#F3F6FB] border-r border-slate-300 py-2.5 px-2.5 font-bold text-[#142952] text-center flex items-center justify-center`}
            >
              처리건수
            </div>
            <div
              className={`${
                forPdf
                  ? 'col-span-2'
                  : 'col-span-9 sm:col-span-2 border-t sm:border-t-0'
              } border-slate-300 py-2.5 px-3 font-bold text-[#1B3A7A] font-mono tabular-nums flex items-center justify-start sm:justify-center`}
            >
              {completedCount}건
            </div>
          </div>

          <div className="grid grid-cols-12">
            <div
              className={`${
                forPdf ? 'col-span-2' : 'col-span-3 sm:col-span-2'
              } bg-[#F3F6FB] border-r border-slate-300 py-2.5 px-2.5 font-bold text-[#142952] text-center flex items-center justify-center`}
            >
              동
            </div>
            <div
              className={`${
                forPdf ? 'col-span-4' : 'col-span-3 sm:col-span-4'
              } border-r border-slate-300 py-2.5 px-3.5 font-semibold text-slate-900 flex items-center`}
            >
              {formatUnitPart(report.dong, '동') || '—'}
            </div>
            <div
              className={`${
                forPdf ? 'col-span-2' : 'col-span-3 sm:col-span-2'
              } bg-[#F3F6FB] border-r border-slate-300 py-2.5 px-2.5 font-bold text-[#142952] text-center flex items-center justify-center`}
            >
              호수
            </div>
            <div
              className={`${
                forPdf ? 'col-span-4' : 'col-span-3 sm:col-span-4'
              } py-2.5 px-3.5 font-semibold text-slate-900 flex items-center`}
            >
              {formatUnitPart(report.ho, '호') || '—'}
            </div>
          </div>
        </div>

        {/* Section 01: Repair Items Table */}
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-slate-200">
            <h3 className="text-xs sm:text-sm font-bold text-[#142952] tracking-tight">
              <span className="font-mono text-[#1B3A7A] mr-1.5">01.</span>
              보수 내용
            </h3>
            <span className="text-[11px] text-slate-500 tabular-nums">
              완료처리 <strong className="text-[#1B3A7A] font-semibold">{completedCount}건</strong>
              <span className="mx-1.5 text-slate-300">|</span>
              보수내역 <strong className="text-slate-700 font-semibold">{report.items.length}개 항목</strong>
            </span>
          </div>

          <div
            className={`${
              forPdf ? '' : 'overflow-x-auto'
            } border-t-2 border-b-2 border-[#142952] border-x border-x-slate-300`}
          >
            <table
              className={`w-full ${forPdf ? '' : 'min-w-[660px]'} border-collapse text-xs`}
            >
              <thead>
                <tr className="bg-[#F3F6FB] border-b border-slate-400 text-[#142952]">
                  <th className="py-2.5 px-1.5 border-r border-slate-300 w-10 text-center font-bold">
                    순번
                  </th>
                  <th className="py-2.5 px-2 border-r border-slate-300 w-20 text-center font-bold">
                    위치
                  </th>
                  <th className="py-2.5 px-2 border-r border-slate-300 w-20 text-center font-bold">
                    원인
                  </th>
                  <th className="py-2.5 px-2 border-r border-slate-300 text-center font-bold">
                    하자내용
                  </th>
                  <th className="py-2.5 px-2 border-r border-slate-300 w-28 text-center font-bold">
                    보수방법
                  </th>
                  <th className="py-2.5 px-1.5 border-r border-slate-300 w-14 text-center font-bold">
                    단위
                  </th>
                  <th className="py-2.5 px-1.5 border-r border-slate-300 w-14 text-center font-bold">
                    수량
                  </th>
                  <th className="py-2.5 px-2 text-center w-24 font-bold">비고</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: displayRows }).map((_, idx) => {
                  const item = report.items[idx];
                  return (
                    <tr
                      key={idx}
                      className="border-b border-slate-200 last:border-b-0 h-8 even:bg-[#FAFBFD]"
                    >
                      <td className="py-1.5 px-1.5 border-r border-slate-200 text-center font-mono tabular-nums text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-200 font-medium text-slate-800">
                        {item?.location || ''}
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-200 text-slate-700">
                        {item?.cause || ''}
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-200 font-medium text-slate-900">
                        {item?.defectContent || ''}
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-200 text-slate-800">
                        {item?.repairMethod || ''}
                      </td>
                      <td className="py-1.5 px-1.5 border-r border-slate-200 text-center text-slate-700">
                        {item?.unit || ''}
                      </td>
                      <td className="py-1.5 px-1.5 border-r border-slate-200 text-center font-mono font-semibold tabular-nums text-slate-900">
                        {item?.quantity || ''}
                      </td>
                      <td className="py-1.5 px-2 text-slate-600">
                        {item?.note || ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Calm Confirmation Statement, Date, and Vertical Bottom-Right Signature Block */}
        <div className="pt-4 pb-1 space-y-5">
          <div className="text-center space-y-2">
            <p className="text-xs sm:text-sm font-medium text-slate-700">
              상기 하자에 대하여 마루 하자보수 작업이 이상 없이 완료되었음을 확인합니다.
            </p>
            <p className="text-sm sm:text-base font-semibold font-mono tabular-nums text-[#142952] tracking-wider">
              {formatKoreanDateLabel(report.workDate)}
            </p>
          </div>

          <div className="flex justify-end">
            <div
              className={`${
                forPdf ? 'w-76' : 'w-full sm:w-76'
              } border-y border-slate-200 divide-y divide-slate-200`}
            >
              {/* 세대주 */}
              <div className="py-2.5 px-2 flex items-center justify-between gap-3 min-h-[48px]">
                <span className="w-20 text-xs font-medium text-slate-500 shrink-0">
                  세대주
                </span>
                <div className="flex-1 flex items-center justify-end gap-2 min-w-0">
                  {report.residentSignature || report.residentName ? (
                    <div className="flex items-center gap-2 min-w-0">
                      {report.residentName && (
                        <span className="text-xs sm:text-sm font-semibold text-slate-800 shrink-0">
                          {report.residentName}
                        </span>
                      )}
                      {report.residentSignature && (
                        <img
                          src={report.residentSignature}
                          alt="세대주 서명"
                          className="h-10 max-w-[110px] object-contain"
                        />
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">미서명</span>
                  )}
                  <span className="text-[11px] text-slate-400 shrink-0">(인)</span>
                </div>
              </div>

              {/* 작업자 */}
              <div className="py-2.5 px-2 flex items-center justify-between gap-3 min-h-[40px]">
                <span className="w-20 text-xs font-medium text-slate-500 shrink-0">
                  작업자
                </span>
                <div className="flex-1 flex items-center justify-end min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
                    {report.workerNames}
                  </span>
                </div>
              </div>

              {/* 현장담당자 */}
              <div className="py-2.5 px-2 flex items-center justify-between gap-3 min-h-[48px]">
                <span className="w-20 text-xs font-medium text-slate-500 shrink-0">
                  현장담당자
                </span>
                <div className="flex-1 flex items-center justify-end gap-2 min-w-0">
                  {report.managerSignature ? (
                    <div className="flex items-center gap-2 min-w-0">
                      {report.managerName && (
                        <span className="text-xs sm:text-sm font-semibold text-slate-800 shrink-0">
                          {report.managerName}
                        </span>
                      )}
                      <img
                        src={report.managerSignature}
                        alt="현장담당자 서명"
                        className="h-10 max-w-[110px] object-contain"
                      />
                    </div>
                  ) : (
                    <span className="text-xs text-amber-700/80 font-medium">
                      일괄 서명 대기
                    </span>
                  )}
                  <span className="text-[11px] text-slate-400 shrink-0">(인)</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Section 02 (On-screen only): 완료 현장 사진 with Click-to-Zoom */}
        {showPhotosInline &&
          (photosLoading || photos.length > 0 || (report.photoCount ?? 0) > 0) && (
            <div className="space-y-2.5 pt-2">
              <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-slate-200">
                <h3 className="text-xs sm:text-sm font-bold text-[#142952] tracking-tight">
                  <span className="font-mono text-[#1B3A7A] mr-1.5">02.</span>
                  완료 현장 사진
                </h3>
                <span className="text-[11px] text-slate-500">
                  총 <strong className="font-mono text-slate-700">{effectivePhotoCount}장</strong>
                  {!forPdf && onPhotoClick && photos.length > 0
                    ? ' · 사진 클릭 시 확대'
                    : ''}
                </span>
              </div>

              {photosLoading ? (
                <div className="border border-slate-200 py-8 flex items-center justify-center gap-2 text-xs text-slate-500 bg-slate-50">
                  <Loader2 className="w-4 h-4 animate-spin text-[#1B3A7A]" />
                  완료 사진을 불러오는 중입니다...
                </div>
              ) : photos.length === 0 ? (
                <div className="border border-slate-200 py-6 flex items-center justify-center gap-2 text-xs text-slate-400 bg-slate-50">
                  <Camera className="w-4 h-4" />
                  첨부된 사진이 없습니다.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {photos.map((photo, idx) => (
                    <figure
                      key={photo.id || idx}
                      className={`border border-slate-300 overflow-hidden bg-white flex flex-col ${
                        onPhotoClick
                          ? 'group cursor-pointer hover:border-[#1B3A7A] transition-colors'
                          : ''
                      }`}
                      onClick={() => onPhotoClick?.(idx)}
                    >
                      <div className="bg-[#F3F6FB] border-b border-slate-300 px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[#142952] font-mono tabular-nums">
                          사진 {String(idx + 1).padStart(2, '0')}
                        </span>
                        {photo.caption && (
                          <span className="text-slate-700 font-medium truncate ml-2">
                            {photo.caption}
                          </span>
                        )}
                      </div>
                      <div className="relative aspect-[4/3] w-full bg-slate-100 flex items-center justify-center overflow-hidden">
                        <img
                          src={photo.dataUrl}
                          alt={photo.caption || `완료 현장 사진 ${idx + 1}`}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                        {onPhotoClick && (
                          <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded bg-slate-900/75 group-hover:bg-[#142952] text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors">
                            <ZoomIn className="w-3.5 h-3.5" />
                            확대
                          </span>
                        )}
                      </div>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          )}

        {/* Bottom Centered Company Logo */}
        <div className="pt-5 pb-1 flex justify-center">
          <img
            src="/assets/aistudio/ness___01057c3d.png"
            alt="(주)네스에프엔씨"
            referrerPolicy="no-referrer"
            className="h-14 sm:h-16 w-auto object-contain"
          />
        </div>
      </div>
    </div>
  );
}
