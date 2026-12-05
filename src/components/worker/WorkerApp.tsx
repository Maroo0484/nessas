import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type {
  AttendanceRecord,
  GpsFix,
  Notice,
  Site,
  Team,
  Worker,
  WorkerLocationSource,
  WorkerScreen,
} from '../../types/domain';
import {
  fetchWorkerById,
  fetchWorkerTodayAttendanceMap,
  subscribeActiveNotices,
  subscribeActiveTeams,
  subscribeTodayAttendanceDoc,
  subscribeWorkerSites,
  upsertWorkerLocation,
} from '../../lib/firestoreService';
import {
  getCachedGpsFix,
  getLocalDateKey,
  queryGeolocationPermission,
  requestCurrentGpsPosition,
  startGpsWatch,
  subscribeGeolocationPermission,
  subscribeGpsFixAcquired,
  WORKER_GPS_REPORT_INTERVAL_MS,
  type GpsPermissionState,
} from '../../lib/geo';
import { pushMobileBackPoint, useBackHandler } from '../../lib/mobileBackNav';
import { SiteMenuView } from './SiteMenuView';
import { SiteSelectView } from './SiteSelectView';
import { WorkerAuthView } from './WorkerAuthView';
import { WorkerNoticeModal } from './WorkerNoticeModal';

const WORKER_STORAGE_KEY = 'marucare_worker_session_id';
const NOTICE_DISMISSED_KEY = 'marucare_notice_dismissed_v1';
const GPS_TRACKING_ENABLED_KEY = 'marucare_worker_gps_tracking_v1';
const GPS_LAST_REPORT_KEY_PREFIX = 'marucare_worker_gps_last_report_v1:';

interface WorkerAppProps {
  onSwitchToAdmin: () => void;
}

export function WorkerApp({ onSwitchToAdmin }: WorkerAppProps) {
  const [worker, setWorker] = useState<Worker | null>(null);
  const [restoringSession, setRestoringSession] = useState(true);
  const [screen, setScreen] = useState<WorkerScreen>('auth');
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);

  const [teams, setTeams] = useState<Team[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(true);

  const [sites, setSites] = useState<Site[]>([]);
  const [sitesLoading, setSitesLoading] = useState(true);

  const [todayAttendanceBySite, setTodayAttendanceBySite] = useState<
    Record<string, AttendanceRecord>
  >({});
  const [attendanceMapLoading, setAttendanceMapLoading] = useState(false);

  const [activeNotices, setActiveNotices] = useState<Notice[]>([]);
  const [popupNoticeOpen, setPopupNoticeOpen] = useState(false);
  const [noticeListOpen, setNoticeListOpen] = useState(false);
  const lastShownPopupKeyRef = useRef<string | null>(null);

  const [gpsPermission, setGpsPermission] =
    useState<GpsPermissionState>('prompt');
  const [gpsTrackingEnabled, setGpsTrackingEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GPS_TRACKING_ENABLED_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [latestGpsFix, setLatestGpsFix] = useState<GpsFix | null>(() =>
    getCachedGpsFix(60_000)
  );
  const [lastGpsReportedAt, setLastGpsReportedAt] = useState<number | null>(
    null
  );
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsStatusError, setGpsStatusError] = useState<string | null>(null);
  const gpsReportingInFlightRef = useRef(false);

  // Restore saved worker session from localStorage & verify against Firestore
  useEffect(() => {
    let cancelled = false;
    const savedId = localStorage.getItem(WORKER_STORAGE_KEY);
    if (!savedId) {
      setRestoringSession(false);
      return;
    }

    fetchWorkerById(savedId)
      .then((found) => {
        if (cancelled) return;
        if (found && found.status === 'active') {
          setWorker(found);
          setScreen('site-select');
        } else {
          localStorage.removeItem(WORKER_STORAGE_KEY);
        }
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(WORKER_STORAGE_KEY);
        }
      })
      .finally(() => {
        if (!cancelled) setRestoringSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Subscribe to active teams (for signup dropdown)
  useEffect(() => {
    const unsub = subscribeActiveTeams(
      (list) => {
        setTeams(list);
        setTeamsLoading(false);
      },
      () => {
        setTeamsLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to active/scheduled sites & active notices once worker is logged in
  useEffect(() => {
    if (!worker) {
      setSites([]);
      setSitesLoading(true);
      setActiveNotices([]);
      return;
    }

    const unsubSites = subscribeWorkerSites(
      (list) => {
        setSites(list);
        setSitesLoading(false);
      },
      () => {
        setSitesLoading(false);
      }
    );

    const unsubNotices = subscribeActiveNotices(
      (list) => {
        setActiveNotices(list);
      },
      () => {
        setActiveNotices([]);
      }
    );

    return () => {
      unsubSites();
      unsubNotices();
    };
  }, [worker]);

  const popupNotices = useMemo(
    () => activeNotices.filter((n) => n.showPopup),
    [activeNotices]
  );

  const popupVersionKey = useMemo(() => {
    if (popupNotices.length === 0) return '';
    const sig = popupNotices
      .map((n) => `${n.id}:${n.updatedAt ? n.updatedAt.toMillis() : 0}`)
      .join(',');
    return `${getLocalDateKey()}|${sig}`;
  }, [popupNotices]);

  // Auto-open login popup notice when worker is authenticated and popup notices exist
  useEffect(() => {
    if (!worker || !popupVersionKey) {
      return;
    }
    if (lastShownPopupKeyRef.current === popupVersionKey) {
      return;
    }
    const dismissed = localStorage.getItem(NOTICE_DISMISSED_KEY);
    if (dismissed === popupVersionKey) {
      lastShownPopupKeyRef.current = popupVersionKey;
      return;
    }
    lastShownPopupKeyRef.current = popupVersionKey;
    setPopupNoticeOpen(true);
  }, [worker, popupVersionKey]);

  const siteIdsKey = useMemo(
    () => sites.map((s) => s.id).sort().join(','),
    [sites]
  );

  // Fetch today's attendance records for all visible sites for this worker
  useEffect(() => {
    if (!worker || !siteIdsKey) {
      setTodayAttendanceBySite({});
      setAttendanceMapLoading(false);
      return;
    }

    let cancelled = false;
    const siteIds = siteIdsKey.split(',');
    const todayKey = getLocalDateKey();
    setAttendanceMapLoading(true);

    fetchWorkerTodayAttendanceMap(worker.id, siteIds, todayKey)
      .then((map) => {
        if (!cancelled) {
          setTodayAttendanceBySite(map);
        }
      })
      .catch(() => {
        // Keep existing state on transient error
      })
      .finally(() => {
        if (!cancelled) {
          setAttendanceMapLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [worker, siteIdsKey]);

  const selectedSite = sites.find((s) => s.id === selectedSiteId) ?? null;

  // Real-time subscription to today's attendance record for the currently selected site
  useEffect(() => {
    if (!worker || !selectedSiteId) {
      return;
    }
    const todayKey = getLocalDateKey();
    const unsub = subscribeTodayAttendanceDoc(
      worker.id,
      selectedSiteId,
      todayKey,
      (record) => {
        setTodayAttendanceBySite((prev) => {
          if (record) {
            return { ...prev, [selectedSiteId]: record };
          }
          if (!(selectedSiteId in prev)) return prev;
          const next = { ...prev };
          delete next[selectedSiteId];
          return next;
        });
      }
    );
    return () => unsub();
  }, [worker, selectedSiteId]);

  const selectedSiteAttendance = selectedSite
    ? todayAttendanceBySite[selectedSite.id] ?? null
    : null;

  const activeWorkingAttendance = useMemo(() => {
    const records = Object.values(todayAttendanceBySite);
    return records.find((rec) => rec.status === 'checked_in') ?? null;
  }, [todayAttendanceBySite]);

  const activeWorkingRef = useRef<{
    isWorking: boolean;
    siteId: string;
    siteName: string;
  }>({ isWorking: false, siteId: '', siteName: '' });

  useEffect(() => {
    if (activeWorkingAttendance) {
      activeWorkingRef.current = {
        isWorking: true,
        siteId: activeWorkingAttendance.siteId,
        siteName: activeWorkingAttendance.siteName,
      };
    } else if (selectedSite) {
      activeWorkingRef.current = {
        isWorking: false,
        siteId: selectedSite.id,
        siteName: selectedSite.name,
      };
    } else {
      activeWorkingRef.current = {
        isWorking: false,
        siteId: '',
        siteName: '',
      };
    }
  }, [activeWorkingAttendance, selectedSite]);

  // Load last reported GPS timestamp for logged-in worker
  useEffect(() => {
    if (!worker) {
      setLastGpsReportedAt(null);
      return;
    }
    try {
      const raw = localStorage.getItem(`${GPS_LAST_REPORT_KEY_PREFIX}${worker.id}`);
      const parsed = raw ? Number(raw) : NaN;
      setLastGpsReportedAt(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
    } catch {
      setLastGpsReportedAt(null);
    }
  }, [worker]);

  // Monitor browser Geolocation permission state & acquired fixes (iOS/Safari fallback)
  useEffect(() => {
    let active = true;
    void queryGeolocationPermission().then((state) => {
      if (active) setGpsPermission(state);
    });
    const unsubPerm = subscribeGeolocationPermission((state) => {
      if (active) setGpsPermission(state);
    });
    const unsubFix = subscribeGpsFixAcquired((fix) => {
      if (!active) return;
      setLatestGpsFix(fix);
      setGpsPermission('granted');
      setGpsStatusError(null);
    });
    return () => {
      active = false;
      unsubPerm();
      unsubFix();
    };
  }, []);

  const reportWorkerGpsNow = useCallback(
    async (
      source: WorkerLocationSource,
      options?: { forceRefresh?: boolean; fixOverride?: GpsFix }
    ): Promise<GpsFix | null> => {
      if (!worker || gpsReportingInFlightRef.current) return null;
      gpsReportingInFlightRef.current = true;
      try {
        const fix =
          options?.fixOverride ??
          (await requestCurrentGpsPosition({
            maxAgeMs: options?.forceRefresh ? 0 : 15_000,
            forceRefresh: options?.forceRefresh,
          }));
        setLatestGpsFix(fix);
        setGpsPermission('granted');
        setGpsStatusError(null);

        const ctx = activeWorkingRef.current;
        await upsertWorkerLocation({
          worker,
          gps: fix,
          activeSiteId: ctx.siteId,
          activeSiteName: ctx.siteName,
          isWorking: ctx.isWorking,
          source,
          dateKey: getLocalDateKey(),
        });

        const now = Date.now();
        setLastGpsReportedAt(now);
        try {
          localStorage.setItem(
            `${GPS_LAST_REPORT_KEY_PREFIX}${worker.id}`,
            String(now)
          );
        } catch {
          // ignore storage quota errors
        }
        return fix;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'GPS 위치를 가져오지 못했습니다.';
        if (msg.includes('거부')) {
          setGpsPermission('denied');
        }
        if (source === 'manual') {
          setGpsStatusError(msg);
        }
        return null;
      } finally {
        gpsReportingInFlightRef.current = false;
      }
    },
    [worker]
  );

  // Keep continuous GPS watch active once permission is granted (avoids repeated prompts on check-in)
  useEffect(() => {
    if (!worker || gpsPermission !== 'granted' || !gpsTrackingEnabled) {
      return;
    }

    const stopWatch = startGpsWatch(
      (fix) => {
        setLatestGpsFix(fix);
        setGpsStatusError(null);
      },
      (err, code) => {
        if (code === 1) {
          setGpsPermission('denied');
          setGpsStatusError(err.message);
        }
      }
    );

    const checkAndReportIfDue = () => {
      if (document.visibilityState === 'hidden') return;
      let lastTs = 0;
      try {
        lastTs = Number(
          localStorage.getItem(`${GPS_LAST_REPORT_KEY_PREFIX}${worker.id}`) || 0
        );
      } catch {
        lastTs = 0;
      }
      if (!lastTs || Date.now() - lastTs >= WORKER_GPS_REPORT_INTERVAL_MS) {
        void reportWorkerGpsNow('auto_30m', { forceRefresh: true });
      }
    };

    // Immediate catch-up check on login/permission-granted
    checkAndReportIfDue();

    // Exact 30-minute periodic reporting
    const intervalId = window.setInterval(() => {
      void reportWorkerGpsNow('auto_30m', { forceRefresh: true });
    }, WORKER_GPS_REPORT_INTERVAL_MS);

    // Catch up immediately when worker wakes phone / returns to app tab
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkAndReportIfDue();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      stopWatch();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [worker, gpsPermission, gpsTrackingEnabled, reportWorkerGpsNow]);

  const handleEnableAlwaysAllowGps = useCallback(async () => {
    setGpsBusy(true);
    setGpsStatusError(null);
    try {
      setGpsTrackingEnabled(true);
      try {
        localStorage.setItem(GPS_TRACKING_ENABLED_KEY, 'true');
      } catch {
        // ignore
      }
      await reportWorkerGpsNow('manual', { forceRefresh: true });
    } finally {
      setGpsBusy(false);
    }
  }, [reportWorkerGpsNow]);

  const handleRefreshAndReportGps = useCallback(async () => {
    setGpsBusy(true);
    setGpsStatusError(null);
    try {
      await reportWorkerGpsNow('manual', { forceRefresh: true });
    } finally {
      setGpsBusy(false);
    }
  }, [reportWorkerGpsNow]);

  const handleToggleGpsTracking = useCallback(() => {
    setGpsTrackingEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(GPS_TRACKING_ENABLED_KEY, next ? 'true' : 'false');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleSelectedSiteAttendanceChange = useCallback(
    (record: AttendanceRecord | null) => {
      if (!selectedSiteId) return;
      setTodayAttendanceBySite((prev) => {
        if (record) {
          return { ...prev, [selectedSiteId]: record };
        }
        if (!(selectedSiteId in prev)) return prev;
        const next = { ...prev };
        delete next[selectedSiteId];
        return next;
      });
    },
    [selectedSiteId]
  );

  const handleAuthenticated = (loggedInWorker: Worker) => {
    localStorage.setItem(WORKER_STORAGE_KEY, loggedInWorker.id);
    lastShownPopupKeyRef.current = null;
    setWorker(loggedInWorker);
    setScreen('site-select');
  };

  const handleLogout = () => {
    localStorage.removeItem(WORKER_STORAGE_KEY);
    lastShownPopupKeyRef.current = null;
    setPopupNoticeOpen(false);
    setNoticeListOpen(false);
    setWorker(null);
    setSelectedSiteId(null);
    setTodayAttendanceBySite({});
    setScreen('auth');
  };

  const handleSelectSite = (site: Site) => {
    pushMobileBackPoint();
    setSelectedSiteId(site.id);
    setScreen('site-menu');
  };

  const handleNavigateMenu = (
    next: Extract<
      WorkerScreen,
      'site-menu' | 'attendance' | 'work-progress' | 'unit-check'
    >
  ) => {
    if (
      (next === 'work-progress' || next === 'unit-check') &&
      !selectedSiteAttendance
    ) {
      return;
    }
    if (next !== 'site-menu' && next !== screen) {
      pushMobileBackPoint();
    }
    setScreen(next);
  };

  const handleDismissPopupToday = () => {
    if (popupVersionKey) {
      localStorage.setItem(NOTICE_DISMISSED_KEY, popupVersionKey);
    }
    setPopupNoticeOpen(false);
  };

  // Close open notice modals first on hardware Back press
  useBackHandler(
    noticeListOpen,
    () => {
      setNoticeListOpen(false);
      return true;
    },
    25
  );

  useBackHandler(
    popupNoticeOpen && popupNotices.length > 0,
    () => {
      setPopupNoticeOpen(false);
      return true;
    },
    25
  );

  // Step backward through worker screens on hardware Back press
  useBackHandler(
    Boolean(worker) && screen !== 'auth' && screen !== 'site-select',
    () => {
      if (
        screen === 'attendance' ||
        screen === 'work-progress' ||
        screen === 'unit-check'
      ) {
        setScreen('site-menu');
        return true;
      }
      if (screen === 'site-menu') {
        setSelectedSiteId(null);
        setScreen('site-select');
        return true;
      }
      return false;
    },
    10
  );

  if (restoringSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-timber-700" />
          로그인 정보를 확인하는 중입니다...
        </div>
      </div>
    );
  }

  if (!worker || screen === 'auth') {
    return (
      <WorkerAuthView
        teams={teams}
        teamsLoading={teamsLoading}
        onAuthenticated={handleAuthenticated}
        onSwitchToAdmin={onSwitchToAdmin}
      />
    );
  }

  const noticeModals = (
    <>
      {popupNoticeOpen && popupNotices.length > 0 && (
        <WorkerNoticeModal
          mode="popup"
          notices={popupNotices}
          onClose={() => setPopupNoticeOpen(false)}
          onDismissToday={handleDismissPopupToday}
        />
      )}
      {noticeListOpen && (
        <WorkerNoticeModal
          mode="list"
          notices={activeNotices}
          onClose={() => setNoticeListOpen(false)}
        />
      )}
    </>
  );

  if (screen === 'site-select' || !selectedSite) {
    return (
      <>
        <SiteSelectView
          worker={worker}
          sites={sites}
          sitesLoading={sitesLoading}
          todayAttendanceBySite={todayAttendanceBySite}
          attendanceLoading={attendanceMapLoading}
          noticeCount={activeNotices.length}
          gpsPermission={gpsPermission}
          gpsTrackingEnabled={gpsTrackingEnabled}
          latestGpsFix={latestGpsFix}
          lastGpsReportedAt={lastGpsReportedAt}
          gpsBusy={gpsBusy}
          gpsStatusError={gpsStatusError}
          onEnableAlwaysAllowGps={handleEnableAlwaysAllowGps}
          onToggleGpsTracking={handleToggleGpsTracking}
          onRefreshAndReportGps={handleRefreshAndReportGps}
          onOpenNotices={() => setNoticeListOpen(true)}
          onSelectSite={handleSelectSite}
          onLogout={handleLogout}
          onSwitchToAdmin={onSwitchToAdmin}
        />
        {noticeModals}
      </>
    );
  }

  return (
    <>
      <SiteMenuView
        worker={worker}
        site={selectedSite}
        activeScreen={screen}
        todayAttendance={selectedSiteAttendance}
        attendanceLoading={attendanceMapLoading}
        onAttendanceChange={handleSelectedSiteAttendanceChange}
        noticeCount={activeNotices.length}
        onOpenNotices={() => setNoticeListOpen(true)}
        onBackToSites={() => {
          setSelectedSiteId(null);
          setScreen('site-select');
        }}
        onNavigateMenu={handleNavigateMenu}
        onLogout={handleLogout}
      />
      {noticeModals}
    </>
  );
}
