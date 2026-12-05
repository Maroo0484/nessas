import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { AdminAccount } from '../../types/domain';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  formatAdminLoginId,
} from '../../lib/firebase';
import {
  createPasswordAdminAccount,
  deleteAdminAccount,
} from '../../lib/firestoreService';

interface AdminAccountsModalProps {
  admins: AdminAccount[];
  currentAdminUid: string;
  onClose: () => void;
}

function formatDate(ts: AdminAccount['createdAt']): string {
  if (!ts) return '-';
  const d = ts.toDate();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd}`;
}

export function AdminAccountsModal({
  admins,
  currentAdminUid,
  onClose,
}: AdminAccountsModalProps) {
  const [loginId, setLoginId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanId = loginId.trim();
    if (!cleanId) {
      setErrorMsg('아이디를 입력해 주세요.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('비밀번호는 6자 이상으로 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createPasswordAdminAccount({
        loginId: cleanId,
        displayName: displayName.trim() || cleanId,
        password,
      });
      setLoginId('');
      setDisplayName('');
      setPassword('');
      setSuccessMsg(
        `관리자 계정 '${formatAdminLoginId(created.email)}'이(가) 등록되었습니다. 이제 PC 관리자 로그인 화면에서 해당 아이디와 비밀번호로 로그인할 수 있습니다.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '관리자 계정 등록 중 오류가 발생했습니다.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (uid: string) => {
    setDeletingUid(uid);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteAdminAccount(uid);
      setConfirmDeleteUid(null);
      setSuccessMsg('선택한 관리자 계정의 권한이 해제되었습니다.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : '관리자 권한 해제 중 오류가 발생했습니다.'
      );
    } finally {
      setDeletingUid(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-accounts-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-timber-100 text-timber-700 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="admin-accounts-title"
                className="text-base font-bold text-slate-900"
              >
                관리자 계정 관리
              </h2>
              <p className="text-xs text-slate-500">
                아이디·비밀번호 전용 관리자 계정을 추가하거나 권한을 관리합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-xs sm:text-sm text-red-800 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs sm:text-sm text-emerald-900 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Create Password Admin Form */}
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <UserPlus className="w-4 h-4 text-timber-700" />
              <span>새 관리자 계정 추가</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="new-admin-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  로그인 아이디 <span className="text-red-600">*</span>
                </label>
                <input
                  id="new-admin-id"
                  type="text"
                  autoComplete="off"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="영문/숫자 (예: nessfnc)"
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  required
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="new-admin-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  표시 이름 (선택)
                </label>
                <input
                  id="new-admin-name"
                  type="text"
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="비워두면 아이디 사용"
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="new-admin-password"
                className="block text-xs font-semibold text-slate-700"
              >
                비밀번호 (6자 이상) <span className="text-red-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="new-admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="비밀번호 입력"
                  className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  계정 등록 중...
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  관리자 계정 생성 및 권한 부여
                </>
              )}
            </button>
          </form>

          {/* Registered Admins List */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
              등록된 관리자 계정
            </h3>

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
              {/* Primary Bootstrap Admin */}
              <div className="px-4 py-3 bg-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {BOOTSTRAP_ADMIN_EMAIL}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    기본 최고 관리자 (Google 계정)
                  </p>
                </div>
                <span className="text-xs font-semibold text-emerald-700 shrink-0">
                  기본
                </span>
              </div>

              {admins.map((admin) => {
                const isSelf = admin.id === currentAdminUid;
                const isBusy = deletingUid === admin.id;
                return (
                  <div
                    key={admin.id}
                    className="px-4 py-3 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {formatAdminLoginId(admin.email)}
                        </span>
                        {admin.name &&
                          admin.name !== formatAdminLoginId(admin.email) && (
                            <span className="text-xs text-slate-500 truncate">
                              ({admin.name})
                            </span>
                          )}
                      </div>
                      <p className="text-xs text-slate-400 font-mono mt-0.5">
                        등록일: {formatDate(admin.createdAt)}
                      </p>
                    </div>

                    {isSelf ? (
                      <span className="text-xs font-semibold text-timber-700 shrink-0">
                        현재 로그인
                      </span>
                    ) : confirmDeleteUid === admin.id ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(admin.id)}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                        >
                          {isBusy ? '해제중...' : '해제 확인'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteUid(null)}
                          className="min-h-[32px] px-2 py-1 rounded-lg border border-slate-300 text-slate-600 text-xs"
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteUid(admin.id)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 hover:border-red-300 hover:bg-red-50 text-slate-500 hover:text-red-700 text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        권한 해제
                      </button>
                    )}
                  </div>
                );
              })}

              {admins.length === 0 && (
                <div className="px-4 py-4 text-center text-xs text-slate-500 bg-slate-50/40">
                  추가 등록된 아이디/비밀번호 관리자 계정이 아직 없습니다.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
