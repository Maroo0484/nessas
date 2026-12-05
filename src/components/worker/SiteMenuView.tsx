import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Hammer,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
} from 'lucide-react';
import {
  SITE_STATUS_LABEL,
  type AttendanceRecord,
  type Site,
  type Worker,
  type WorkerScreen,
} from '../../types/domain';
import {
  formatElapsedWorkDuration,
  formatWorkDuration,
} from '../../lib/geo';
import { SiteAttendanceSection } from './SiteAttendanceSection';
import { UnitCheckSection } from './UnitCheckSection';
import { WorkProgressSection } from './WorkProgressSection';

type SiteSubScreen = Extract<
  WorkerScreen,
  'site-menu' | 'attendance' | 'work-progress' | 'unit-check'
>;

interface SiteMenuViewProps {
  worker: Worker;
  site: Site;
  activeScreen: SiteSubScreen;
  todayAttendance: AttendanceRecord | null;
  attendanceLoading: boolean;
  onAttendanceChange?: (record: AttendanceRecord | null) => void;
  noticeCount: number;
  onOpenNotices: () => void;
  onBackToSites: () => void;
  onNavigateMenu: (screen: SiteSubScreen) => void;
  onLogout: () => void;
}

export function SiteMenuView({
  worker,
  site,
  activeScreen,
  todayAttendance,
  attendanceLoading,
  onAttendanceChange,
  noticeCount,
  onOpenNotices,
  onBackToSites,
  onNavigateMenu,
  onLogout,
}: SiteMenuViewProps) {
  const [lockedNotice, setLockedNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isSubView = activeScreen !== 'site-menu';
  const isCheckedInToday = todayAttendance !== null;
  const isCurrentlyWorking = todayAttendance?.status === 'checked_in';
  const showAttendanceStatus =
    site.status === 'active' || todayAttendance !== null;

  useEffect(() => {
    setLockedNotice(null);
  }, [site.id, isCheckedInToday]);

  useEffect(() => {
    if (!isCurrentlyWorking) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [isCurrentlyWorking]);

  const handleProtectedMenuClick = (
    target: 'work-progress' | 'unit-check',
    label: string
  ) => {
    if (attendanceLoading && !isCheckedInToday) {
      return;
    }
    if (!isCheckedInToday) {
      setLockedNotice(
        `${label} 메뉴는 해당 현장에 출역(출근)을 완료한 후 입장할 수 있습니다.`
      );
      return;
    }
    setLockedNotice(null);
    onNavigateMenu(target);
  };

  const headerTitle =
    activeScreen === 'attendance'
      ? '출퇴근관리'
      : activeScreen === 'work-progress'
        ? '작업진행'
        : activeScreen === 'unit-check'
          ? '세대확인'
          : site.name;

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
      {/* Compact Sticky Top App Bar (56px) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 sm:px-6 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={isSubView ? () => onNavigateMenu('site-menu') : onBackToSites}
          className="min-h-[44px] px-2 -ml-1 text-sm font-semibold text-slate-700 hover:text-brand-800 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
          <span>{isSubView ? '메뉴' : '현장선택'}</span>
        </button>

        <h1 className="text-base font-bold text-slate-900 truncate px-2">
          {headerTitle}
        </h1>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenNotices}
            aria-label="공지사항 보기"
            className="relative min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-brand-50/70 hover:bg-brand-100/70 hover:border-brand-200 text-xs font-semibold text-brand-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Megaphone className="w-3.5 h-3.5 text-brand-700" />
            <span>공지</span>
            {noticeCount > 0 && (
              <span className="font-mono text-[11px] font-bold text-brand-700 tabular-nums">
                {noticeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            aria-label="로그아웃"
            className="min-h-[44px] min-w-[40px] px-1.5 text-slate-500 hover:text-slate-900 flex items-center justify-center transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-safe">
        {/* Selected Site Context Header */}
        <section className="bg-white border border-slate-200/90 rounded-2xl px-5 py-4 sm:px-6 sm:py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-2">
          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-500">
            <span
              className={
                site.status === 'active'
                  ? 'text-emerald-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              {SITE_STATUS_LABEL[site.status]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-600">
              {worker.name} ({worker.teamName})
            </span>
            {site.address && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {site.address}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {site.name}
            </h2>
            {showAttendanceStatus && (
              attendanceLoading && !todayAttendance ? (
                <span className="text-xs text-slate-400 whitespace-nowrap">
                  출역 확인중...
                </span>
              ) : todayAttendance?.status === 'checked_in' ? (
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-emerald-700 whitespace-nowrap tabular-nums">
                  <span
                    className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"
                    aria-hidden="true"
                  />
                  근무중 ·{' '}
                  {formatElapsedWorkDuration(todayAttendance.checkInAt, nowMs)}
                </span>
              ) : todayAttendance?.status === 'checked_out' ? (
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-brand-700 whitespace-nowrap tabular-nums">
                  <span
                    className="w-2 h-2 rounded-full bg-brand-600 shrink-0"
                    aria-hidden="true"
                  />
                  퇴근완료 ·{' '}
                  {formatWorkDuration(
                    todayAttendance.checkInAt,
                    todayAttendance.checkOutAt
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-slate-400 whitespace-nowrap">
                  <span
                    className="w-2 h-2 rounded-full bg-slate-300 shrink-0"
                    aria-hidden="true"
                  />
                  미출역
                </span>
              )
            )}
          </div>

          {site.memo && (
            <p className="text-sm text-slate-600 leading-relaxed">{site.memo}</p>
          )}
        </section>

        {activeScreen === 'site-menu' ? (
          /* Three Core Vertical Site Menu Bars: 출퇴근관리 / 작업진행 / 세대확인 */
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-xs sm:text-sm font-semibold text-slate-500">
                현장 업무 메뉴
              </p>
              {!attendanceLoading && !isCheckedInToday && (
                <span className="text-xs font-medium text-amber-700">
                  출역(출근) 후 작업진행 · 세대확인 이용 가능
                </span>
              )}
            </div>

            {lockedNotice && !isCheckedInToday && (
              <div
                role="alert"
                className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/90 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                  <span>{lockedNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLockedNotice(null);
                    onNavigateMenu('attendance');
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
                >
                  출퇴근관리로 이동
                </button>
              </div>
            )}

            <div className="flex flex-col gap-3">
              {/* Menu 1: 출퇴근관리 */}
              <button
                type="button"
                onClick={() => {
                  setLockedNotice(null);
                  onNavigateMenu('attendance');
                }}
                className="w-full text-left bg-white hover:bg-emerald-50/40 active:scale-[0.99] border border-slate-200/90 hover:border-emerald-500/50 rounded-2xl px-5 py-4 min-h-[82px] flex items-center justify-between gap-4 transition-all group shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200/70 text-emerald-700 flex items-center justify-center shrink-0">
                    <Clock className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 group-hover:text-emerald-900 truncate transition-colors">
                    출퇴근관리
                  </h3>
                </div>
                <div className="w-10 h-10 rounded-xl bg-slate-100 group-hover:bg-emerald-700 text-slate-500 group-hover:text-white flex items-center justify-center shrink-0 transition-colors">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </button>

              {/* Menu 2: 작업진행 (Requires today's attendance at this site) */}
              <button
                type="button"
                aria-disabled={!isCheckedInToday}
                onClick={() => handleProtectedMenuClick('work-progress', '작업진행')}
                className={`w-full text-left rounded-2xl px-5 py-4 min-h-[82px] flex items-center justify-between gap-4 transition-all group shadow-[0_1px_2px_rgba(15,23,42,0.04)] border ${
                  isCheckedInToday
                    ? 'bg-white hover:bg-brand-50/50 active:scale-[0.99] border-slate-200/90 hover:border-brand-200'
                    : 'bg-slate-50/90 border-slate-200/80 hover:border-amber-300/80 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
                      isCheckedInToday
                        ? 'bg-brand-50 border-brand-200/80 text-brand-700'
                        : 'bg-slate-100 border-slate-200 text-slate-400'
                    }`}
                  >
                    <Hammer className="w-6 h-6" />
                  </div>
                  <div className="min-w-0 flex items-center flex-wrap gap-x-2.5 gap-y-0.5">
                    <h3
                      className={`text-lg sm:text-xl font-bold truncate transition-colors ${
                        isCheckedInToday
                          ? 'text-slate-900 group-hover:text-brand-800'
                          : 'text-slate-500'
                      }`}
                    >
                      작업진행
                    </h3>
                    {!isCheckedInToday && !attendanceLoading && (
                      <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                        출역 후 이용 가능
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    isCheckedInToday
                      ? 'bg-slate-100 group-hover:bg-brand-700 text-slate-500 group-hover:text-white'
                      : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {isCheckedInToday ? (
                    <ChevronRight className="w-5 h-5" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
              </button>

              {/* Menu 3: 세대확인 (Requires today's attendance at this site) */}
              <button
                type="button"
                aria-disabled={!isCheckedInToday}
                onClick={() => handleProtectedMenuClick('unit-check', '세대확인')}
                className={`w-full text-left rounded-2xl px-5 py-4 min-h-[82px] flex items-center justify-between gap-4 transition-all group shadow-[0_1px_2px_rgba(15,23,42,0.04)] border ${
                  isCheckedInToday
                    ? 'bg-white hover:bg-slate-50 active:scale-[0.99] border-slate-200/90 hover:border-slate-400'
                    : 'bg-slate-50/90 border-slate-200/80 hover:border-amber-300/80 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
                      isCheckedInToday
                        ? 'bg-slate-100 border-slate-200 text-slate-700'
                        : 'bg-slate-100 border-slate-200 text-slate-400'
                    }`}
                  >
                    <ClipboardCheck className="w-6 h-6" />
                  </div>
                  <div className="min-w-0 flex items-center flex-wrap gap-x-2.5 gap-y-0.5">
                    <h3
                      className={`text-lg sm:text-xl font-bold truncate ${
                        isCheckedInToday ? 'text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      세대확인
                    </h3>
                    {!isCheckedInToday && !attendanceLoading && (
                      <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                        출역 후 이용 가능
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    isCheckedInToday
                      ? 'bg-slate-100 group-hover:bg-slate-900 text-slate-500 group-hover:text-white'
                      : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {isCheckedInToday ? (
                    <ChevronRight className="w-5 h-5" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>
              </button>
            </div>
          </section>
        ) : activeScreen === 'attendance' ? (
          /* Sub-screen 1: 출퇴근관리 (GPS 출퇴근 기록) */
          <div className="space-y-4">
            <SiteAttendanceSection
              worker={worker}
              site={site}
              onAttendanceChange={onAttendanceChange}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigateMenu('site-menu')}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                현장 메뉴로 돌아가기
              </button>
            </div>
          </div>
        ) : !isCheckedInToday ? (
          /* Safety Guard: Block direct access if not checked in today */
          <section className="bg-white border border-amber-200 rounded-2xl p-6 text-center space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 mx-auto flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">
                해당 현장 출역(출근) 확인이 필요합니다
              </h3>
              <p className="text-sm text-slate-500">
                출퇴근관리에서 이 현장에 출근 기록을 먼저 완료해야 작업진행 및 세대확인 메뉴를 이용할 수 있습니다.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => onNavigateMenu('attendance')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                출퇴근관리로 이동
              </button>
              <button
                type="button"
                onClick={() => onNavigateMenu('site-menu')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold transition-colors whitespace-nowrap"
              >
                현장 메뉴로 돌아가기
              </button>
            </div>
          </section>
        ) : activeScreen === 'work-progress' ? (
          /* Sub-screen 2: 작업진행 (완료 확인서 작성 + 현장담당자 일괄 서명) */
          <div className="space-y-4">
            <WorkProgressSection worker={worker} site={site} />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigateMenu('site-menu')}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                현장 메뉴로 돌아가기
              </button>
            </div>
          </div>
        ) : (
          /* Sub-screen 3: 세대확인 (작업지시서 작성 + 사진 촬영/첨부 + 비고) */
          <div className="space-y-4">
            <UnitCheckSection worker={worker} site={site} />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigateMenu('site-menu')}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                현장 메뉴로 돌아가기
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
