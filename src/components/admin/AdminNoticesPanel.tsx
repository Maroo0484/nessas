import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Notice } from '../../types/domain';
import {
  createNotice,
  deleteNotice,
  updateNotice,
} from '../../lib/firestoreService';

interface AdminNoticesPanelProps {
  notices: Notice[];
  loading: boolean;
  adminUid: string;
}

type NoticeFilter = 'all' | 'active' | 'popup' | 'hidden';

function formatDateTime(ts: Notice['createdAt']): string {
  if (!ts) return '-';
  const d = ts.toDate();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

export function AdminNoticesPanel({
  notices,
  loading,
  adminUid,
}: AdminNoticesPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<NoticeFilter>('all');

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [showPopup, setShowPopup] = useState(true);
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const stats = useMemo(() => {
    let active = 0;
    let popup = 0;
    let hidden = 0;
    for (const n of notices) {
      if (n.isActive) {
        active += 1;
        if (n.showPopup) popup += 1;
      } else {
        hidden += 1;
      }
    }
    return { all: notices.length, active, popup, hidden };
  }, [notices]);

  const filteredNotices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notices.filter((n) => {
      if (filter === 'active' && !n.isActive) return false;
      if (filter === 'popup' && !(n.isActive && n.showPopup)) return false;
      if (filter === 'hidden' && n.isActive) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
      );
    });
  }, [notices, searchQuery, filter]);

  const openCreateModal = () => {
    setEditingNotice(null);
    setTitle('');
    setContent('');
    setIsActive(true);
    setShowPopup(true);
    setIsPinned(false);
    setErrorMsg(null);
    setEditorOpen(true);
  };

  const openEditModal = (notice: Notice) => {
    setEditingNotice(notice);
    setTitle(notice.title);
    setContent(notice.content);
    setIsActive(notice.isActive);
    setShowPopup(notice.showPopup);
    setIsPinned(notice.isPinned);
    setErrorMsg(null);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    setEditorOpen(false);
    setEditingNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle) {
      setErrorMsg('공지 제목을 입력해 주세요.');
      return;
    }
    if (!cleanContent) {
      setErrorMsg('공지 내용을 입력해 주세요.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (editingNotice) {
        await updateNotice(editingNotice.id, {
          title: cleanTitle,
          content: cleanContent,
          isActive,
          showPopup,
          isPinned,
        });
        setFeedbackMsg('공지사항이 수정되었습니다.');
      } else {
        await createNotice({
          title: cleanTitle,
          content: cleanContent,
          isActive,
          showPopup,
          isPinned,
          adminUid,
        });
        setFeedbackMsg('새 공지사항이 등록되었습니다.');
      }
      setEditorOpen(false);
      setEditingNotice(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '공지사항 저장 중 오류가 발생했습니다.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleField = async (
    notice: Notice,
    field: 'isActive' | 'showPopup' | 'isPinned'
  ) => {
    setBusyId(notice.id);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await updateNotice(notice.id, { [field]: !notice[field] });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '공지 상태 변경 중 오류가 발생했습니다.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (noticeId: string) => {
    setBusyId(noticeId);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await deleteNotice(noticeId);
      setConfirmDeleteId(null);
      setFeedbackMsg('공지사항이 삭제되었습니다.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '공지사항 삭제 중 오류가 발생했습니다.'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-500 hover:text-red-800 p-1"
            aria-label="오류 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {feedbackMsg && (
        <div
          role="status"
          className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{feedbackMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-emerald-600 hover:text-emerald-900 p-1"
            aria-label="알림 닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="공지 제목 또는 내용 검색..."
              aria-label="공지 검색"
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'all', label: '전체', count: stats.all },
                { id: 'active', label: '게시중', count: stats.active },
                { id: 'popup', label: '로그인 팝업', count: stats.popup },
                { id: 'hidden', label: '숨김', count: stats.hidden },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  filter === item.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label} {item.count}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          새 공지 등록
        </button>
      </div>

      {/* Notices List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : notices.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <Megaphone className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                등록된 공지사항이 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                공지를 등록하면 작업자가 로그인할 때 팝업으로 안내하고, 상단 공지 메뉴에서도 언제든 확인할 수 있습니다.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              첫 공지 작성하기
            </button>
          </div>
        ) : filteredNotices.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-600">
              검색 조건에 맞는 공지사항이 없습니다.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFilter('all');
              }}
              className="text-xs font-semibold text-timber-700 hover:underline underline-offset-4"
            >
              필터 초기화
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredNotices.map((notice) => {
              const isBusy = busyId === notice.id;
              return (
                <div
                  key={notice.id}
                  className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4 transition-colors ${
                    notice.isActive ? 'bg-white' : 'bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center flex-wrap gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          notice.isActive ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {notice.isActive ? '게시중' : '숨김'}
                      </span>
                      {notice.isPinned && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-timber-700">
                            <Pin className="w-3.5 h-3.5" />
                            중요 고정
                          </span>
                        </>
                      )}
                      {notice.showPopup && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <Bell className="w-3.5 h-3.5" />
                            로그인 팝업
                          </span>
                        </>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-slate-500">
                        {formatDateTime(notice.createdAt)}
                      </span>
                    </div>

                    <h3
                      className={`text-base font-bold ${
                        notice.isActive ? 'text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      {notice.title}
                    </h3>

                    <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed line-clamp-3">
                      {notice.content}
                    </p>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleField(notice, 'showPopup')}
                      title="로그인 팝업 표시 여부 전환"
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        notice.showPopup
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      {notice.showPopup ? '팝업 켜짐' : '팝업 꺼짐'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleField(notice, 'isPinned')}
                      title="상단 고정 전환"
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        notice.isPinned
                          ? 'border-timber-300 bg-timber-50 text-timber-800 hover:bg-timber-100'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      {notice.isPinned ? '고정됨' : '고정'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleField(notice, 'isActive')}
                      title="게시/숨김 전환"
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        notice.isActive
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {notice.isActive ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          게시중
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          숨김
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(notice)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      수정
                    </button>

                    {confirmDeleteId === notice.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(notice.id)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          {isBusy ? '삭제중...' : '삭제 확인'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs font-medium whitespace-nowrap"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(notice.id)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-red-300 hover:bg-red-50 text-slate-500 hover:text-red-700 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        삭제
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="notice-editor-title"
        >
          <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Megaphone className="w-5 h-5 text-timber-700" />
                <h2
                  id="notice-editor-title"
                  className="text-base font-bold text-slate-900"
                >
                  {editingNotice ? '공지사항 수정' : '새 공지사항 등록'}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                disabled={saving}
                aria-label="닫기"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label
                  htmlFor="notice-title"
                  className="block text-sm font-semibold text-slate-800"
                >
                  공지 제목 <span className="text-red-600">*</span>
                </label>
                <input
                  id="notice-title"
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="예: 12월 현장 출퇴근 및 작업지시서 작성 안내"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  required
                />
                <p className="text-xs text-slate-400 text-right tabular-nums">
                  {title.length} / 100
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="notice-content"
                  className="block text-sm font-semibold text-slate-800"
                >
                  공지 내용 <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="notice-content"
                  rows={7}
                  maxLength={2000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="작업자들에게 전달할 공지 내용을 입력해 주세요."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600 resize-y"
                  required
                />
                <p className="text-xs text-slate-400 text-right tabular-nums">
                  {content.length} / 2000
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-100/70">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="w-4 h-4 accent-timber-700"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">작업자 게시</div>
                    <div className="text-slate-500">체크 시 노출</div>
                  </div>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-100/70">
                  <input
                    type="checkbox"
                    checked={showPopup}
                    onChange={(e) => setShowPopup(e.target.checked)}
                    className="w-4 h-4 accent-timber-700"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">로그인 팝업</div>
                    <div className="text-slate-500">접속 시 바로 표시</div>
                  </div>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-100/70">
                  <input
                    type="checkbox"
                    checked={isPinned}
                    onChange={(e) => setIsPinned(e.target.checked)}
                    className="w-4 h-4 accent-timber-700"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-900">상단 고정</div>
                    <div className="text-slate-500">목록 최상단</div>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={closeEditor}
                  disabled={saving}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingNotice ? '수정 저장' : '공지 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
