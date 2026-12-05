import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatKoreanDateLabel } from '../../lib/validation';

interface ResidentSignModalProps {
  siteName: string;
  dong: string;
  ho: string;
  workDate: string;
  initialName?: string;
  initialSignature?: string;
  onConfirm: (result: { residentName: string; residentSignature: string }) => void;
  onClose: () => void;
}

const CANVAS_WIDTH = 440;
const CANVAS_HEIGHT = 180;

function formatDongHoLabel(dong: string, ho: string): string {
  const cleanDong = dong.trim();
  const cleanHo = ho.trim();
  const dongText = cleanDong
    ? cleanDong.endsWith('동')
      ? cleanDong
      : `${cleanDong}동`
    : '';
  const hoText = cleanHo
    ? cleanHo.endsWith('호')
      ? cleanHo
      : `${cleanHo}호`
    : '';
  return [dongText, hoText].filter(Boolean).join('') || '—';
}

/**
 * Full-screen opaque customer-facing completion confirmation & signature screen.
 * Intentionally hides all internal repair rows, causes, quantities, and worker memos
 * when handing the smartphone to the resident for confirmation and signature.
 */
export function ResidentSignModal({
  siteName,
  dong,
  ho,
  workDate,
  initialName = '',
  initialSignature = '',
  onConfirm,
  onClose,
}: ResidentSignModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [residentName, setResidentName] = useState(initialName);
  const [hasStroke, setHasStroke] = useState(Boolean(initialSignature));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.8;

    if (initialSignature) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      };
      img.src = initialSignature;
    }
  }, [initialSignature]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    drawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setHasStroke(true);
    setErrorMessage(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPoint(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    setHasStroke(false);
  };

  const handleSubmit = () => {
    setErrorMessage(null);
    const trimmedName = residentName.trim();
    if (!trimmedName) {
      setErrorMessage('세대주(확인자) 성함을 입력해 주세요.');
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) {
      setErrorMessage('아래 서명란에 서명을 입력해 주세요.');
      return;
    }
    const dataUrl = canvas.toDataURL('image/png');
    onConfirm({
      residentName: trimmedName,
      residentSignature: dataUrl,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="세대주 하자보수 완료 확인 및 서명"
      className="fixed inset-0 z-[70] bg-white flex flex-col overflow-hidden"
    >
      {/* Top Corporate Bar + Opaque Header */}
      <div className="h-1 bg-brand-800 shrink-0" />
      <header className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/ness___01057c3d.png"
            alt="(주)네스에프엔씨"
            referrerPolicy="no-referrer"
            className="h-6 w-auto object-contain shrink-0"
          />
          <span className="text-slate-300" aria-hidden="true">
            |
          </span>
          <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
            하자보수 완료 확인
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Scrollable Customer-Facing Confirmation Content */}
      <div className="flex-1 overflow-y-auto bg-[#F6F8FB]">
        <div className="max-w-lg mx-auto px-4 sm:px-6 py-5 space-y-4">
          {/* Unit Basic Info Card (Left-aligned, no internal repair details exposed) */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4.5 h-4.5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                하자보수 완료 확인 안내
              </h2>
            </div>

            <div className="space-y-2.5 text-sm bg-brand-50/50 border border-brand-100 rounded-xl p-4 text-left">
              <div className="flex items-baseline gap-2">
                <span className="text-slate-500 font-medium shrink-0">
                  현장명 :
                </span>
                <span className="font-bold text-slate-900">{siteName}</span>
              </div>
              <div className="flex items-baseline gap-2 border-t border-brand-100 pt-2.5">
                <span className="text-slate-500 font-medium shrink-0">
                  동호수 :
                </span>
                <span className="font-bold text-slate-900">
                  {formatDongHoLabel(dong, ho)}
                </span>
              </div>
              <div className="flex items-baseline gap-2 border-t border-brand-100 pt-2.5">
                <span className="text-slate-500 font-medium shrink-0">
                  완료일 :
                </span>
                <span className="font-mono font-semibold text-brand-800 tabular-nums">
                  {formatKoreanDateLabel(workDate)}
                </span>
              </div>
            </div>

            <p className="text-sm sm:text-[15px] font-semibold text-slate-800 leading-relaxed pt-0.5">
              상기 세대의 마루 하자보수 작업이 이상 없이 완료되었음을 확인합니다.
            </p>
          </div>

          {/* Signer Name + Signature Pad */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="resident-signer-name"
                className="block text-sm font-bold text-slate-900"
              >
                세대주(확인자) 성함 <span className="text-red-500">*</span>
              </label>
              <input
                id="resident-signer-name"
                type="text"
                maxLength={40}
                value={residentName}
                onChange={(e) => {
                  setResidentName(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="성함을 입력해 주세요 (예: 홍길동)"
                className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  세대주 서명 <span className="text-red-500">*</span>
                </span>
                <button
                  type="button"
                  onClick={handleClear}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  다시 쓰기
                </button>
              </div>

              <div className="relative rounded-xl border-2 border-dashed border-slate-300 hover:border-brand-600/60 bg-white overflow-hidden transition-colors">
                <canvas
                  ref={canvasRef}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="w-full h-44 touch-none cursor-crosshair block bg-white"
                />
                {/* Subtle Signature Baseline Guide (overlay only, not exported into PNG) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-6 right-6 bottom-8 border-b border-slate-200"
                />
                {!hasStroke && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400 select-none">
                    여기에 손가락 또는 마우스로 서명해 주세요
                  </div>
                )}
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Sticky Action Footer */}
      <footer className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white shrink-0 pb-safe">
        <div className="max-w-lg mx-auto flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-semibold whitespace-nowrap transition-colors"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="flex-1 min-h-[48px] px-5 py-2.5 rounded-xl bg-brand-700 hover:bg-brand-800 active:scale-[0.99] text-white text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            확인 및 서명 완료
          </button>
        </div>
      </footer>
    </div>
  );
}
