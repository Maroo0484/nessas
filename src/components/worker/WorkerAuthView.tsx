import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Monitor,
  UserPlus,
  Users,
} from 'lucide-react';
import type { Team, Worker } from '../../types/domain';
import {
  loginWorkerWithCredentials,
  registerWorker,
} from '../../lib/firestoreService';
import {
  formatPhoneNumber,
  SCHEMA_LIMITS,
  validateWorkerAuthInput,
} from '../../lib/validation';
import { COMPANY_LOGO_SRC, COMPANY_NAME } from '../BrandMark';

interface WorkerAuthViewProps {
  teams: Team[];
  teamsLoading: boolean;
  onAuthenticated: (worker: Worker) => void;
  onSwitchToAdmin: () => void;
}

export function WorkerAuthView({
  teams,
  teamsLoading,
  onAuthenticated,
  onSwitchToAdmin,
}: WorkerAuthViewProps) {
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleTabChange = (nextTab: 'login' | 'signup') => {
    setTab(nextTab);
    setErrorMessage(null);
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhone(formatPhoneNumber(e.target.value));
    if (errorMessage) setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const validationError = validateWorkerAuthInput(name, phone);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    if (tab === 'signup') {
      const team = teams.find((t) => t.id === selectedTeamId);
      if (!team) {
        setErrorMessage('소속팀을 선택해 주세요.');
        return;
      }

      setSubmitting(true);
      try {
        const result = await registerWorker({ name, phone, team });
        if (!result.ok) {
          setErrorMessage(result.message);
          return;
        }
        onAuthenticated(result.worker);
      } catch {
        setErrorMessage('회원가입 중 서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const result = await loginWorkerWithCredentials(name, phone);
      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }
      onAuthenticated(result.worker);
    } catch {
      setErrorMessage('로그인 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col justify-between">
      <div className="w-full max-w-md mx-auto px-4 pt-10 pb-8 sm:px-6 sm:pt-14 flex-1 flex flex-col justify-center">
        {/* Top Brand Title (Strictly A/S현장관리 only, per user request) */}
        <div className="text-center mb-7">
          <h1 className="text-3xl sm:text-4xl font-bold text-brand-900 tracking-tight leading-snug">
            <span className="block">A/S현장관리</span>
          </h1>
        </div>

        {/* Elevated Auth Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-[0_2px_12px_rgba(15,23,42,0.05)] overflow-hidden">
          <div className="h-1 bg-brand-800" />
          <div className="p-6 sm:p-7">
            {/* Segmented Auth Mode Switcher */}
            <div
              role="tablist"
              aria-label="로그인 및 회원가입 전환"
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-6"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'login'}
                onClick={() => handleTabChange('login')}
                className={`min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                  tab === 'login'
                    ? 'bg-white text-brand-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                로그인
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'signup'}
                onClick={() => handleTabChange('signup')}
                className={`min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg transition-all whitespace-nowrap ${
                  tab === 'signup'
                    ? 'bg-white text-brand-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                회원가입
              </button>
            </div>

            <div className="mb-5 space-y-1">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                {tab === 'login' ? '작업자 로그인' : '신규 작업자 회원가입'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                {tab === 'login'
                  ? '등록된 이름과 전화번호를 입력해 주세요.'
                  : '이름, 연락처와 관리자가 등록한 소속팀을 선택해 주세요.'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="worker-name"
                  className="block text-sm font-semibold text-slate-700"
                >
                  이름
                </label>
                <input
                  id="worker-name"
                  type="text"
                  autoComplete="name"
                  maxLength={SCHEMA_LIMITS.workerName.max}
                  placeholder="홍길동"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-base placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="worker-phone"
                  className="block text-sm font-semibold text-slate-700"
                >
                  {tab === 'login' ? '전화번호' : '연락처'}
                </label>
                <input
                  id="worker-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={SCHEMA_LIMITS.workerPhone.max}
                  placeholder="010-1234-5678"
                  value={phone}
                  onChange={handlePhoneChange}
                  className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-base font-mono tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
                />
              </div>

              {tab === 'signup' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="worker-team"
                    className="block text-sm font-semibold text-slate-700"
                  >
                    소속팀
                  </label>

                  {teamsLoading ? (
                    <div className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                      소속팀 목록을 불러오는 중입니다...
                    </div>
                  ) : teams.length === 0 ? (
                    <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2.5">
                      <div className="flex items-start gap-2.5 text-sm text-amber-900">
                        <Users className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                        <span>
                          현재 등록된 소속팀이 없습니다. 관리자(PC)에서 소속팀을 먼저 등록해야 회원가입이 가능합니다.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onSwitchToAdmin}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Monitor className="w-3.5 h-3.5" />
                        관리자(PC)에서 소속팀 등록하기
                      </button>
                    </div>
                  ) : (
                    <select
                      id="worker-team"
                      value={selectedTeamId}
                      onChange={(e) => {
                        setSelectedTeamId(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-base focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
                    >
                      <option value="">소속팀을 선택하세요</option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                          {team.description ? ` (${team.description})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || (tab === 'signup' && teams.length === 0)}
                className="w-full min-h-[52px] mt-2 px-5 py-3 rounded-xl bg-brand-700 hover:bg-brand-800 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white text-base font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    {tab === 'login' ? '로그인 확인 중...' : '회원가입 처리 중...'}
                  </>
                ) : tab === 'login' ? (
                  <>
                    로그인
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    회원가입 완료
                  </>
                )}
              </button>
            </form>

            {tab === 'login' ? (
              <p className="mt-5 text-center text-sm text-slate-500">
                처음 방문하셨나요?{' '}
                <button
                  type="button"
                  onClick={() => handleTabChange('signup')}
                  className="font-semibold text-brand-700 hover:text-brand-800 underline underline-offset-4"
                >
                  회원가입 하기
                </button>
              </p>
            ) : (
              <p className="mt-5 text-center text-sm text-slate-500">
                이미 가입하셨나요?{' '}
                <button
                  type="button"
                  onClick={() => handleTabChange('login')}
                  className="font-semibold text-brand-700 hover:text-brand-800 underline underline-offset-4"
                >
                  로그인으로 돌아가기
                </button>
              </p>
            )}
          </div>
        </div>

        {/* Bottom Company Logo */}
        <div className="mt-8 flex justify-center">
          <div className="h-12 sm:h-14 w-[136px] sm:w-[156px] overflow-hidden shrink-0">
            <img
              src={COMPANY_LOGO_SRC}
              alt={`${COMPANY_NAME} 로고`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center select-none"
            />
          </div>
        </div>
      </div>

      {/* Clean Footer Action to Switch to PC Admin */}
      <footer className="w-full border-t border-slate-200/80 bg-white pb-safe">
        <div className="w-full max-w-md mx-auto px-5 py-3.5 sm:px-6 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-400 font-medium">
            {COMPANY_NAME} A/S관리
          </span>
          <button
            type="button"
            onClick={onSwitchToAdmin}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-brand-800 hover:bg-brand-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Monitor className="w-3.5 h-3.5" />
            관리자(PC) 모드
          </button>
        </div>
      </footer>
    </div>
  );
}
