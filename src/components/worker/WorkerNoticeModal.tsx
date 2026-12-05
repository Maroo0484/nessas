import React, { useState } from 'react';
import { Bell, ChevronDown, ChevronUp, Megaphone, Pin, X } from 'lucide-react';
import type { Notice } from '../../types/domain';

interface WorkerNoticeModalProps {
  mode: 'popup' | 'list';
  notices: Notice[];
  onClose: () => void;
  onDismissToday?: () => void;
}

function formatDate(ts: Notice['createdAt']): string {
  if (!ts) return '';
  const d = ts.toDate();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

export function WorkerNoticeModal({
  mode,
  notices,
  onClose,
  onDismissToday,
}: WorkerNoticeModalProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    notices[0]?.id ?? null
  );

  const isPopup = mode === 'popup';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="worker-notice-modal-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="h-1 bg-brand-800 shrink-0" />
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-200/70 text-brand-700 flex items-center justify-center shrink-0">
              {isPopup ? (
                <Bell className="w-5 h-5" />
              ) : (
                <Megaphone className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="worker-notice-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                {isPopup ? '공지사항' : '공지사항 목록'}
              </h2>
              {!isPopup && (
                <p className="text-xs text-slate-500">
                  등록된 공지 {notices.length}건
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="공지 닫기"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-[#F6F8FB]">
          {notices.length === 0 ? (
            <div className="py-10 text-center space-y-2 bg-white rounded-xl border border-slate-200">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                <Megaphone className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-700">
                현재 게시된 공지사항이 없습니다.
              </p>
            </div>
          ) : isPopup ? (
            notices.map((notice, index) => (
              <article
                key={notice.id}
                className={`rounded-xl border p-4 space-y-2.5 ${
                  index === 0
                    ? 'border-brand-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-2 text-xs">
                      {notice.isPinned && (
                        <span className="inline-flex items-center gap-1 font-semibold text-brand-700">
                          <Pin className="w-3 h-3" />
                          중요
                        </span>
                      )}
                      {notice.createdAt && (
                        <span className="font-mono text-slate-500 tabular-nums">
                          {formatDate(notice.createdAt)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug">
                      {notice.title}
                    </h3>
                  </div>
                </div>
                <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed pt-2 border-t border-slate-100">
                  {notice.content}
                </div>
              </article>
            ))
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {notices.map((notice) => {
                const isOpen = expandedId === notice.id;
                return (
                  <div key={notice.id} className="bg-white">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(isOpen ? null : notice.id)
                      }
                      className="w-full text-left px-4 py-3.5 hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          {notice.isPinned && (
                            <span className="inline-flex items-center gap-1 font-semibold text-brand-700">
                              <Pin className="w-3 h-3" />
                              중요
                            </span>
                          )}
                          {notice.showPopup && (
                            <span className="font-semibold text-amber-700">
                              팝업
                            </span>
                          )}
                          <span className="font-mono text-slate-400 tabular-nums">
                            {formatDate(notice.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {notice.title}
                        </p>
                      </div>
                      <span className="text-slate-400 shrink-0">
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="px-4 pb-4 pt-2.5 bg-brand-50/40 border-t border-slate-100 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {notice.content}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          {isPopup && onDismissToday ? (
            <button
              type="button"
              onClick={onDismissToday}
              className="min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              오늘 하루 보지 않기
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
