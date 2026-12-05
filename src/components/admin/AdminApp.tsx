import React, { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  Building2,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  FileText,
  HardHat,
  KeyRound,
  ListChecks,
  Loader2,
  LogOut,
  Megaphone,
  Navigation,
  Smartphone,
  Users,
} from 'lucide-react';
import {
  DEFAULT_WORK_DROPDOWN_OPTIONS,
  type AdminAccount,
  type AdminSection,
  type AttendanceRecord,
  type Notice,
  type Site,
  type Team,
  type WorkDropdownOptions,
  type WorkOrder,
  type WorkReport,
  type Worker,
  type WorkerLocation,
} from '../../types/domain';
import {
  auth,
  formatAdminLoginId,
  googleProvider,
  normalizeAdminLoginEmail,
} from '../../lib/firebase';
import {
  subscribeAllAdmins,
  subscribeAllAttendance,
  subscribeAllNotices,
  subscribeAllSites,
  subscribeAllTeams,
  subscribeAllWorkerLocations,
  subscribeAllWorkers,
  subscribeAllWorkOrders,
  subscribeAllWorkReports,
  subscribeWorkDropdowns,
  verifyAdminAccess,
} from '../../lib/firestoreService';
import { getLocalDateKey, hasSiteCoordinates } from '../../lib/geo';
import { AdminAccountsModal } from './AdminAccountsModal';
import { AdminAttendancePanel } from './AdminAttendancePanel';
import { AdminDropdownsPanel } from './AdminDropdownsPanel';
import { AdminNoticesPanel } from './AdminNoticesPanel';
import { AdminSitesPanel } from './AdminSitesPanel';
import { AdminTeamsPanel } from './AdminTeamsPanel';
import { AdminWorkerLocationsPanel } from './AdminWorkerLocationsPanel';
import { AdminWorkersPanel } from './AdminWorkersPanel';
import { AdminWorkOrdersPanel } from './AdminWorkOrdersPanel';
import { AdminWorkReportsPanel } from './AdminWorkReportsPanel';
import { BrandMark, COMPANY_LOGO_SRC, COMPANY_NAME } from '../BrandMark';

interface AdminAppProps {
  onSwitchToWorker: () => void;
}

const SECTION_META: Record<AdminSection, { title: string; subtitle: string }> = {
  sites: {
    title: '현장 관리',
    subtitle: '최대 100개 이상의 현장을 등록하고 일일단가, GPS 좌표(위도·경도) 및 300m 허용 반경을 관리합니다.',
  },
  'worker-locations': {
    title: '작업자 현재위치',
    subtitle: '작업자 앱에서 1시간마다 자동 확인된 GPS 위치와 현장 거리를 지도와 목록으로 실시간 확인합니다.',
  },
  'work-reports': {
    title: '작업 내역 관리',
    subtitle: '현장별 완료 확인서와 첨부 사진(최대 30장)을 실시간 조회·인쇄하고 PDF·엑셀(.xlsx) 파일로 다운로드합니다.',
  },
  'work-orders': {
    title: '작업지시서 관리',
    subtitle: '세대확인에서 작성된 현장별 작업지시서와 첨부 사진(최대 30장), 비고를 조회하고 PDF·엑셀로 출력합니다.',
  },
  attendance: {
    title: '출퇴근 기록 관리',
    subtitle: '현장 GPS 인증 출퇴근 기록을 조회하고, 미인증 현장의 출력 내역을 관리자가 직접 등록·관리합니다.',
  },
  notices: {
    title: '공지사항 관리',
    subtitle: '작업자 로그인 시 팝업으로 노출할 공지사항과 상시 열람 공지를 등록·관리합니다.',
  },
  dropdowns: {
    title: '드롭박스 설정',
    subtitle: '완료 확인서의 위치·원인·하자내용·보수방법·단위·수량 드롭박스 선택지를 설정합니다.',
  },
  teams: {
    title: '소속팀 관리',
    subtitle: '작업자 회원가입 시 선택할 소속팀 목록을 등록하고 관리합니다.',
  },
  workers: {
    title: '작업자 현황',
    subtitle: '회원가입을 완료한 작업자 계정과 소속팀 배정 상태를 관리합니다.',
  },
};

export function AdminApp({ onSwitchToWorker }: AdminAppProps) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminVerified, setIsAdminVerified] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [accountsModalOpen, setAccountsModalOpen] = useState(false);

  const [section, setSection] = useState<AdminSection>('sites');
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [workerLocations, setWorkerLocations] = useState<WorkerLocation[]>([]);
  const [workReports, setWorkReports] = useState<WorkReport[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dropdownOptions, setDropdownOptions] = useState<WorkDropdownOptions>(
    DEFAULT_WORK_DROPDOWN_OPTIONS
  );
  const [teamsLoading, setTeamsLoading] = useState(true);
  const [sitesLoading, setSitesLoading] = useState(true);
  const [workersLoading, setWorkersLoading] = useState(true);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [workerLocationsLoading, setWorkerLocationsLoading] = useState(true);
  const [workReportsLoading, setWorkReportsLoading] = useState(true);
  const [workOrdersLoading, setWorkOrdersLoading] = useState(true);
  const [noticesLoading, setNoticesLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const ok = await verifyAdminAccess(user);
        setIsAdminVerified(ok);
        if (!ok) {
          setAuthError(
            `${user.email ?? '현재 계정'}은 관리자 권한이 등록되지 않은 계정입니다.`
          );
        } else {
          setAuthError(null);
        }
      } else {
        setIsAdminVerified(false);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !isAdminVerified) {
      return;
    }

    const unsubAdmins = subscribeAllAdmins(
      (list) => setAdmins(list),
      () => setAdmins([])
    );
    const unsubTeams = subscribeAllTeams(
      (list) => {
        setTeams(list);
        setTeamsLoading(false);
      },
      () => setTeamsLoading(false)
    );
    const unsubSites = subscribeAllSites(
      (list) => {
        setSites(list);
        setSitesLoading(false);
      },
      () => setSitesLoading(false)
    );
    const unsubWorkers = subscribeAllWorkers(
      (list) => {
        setWorkers(list);
        setWorkersLoading(false);
      },
      () => setWorkersLoading(false)
    );
    const unsubAttendance = subscribeAllAttendance(
      (list) => {
        setAttendance(list);
        setAttendanceLoading(false);
      },
      () => setAttendanceLoading(false)
    );
    const unsubWorkerLocations = subscribeAllWorkerLocations(
      (list) => {
        setWorkerLocations(list);
        setWorkerLocationsLoading(false);
      },
      () => setWorkerLocationsLoading(false)
    );
    const unsubWorkReports = subscribeAllWorkReports(
      (list) => {
        setWorkReports(list);
        setWorkReportsLoading(false);
      },
      () => setWorkReportsLoading(false)
    );
    const unsubWorkOrders = subscribeAllWorkOrders(
      (list) => {
        setWorkOrders(list);
        setWorkOrdersLoading(false);
      },
      () => setWorkOrdersLoading(false)
    );
    const unsubNotices = subscribeAllNotices(
      (list) => {
        setNotices(list);
        setNoticesLoading(false);
      },
      () => setNoticesLoading(false)
    );
    const unsubDropdowns = subscribeWorkDropdowns((opts) => {
      setDropdownOptions(opts);
    });

    return () => {
      unsubAdmins();
      unsubTeams();
      unsubSites();
      unsubWorkers();
      unsubAttendance();
      unsubWorkerLocations();
      unsubWorkReports();
      unsubWorkOrders();
      unsubNotices();
      unsubDropdowns();
    };
  }, [authReady, isAdminVerified]);

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = loginId.trim();
    if (!cleanId) {
      setAuthError('관리자 아이디를 입력해 주세요.');
      return;
    }
    if (!loginPassword) {
      setAuthError('비밀번호를 입력해 주세요.');
      return;
    }

    setSigningIn(true);
    setAuthError(null);
    try {
      const email = normalizeAdminLoginEmail(cleanId);
      await signInWithEmailAndPassword(auth, email, loginPassword);
      setLoginPassword('');
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code: unknown }).code)
          : '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/configuration-not-found'
      ) {
        setAuthError(
          "Firebase 콘솔에서 '이메일/비밀번호' 로그인이 아직 활성화되지 않았습니다. 아래 Google 관리자 계정으로 로그인하거나 Firebase 콘솔에서 이메일/비밀번호 로그인을 활성화해 주세요."
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        setAuthError(
          '아이디 또는 비밀번호가 일치하지 않거나 등록되지 않은 관리자 계정입니다.'
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError(
          '로그인 시도가 여러 번 실패해 잠시 제한되었습니다. 잠시 후 다시 시도해 주세요.'
        );
      } else {
        setAuthError('관리자 로그인 중 오류가 발생했습니다. 다시 시도해 주세요.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const message =
        error instanceof Error && error.message.includes('popup-closed-by-user')
          ? '로그인 창이 닫혔습니다. 다시 시도해 주세요.'
          : 'Google 관리자 로그인 중 오류가 발생했습니다.';
      setAuthError(message);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setAccountsModalOpen(false);
    await signOut(auth);
    setIsAdminVerified(false);
  };

  const activeAdminUid = firebaseUser?.uid ?? '';
  const activeAdminEmail = firebaseUser?.email ?? '';
  const activeAdminName = firebaseUser?.displayName ?? '';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-brand-700" />
          관리자 인증 상태를 확인하는 중입니다...
        </div>
      </div>
    );
  }

  if (!activeAdminUid || !isAdminVerified) {
    return (
      <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200/90 px-6 flex items-center justify-between gap-8">
          <BrandMark variant="light" size="sm" subtitle="관리자 콘솔" />
          <button
            type="button"
            onClick={onSwitchToWorker}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-brand-50 hover:text-brand-800 hover:border-brand-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Smartphone className="w-4 h-4" />
            작업자(모바일) 모드
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white border border-slate-200/90 rounded-2xl shadow-[0_2px_12px_rgba(15,23,42,0.05)] overflow-hidden">
            <div className="h-1 bg-brand-800" />
            <div className="p-8 space-y-6">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <div className="h-9 w-[96px] overflow-hidden shrink-0">
                  <img
                    src={COMPANY_LOGO_SRC}
                    alt={`${COMPANY_NAME} 로고`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center select-none"
                  />
                </div>
                <span className="text-sm font-bold text-slate-900 whitespace-nowrap">
                  {COMPANY_NAME}
                </span>
              </div>

              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  PC 관리자 로그인
                </h1>
                <p className="text-sm text-slate-500 leading-relaxed">
                  관리자 아이디·비밀번호 또는 승인된 Google 계정으로 로그인해 주세요.
                </p>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
                  <span>{authError}</span>
                </div>
              )}

              <form
                onSubmit={(e) => void handlePasswordSignIn(e)}
                className="space-y-3.5"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-login-id"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    관리자 아이디
                  </label>
                  <input
                    id="admin-login-id"
                    type="text"
                    autoComplete="username"
                    value={loginId}
                    onChange={(e) => {
                      setLoginId(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="아이디 입력"
                    className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-login-pw"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    비밀번호
                  </label>
                  <div className="relative">
                    <input
                      id="admin-login-pw"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="비밀번호 입력"
                      className="w-full min-h-[46px] pl-3.5 pr-11 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-700/20 focus:border-brand-700 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-brand-700 hover:bg-brand-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap shadow-xs"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      로그인 진행 중...
                    </>
                  ) : (
                    '아이디로 관리자 로그인'
                  )}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-slate-200" />
                <span className="bg-white px-3 text-xs text-slate-400 absolute">
                  또는
                </span>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleSignIn}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  Google 계정으로 관리자 로그인
                </button>

                {firebaseUser && !isAdminVerified && (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    다른 계정으로 전환
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const todayKey = getLocalDateKey();
  const todayAttendanceCount = attendance.filter(
    (a) => a.dateKey === todayKey
  ).length;
  const activeSiteCount = sites.filter((s) => s.status === 'active').length;
  const gpsReadySiteCount = sites.filter((s) => hasSiteCoordinates(s)).length;

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col lg:flex-row">
      {/* Left Sidebar (Desktop 256px) */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200/90 flex flex-col shrink-0">
        <div className="h-16 px-4 border-b border-slate-200/90 flex items-center justify-between gap-2">
          <BrandMark variant="light" size="sm" subtitle="관리자" />
          <button
            type="button"
            onClick={onSwitchToWorker}
            className="lg:hidden min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5" />
            작업자
          </button>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto lg:flex-1">
          {(
            [
              { id: 'sites', label: '현장 관리', icon: Building2, count: sites.length },
              {
                id: 'notices',
                label: '공지사항 관리',
                icon: Megaphone,
                count: notices.length,
              },
              {
                id: 'work-reports',
                label: '작업 내역 관리',
                icon: FileText,
                count: workReports.length,
              },
              {
                id: 'work-orders',
                label: '작업지시서 관리',
                icon: ClipboardCheck,
                count: workOrders.length,
              },
              {
                id: 'attendance',
                label: '출퇴근 기록',
                icon: Clock,
                count: todayAttendanceCount,
              },
              {
                id: 'worker-locations',
                label: '작업자 현재위치',
                icon: Navigation,
                count: workerLocations.length,
              },
              {
                id: 'dropdowns',
                label: '드롭박스 설정',
                icon: ListChecks,
                count: 6,
              },
              { id: 'teams', label: '소속팀 관리', icon: Users, count: teams.length },
              { id: 'workers', label: '작업자 현황', icon: HardHat, count: workers.length },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between gap-3 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-brand-50 text-brand-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-brand-700' : 'text-slate-400'
                    }`}
                  />
                  {item.label}
                </span>
                <span
                  className={`text-xs font-mono tabular-nums ${
                    active ? 'text-brand-700 font-semibold' : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-2 p-4 border-t border-slate-200/90 bg-[#FAFBFD]">
          <div className="px-2 pb-1">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {activeAdminName ||
                formatAdminLoginId(activeAdminEmail) ||
                '관리자'}
            </p>
            <p className="text-xs text-slate-500 truncate font-mono">
              {formatAdminLoginId(activeAdminEmail)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAccountsModalOpen(true)}
            className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-brand-50 hover:border-brand-200 text-slate-700 hover:text-brand-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-brand-700" />
            관리자 계정 관리
          </button>
          <button
            type="button"
            onClick={onSwitchToWorker}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Smartphone className="w-4 h-4" />
            작업자(모바일) 화면 보기
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[38px] px-3 py-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            관리자 로그아웃
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200/90 px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0">
            <span className="whitespace-nowrap">{COMPANY_NAME} 관리자</span>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900 truncate">
              {SECTION_META[section].title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAccountsModalOpen(true)}
              className="lg:hidden min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-brand-50/70 text-xs font-semibold text-brand-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              관리자 계정
            </button>
            <button
              type="button"
              onClick={onSwitchToWorker}
              className="hidden sm:inline-flex lg:hidden min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-700 items-center gap-1.5 whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5" />
              작업자 모드
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-7 space-y-6">
          {/* Page Header */}
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {SECTION_META[section].title}
            </h1>
            <p className="text-sm text-slate-500">
              {SECTION_META[section].subtitle}
            </p>
          </div>

          {/* Flat Hairline KPI Strip (Main page only) */}
          {section === 'sites' && (
            <dl className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200/90 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] divide-y lg:divide-y-0 lg:divide-x divide-slate-200/90">
              <div className="p-4 sm:p-5">
                <dt className="text-xs font-semibold text-slate-500">오늘 출근 기록</dt>
                <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-brand-700">
                  {todayAttendanceCount}
                  <span className="text-xs font-sans font-normal text-slate-400 ml-1">
                    건
                  </span>
                </dd>
              </div>
              <div className="p-4 sm:p-5">
                <dt className="text-xs font-semibold text-slate-500">진행중 현장</dt>
                <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
                  {activeSiteCount}
                  <span className="text-xs font-sans font-normal text-slate-400 ml-1">
                    / {sites.length}개
                  </span>
                </dd>
              </div>
              <div className="p-4 sm:p-5">
                <dt className="text-xs font-semibold text-slate-500">GPS 좌표 등록 현장</dt>
                <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {gpsReadySiteCount}
                  <span className="text-xs font-sans font-normal text-slate-400 ml-1">
                    / {sites.length}개
                  </span>
                </dd>
              </div>
              <div className="p-4 sm:p-5">
                <dt className="text-xs font-semibold text-slate-500">등록 작업자</dt>
                <dd className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {workers.length}
                  <span className="text-xs font-sans font-normal text-slate-400 ml-1">명</span>
                </dd>
              </div>
            </dl>
          )}

          {/* Active Management Panel */}
          {section === 'sites' && (
            <AdminSitesPanel
              sites={sites}
              attendance={attendance}
              loading={sitesLoading}
              adminUid={activeAdminUid}
            />
          )}
          {section === 'work-reports' && (
            <AdminWorkReportsPanel
              reports={workReports}
              orders={workOrders}
              sites={sites}
              loading={workReportsLoading}
            />
          )}
          {section === 'work-orders' && (
            <AdminWorkOrdersPanel
              orders={workOrders}
              reports={workReports}
              sites={sites}
              loading={workOrdersLoading}
            />
          )}
          {section === 'attendance' && (
            <AdminAttendancePanel
              records={attendance}
              sites={sites}
              teams={teams}
              workers={workers}
              loading={attendanceLoading}
            />
          )}
          {section === 'worker-locations' && (
            <AdminWorkerLocationsPanel
              locations={workerLocations}
              workers={workers}
              sites={sites}
              teams={teams}
              attendance={attendance}
              loading={workerLocationsLoading}
            />
          )}
          {section === 'notices' && (
            <AdminNoticesPanel
              notices={notices}
              loading={noticesLoading}
              adminUid={activeAdminUid}
            />
          )}
          {section === 'dropdowns' && (
            <AdminDropdownsPanel
              options={dropdownOptions}
              adminUid={activeAdminUid}
            />
          )}
          {section === 'teams' && (
            <AdminTeamsPanel
              teams={teams}
              workers={workers}
              loading={teamsLoading}
              adminUid={activeAdminUid}
            />
          )}
          {section === 'workers' && (
            <AdminWorkersPanel
              workers={workers}
              teams={teams}
              sites={sites}
              attendance={attendance}
              workerLocations={workerLocations}
              loading={workersLoading}
            />
          )}
        </main>
      </div>

      {accountsModalOpen && (
        <AdminAccountsModal
          admins={admins}
          currentAdminUid={activeAdminUid}
          onClose={() => setAccountsModalOpen(false)}
        />
      )}
    </div>
  );
}
