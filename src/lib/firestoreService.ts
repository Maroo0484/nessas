import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_WORK_DROPDOWN_OPTIONS,
  MAX_DOCUMENT_PHOTOS,
  type AdminAccount,
  type AttendanceRecord,
  type AttendanceStatus,
  type GpsFix,
  type Notice,
  type Site,
  type SiteDailyRoster,
  type SiteStatus,
  type Team,
  type WorkDropdownOptions,
  type WorkOrder,
  type WorkOrderPhoto,
  type WorkReport,
  type WorkReportItem,
  type WorkReportPhoto,
  type Worker,
  type WorkerLocation,
  type WorkerLocationSource,
  type WorkerStatus,
} from '../types/domain';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  firebaseConfig,
  handleFirestoreError,
  normalizeAdminLoginEmail,
  OperationType,
} from './firebase';
import {
  calculateDistanceMeters,
  DEFAULT_ALLOWED_RADIUS_METERS,
  getLocalDateKey,
  getRecentDateKeys,
  getSiteAllowedRadius,
  hasSiteCoordinates,
} from './geo';
import {
  computeAttendanceRecordId,
  computeWorkerCredentialId,
  formatPhoneNumber,
  formatUnitPart,
  generateSafeDocId,
  normalizePhone,
  normalizeWorkerName,
  sanitizeDropdownList,
  sanitizeWorkReportItems,
  SCHEMA_LIMITS,
} from './validation';

function sortByCreatedDesc<T extends { createdAt: { toMillis: () => number } | null }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const timeA = a.createdAt ? a.createdAt.toMillis() : 0;
    const timeB = b.createdAt ? b.createdAt.toMillis() : 0;
    return timeB - timeA;
  });
}

// --- Admin Verification & Accounts ---

export async function verifyAdminAccess(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (user.emailVerified && user.email === BOOTSTRAP_ADMIN_EMAIL) {
    return true;
  }
  const isPasswordUser = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (!user.emailVerified && !isPasswordUser) {
    return false;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export function subscribeAllAdmins(
  onData: (admins: AdminAccount[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'admins';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: AdminAccount[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AdminAccount, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createPasswordAdminAccount(params: {
  loginId: string;
  displayName: string;
  password: string;
}): Promise<{ uid: string; email: string }> {
  const cleanId = params.loginId.trim();
  if (!cleanId) {
    throw new Error('관리자 아이디를 입력해 주세요.');
  }
  if (!/^[a-zA-Z0-9._@-]{2,100}$/.test(cleanId)) {
    throw new Error('아이디는 영문, 숫자, ., _, - 만 입력할 수 있습니다.');
  }
  if (params.password.length < 6) {
    throw new Error('비밀번호는 6자 이상으로 입력해 주세요.');
  }

  const email = normalizeAdminLoginEmail(cleanId);
  if (email.length < 3 || email.length > 120) {
    throw new Error('아이디 길이가 허용 범위를 벗어났습니다.');
  }
  const cleanName = (params.displayName.trim() || cleanId).slice(0, 60);

  const secondaryApp = initializeApp(
    firebaseConfig,
    `admin-creator-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const secondaryAuth = getAuth(secondaryApp);

  let targetUid = '';
  try {
    try {
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        email,
        params.password
      );
      targetUid = cred.user.uid;
    } catch (authError: unknown) {
      const code =
        typeof authError === 'object' &&
        authError !== null &&
        'code' in authError
          ? String((authError as { code: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        const existingCred = await signInWithEmailAndPassword(
          secondaryAuth,
          email,
          params.password
        );
        targetUid = existingCred.user.uid;
      } else if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/configuration-not-found'
      ) {
        throw new Error(
          "Firebase 콘솔에서 '이메일/비밀번호' 로그인 방식이 비활성화되어 있습니다. Firebase 콘솔 → Authentication → Sign-in method에서 '이메일/비밀번호'를 먼저 활성화해 주세요."
        );
      } else if (code === 'auth/weak-password') {
        throw new Error('비밀번호가 너무 짧거나 약합니다. 6자 이상으로 입력해 주세요.');
      } else if (code === 'auth/invalid-email') {
        throw new Error('올바른 아이디(영문·숫자) 형식으로 입력해 주세요.');
      } else {
        throw new Error('관리자 계정 생성 중 인증 오류가 발생했습니다.');
      }
    }
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }

  const path = `admins/${targetUid}`;
  try {
    await setDoc(doc(db, 'admins', targetUid), {
      email,
      name: cleanName,
      createdAt: serverTimestamp(),
    });
    return { uid: targetUid, email };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAdminAccount(adminUid: string): Promise<void> {
  const path = `admins/${adminUid}`;
  try {
    await deleteDoc(doc(db, 'admins', adminUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Teams ---

export function subscribeActiveTeams(
  onData: (teams: Team[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'teams';
  const q = query(collection(db, path), where('isActive', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Team[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Team, 'id'>),
      }));
      list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllTeams(
  onData: (teams: Team[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'teams';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: Team[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Team, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createTeam(params: {
  name: string;
  description: string;
  adminUid: string;
}): Promise<string> {
  const id = generateSafeDocId('team');
  const path = `teams/${id}`;
  try {
    await setDoc(doc(db, 'teams', id), {
      name: params.name.trim().slice(0, SCHEMA_LIMITS.teamName.max),
      description: params.description.trim().slice(0, SCHEMA_LIMITS.teamDescription.max),
      isActive: true,
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTeam(
  teamId: string,
  updates: { name?: string; description?: string; isActive?: boolean }
): Promise<void> {
  const path = `teams/${teamId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) {
    payload.name = updates.name.trim().slice(0, SCHEMA_LIMITS.teamName.max);
  }
  if (updates.description !== undefined) {
    payload.description = updates.description
      .trim()
      .slice(0, SCHEMA_LIMITS.teamDescription.max);
  }
  if (updates.isActive !== undefined) {
    payload.isActive = updates.isActive;
  }
  try {
    await updateDoc(doc(db, 'teams', teamId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeam(teamId: string): Promise<void> {
  const path = `teams/${teamId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Sites ---

export function subscribeWorkerSites(
  onData: (sites: Site[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'sites';
  const q = query(collection(db, path), where('status', 'in', ['active', 'scheduled']));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Site[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Site, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllSites(
  onData: (sites: Site[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'sites';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: Site[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Site, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createSite(params: {
  name: string;
  constructorName?: string;
  apartmentName?: string;
  address: string;
  memo: string;
  status: SiteStatus;
  latitude: number | null;
  longitude: number | null;
  allowedRadiusMeters: number;
  dailyRate: number | null;
  adminUid: string;
}): Promise<string> {
  const id = generateSafeDocId('site');
  const path = `sites/${id}`;
  try {
    await setDoc(doc(db, 'sites', id), {
      name: params.name.trim().slice(0, SCHEMA_LIMITS.siteName.max),
      constructorName: (params.constructorName ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.siteConstructorName.max),
      apartmentName: (params.apartmentName ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.siteApartmentName.max),
      address: params.address.trim().slice(0, SCHEMA_LIMITS.siteAddress.max),
      memo: params.memo.trim().slice(0, SCHEMA_LIMITS.siteMemo.max),
      status: params.status,
      latitude: params.latitude,
      longitude: params.longitude,
      allowedRadiusMeters: params.allowedRadiusMeters || DEFAULT_ALLOWED_RADIUS_METERS,
      dailyRate: params.dailyRate,
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function batchCreateSites(
  items: Array<{
    name: string;
    constructorName?: string;
    apartmentName?: string;
    address: string;
    memo: string;
    status: SiteStatus;
    latitude: number | null;
    longitude: number | null;
    allowedRadiusMeters: number;
    dailyRate: number | null;
  }>,
  adminUid: string
): Promise<number> {
  if (items.length === 0) return 0;
  const path = 'sites';
  const batch = writeBatch(db);
  for (const item of items) {
    const id = generateSafeDocId('site');
    batch.set(doc(db, 'sites', id), {
      name: item.name.trim().slice(0, SCHEMA_LIMITS.siteName.max),
      constructorName: (item.constructorName ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.siteConstructorName.max),
      apartmentName: (item.apartmentName ?? '')
        .trim()
        .slice(0, SCHEMA_LIMITS.siteApartmentName.max),
      address: item.address.trim().slice(0, SCHEMA_LIMITS.siteAddress.max),
      memo: item.memo.trim().slice(0, SCHEMA_LIMITS.siteMemo.max),
      status: item.status,
      latitude: item.latitude,
      longitude: item.longitude,
      allowedRadiusMeters: item.allowedRadiusMeters || DEFAULT_ALLOWED_RADIUS_METERS,
      dailyRate: item.dailyRate,
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateSite(
  siteId: string,
  updates: {
    name?: string;
    constructorName?: string;
    apartmentName?: string;
    address?: string;
    memo?: string;
    status?: SiteStatus;
    latitude?: number | null;
    longitude?: number | null;
    allowedRadiusMeters?: number;
    dailyRate?: number | null;
  }
): Promise<void> {
  const path = `sites/${siteId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.name !== undefined) {
    payload.name = updates.name.trim().slice(0, SCHEMA_LIMITS.siteName.max);
  }
  if (updates.constructorName !== undefined) {
    payload.constructorName = updates.constructorName
      .trim()
      .slice(0, SCHEMA_LIMITS.siteConstructorName.max);
  }
  if (updates.apartmentName !== undefined) {
    payload.apartmentName = updates.apartmentName
      .trim()
      .slice(0, SCHEMA_LIMITS.siteApartmentName.max);
  }
  if (updates.address !== undefined) {
    payload.address = updates.address.trim().slice(0, SCHEMA_LIMITS.siteAddress.max);
  }
  if (updates.memo !== undefined) {
    payload.memo = updates.memo.trim().slice(0, SCHEMA_LIMITS.siteMemo.max);
  }
  if (updates.status !== undefined) {
    payload.status = updates.status;
  }
  if (updates.latitude !== undefined) {
    payload.latitude = updates.latitude;
  }
  if (updates.longitude !== undefined) {
    payload.longitude = updates.longitude;
  }
  if (updates.allowedRadiusMeters !== undefined) {
    payload.allowedRadiusMeters = updates.allowedRadiusMeters;
  }
  if (updates.dailyRate !== undefined) {
    payload.dailyRate = updates.dailyRate;
  }
  try {
    await updateDoc(doc(db, 'sites', siteId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSite(siteId: string): Promise<void> {
  const path = `sites/${siteId}`;
  try {
    await deleteDoc(doc(db, 'sites', siteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Workers ---

export type WorkerAuthResult =
  | { ok: true; worker: Worker }
  | { ok: false; message: string };

export async function loginWorkerWithCredentials(
  name: string,
  phone: string
): Promise<WorkerAuthResult> {
  const workerId = await computeWorkerCredentialId(name, phone);
  const path = `workers/${workerId}`;
  try {
    const snap = await getDoc(doc(db, 'workers', workerId));
    if (!snap.exists()) {
      return {
        ok: false,
        message: '일치하는 작업자 정보가 없습니다. 이름과 전화번호를 확인하거나 회원가입을 진행해 주세요.',
      };
    }
    const worker: Worker = {
      id: snap.id,
      ...(snap.data() as Omit<Worker, 'id'>),
    };
    if (worker.status !== 'active') {
      return {
        ok: false,
        message: '비활성화된 계정입니다. 관리자에게 문의해 주세요.',
      };
    }
    return { ok: true, worker };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchWorkerById(workerId: string): Promise<Worker | null> {
  const path = `workers/${workerId}`;
  try {
    const snap = await getDoc(doc(db, 'workers', workerId));
    if (!snap.exists()) return null;
    return {
      id: snap.id,
      ...(snap.data() as Omit<Worker, 'id'>),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerWorker(params: {
  name: string;
  phone: string;
  team: Team;
}): Promise<WorkerAuthResult> {
  const cleanName = normalizeWorkerName(params.name);
  const phoneNormalized = normalizePhone(params.phone);
  const phoneFormatted = formatPhoneNumber(phoneNormalized);
  const workerId = await computeWorkerCredentialId(cleanName, phoneNormalized);
  const path = `workers/${workerId}`;

  try {
    const existingSnap = await getDoc(doc(db, 'workers', workerId));
    if (existingSnap.exists()) {
      return {
        ok: false,
        message: '이미 등록된 이름과 연락처입니다. 로그인 화면에서 바로 로그인해 주세요.',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    await setDoc(doc(db, 'workers', workerId), {
      name: cleanName,
      phone: phoneFormatted,
      phoneNormalized,
      teamId: params.team.id,
      teamName: params.team.name.slice(0, SCHEMA_LIMITS.teamName.max),
      status: 'active' as WorkerStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const createdSnap = await getDoc(doc(db, 'workers', workerId));
    if (!createdSnap.exists()) {
      return { ok: false, message: '회원가입 처리 중 오류가 발생했습니다. 다시 시도해 주세요.' };
    }
    return {
      ok: true,
      worker: {
        id: createdSnap.id,
        ...(createdSnap.data() as Omit<Worker, 'id'>),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAllWorkers(
  onData: (workers: Worker[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workers';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: Worker[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Worker, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateWorkerByAdmin(
  workerId: string,
  updates: { teamId?: string; teamName?: string; status?: WorkerStatus }
): Promise<void> {
  const path = `workers/${workerId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.teamId !== undefined) payload.teamId = updates.teamId;
  if (updates.teamName !== undefined) {
    payload.teamName = updates.teamName.slice(0, SCHEMA_LIMITS.teamName.max);
  }
  if (updates.status !== undefined) payload.status = updates.status;
  try {
    await updateDoc(doc(db, 'workers', workerId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkerByAdmin(workerId: string): Promise<void> {
  const path = `workers/${workerId}`;
  try {
    await deleteDoc(doc(db, 'workers', workerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- GPS Attendance ---

export type AttendanceActionResult =
  | { ok: true; record: AttendanceRecord }
  | { ok: false; message: string };

export async function fetchTodayAttendance(
  workerId: string,
  siteId: string,
  dateKey: string = getLocalDateKey()
): Promise<AttendanceRecord | null> {
  const recordId = await computeAttendanceRecordId(workerId, siteId, dateKey);
  const path = `attendance/${recordId}`;
  try {
    const snap = await getDoc(doc(db, 'attendance', recordId));
    if (!snap.exists()) return null;
    return {
      id: snap.id,
      ...(snap.data() as Omit<AttendanceRecord, 'id'>),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchRecentSiteAttendance(
  workerId: string,
  siteId: string,
  days: number = 7
): Promise<AttendanceRecord[]> {
  const dateKeys = getRecentDateKeys(days);
  const results = await Promise.all(
    dateKeys.map((dk) => fetchTodayAttendance(workerId, siteId, dk))
  );
  return results.filter((r): r is AttendanceRecord => r !== null);
}

export async function fetchWorkerTodayAttendanceMap(
  workerId: string,
  siteIds: string[],
  dateKey: string = getLocalDateKey()
): Promise<Record<string, AttendanceRecord>> {
  const map: Record<string, AttendanceRecord> = {};
  if (!workerId || siteIds.length === 0) return map;

  const chunkSize = 20;
  for (let i = 0; i < siteIds.length; i += chunkSize) {
    const chunk = siteIds.slice(i, i + chunkSize);
    const records = await Promise.all(
      chunk.map((siteId) =>
        fetchTodayAttendance(workerId, siteId, dateKey).catch(() => null)
      )
    );
    records.forEach((record, idx) => {
      if (record) {
        map[chunk[idx]] = record;
      }
    });
  }
  return map;
}

export function subscribeTodayAttendanceDoc(
  workerId: string,
  siteId: string,
  dateKey: string,
  onData: (record: AttendanceRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let cancelled = false;
  let unsubSnapshot: Unsubscribe | null = null;

  computeAttendanceRecordId(workerId, siteId, dateKey)
    .then((recordId) => {
      if (cancelled) return;
      const path = `attendance/${recordId}`;
      unsubSnapshot = onSnapshot(
        doc(db, 'attendance', recordId),
        (snap) => {
          if (!snap.exists()) {
            onData(null);
            return;
          }
          onData({
            id: snap.id,
            ...(snap.data() as Omit<AttendanceRecord, 'id'>),
          });
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch (wrapped) {
            onError?.(
              wrapped instanceof Error ? wrapped : new Error(String(wrapped))
            );
          }
        }
      );
    })
    .catch((err) => {
      if (!cancelled) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    });

  return () => {
    cancelled = true;
    unsubSnapshot?.();
  };
}

export async function recordCheckIn(params: {
  worker: Worker;
  site: Site;
  gps: GpsFix;
  dateKey?: string;
}): Promise<AttendanceActionResult> {
  if (!hasSiteCoordinates(params.site)) {
    return {
      ok: false,
      message: '이 현장에 GPS 좌표(위도·경도)가 등록되지 않아 출근 기록을 할 수 없습니다. 관리자에게 문의해 주세요.',
    };
  }

  const allowedRadius = getSiteAllowedRadius(params.site);
  const distanceMeters = calculateDistanceMeters(
    params.gps.lat,
    params.gps.lng,
    params.site.latitude,
    params.site.longitude
  );

  if (distanceMeters > allowedRadius) {
    return {
      ok: false,
      message: `현장 반경 ${allowedRadius}m 이내에서만 출근할 수 있습니다. (현재 거리: ${distanceMeters}m)`,
    };
  }

  const dateKey = params.dateKey ?? getLocalDateKey();
  const recordId = await computeAttendanceRecordId(
    params.worker.id,
    params.site.id,
    dateKey
  );
  const path = `attendance/${recordId}`;

  try {
    const existingSnap = await getDoc(doc(db, 'attendance', recordId));
    if (existingSnap.exists()) {
      return {
        ok: false,
        message: '오늘 이미 이 현장에 출근 기록이 등록되어 있습니다.',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'attendance', recordId), {
      workerId: params.worker.id,
      workerName: params.worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
      teamId: params.worker.teamId,
      teamName: params.worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
      siteId: params.site.id,
      siteName: params.site.name.slice(0, SCHEMA_LIMITS.siteName.max),
      dateKey,
      status: 'checked_in',
      allowedRadiusMeters: allowedRadius,
      checkInAt: serverTimestamp(),
      checkInLat: params.gps.lat,
      checkInLng: params.gps.lng,
      checkInDistanceMeters: distanceMeters,
      checkInAccuracyMeters: Math.min(10000, Math.max(0, Math.round(params.gps.accuracyMeters))),
      checkOutAt: null,
      checkOutLat: null,
      checkOutLng: null,
      checkOutDistanceMeters: null,
      checkOutAccuracyMeters: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'siteDailyRosters', recordId), {
      siteId: params.site.id,
      dateKey,
      workerId: params.worker.id,
      workerName: params.worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
      teamName: params.worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    const createdSnap = await getDoc(doc(db, 'attendance', recordId));
    if (!createdSnap.exists()) {
      return { ok: false, message: '출근 기록 저장 확인에 실패했습니다.' };
    }
    return {
      ok: true,
      record: {
        id: createdSnap.id,
        ...(createdSnap.data() as Omit<AttendanceRecord, 'id'>),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordCheckOut(params: {
  record: AttendanceRecord;
  site: Site;
  gps: GpsFix;
}): Promise<AttendanceActionResult> {
  if (params.record.status === 'checked_out') {
    return {
      ok: false,
      message: '이미 퇴근 처리가 완료되었습니다.',
    };
  }

  if (!hasSiteCoordinates(params.site)) {
    return {
      ok: false,
      message: '이 현장에 GPS 좌표가 등록되지 않아 퇴근 기록을 할 수 없습니다.',
    };
  }

  const allowedRadius = getSiteAllowedRadius(params.site);
  const distanceMeters = calculateDistanceMeters(
    params.gps.lat,
    params.gps.lng,
    params.site.latitude,
    params.site.longitude
  );

  if (distanceMeters > allowedRadius) {
    return {
      ok: false,
      message: `현장 반경 ${allowedRadius}m 이내에서만 퇴근할 수 있습니다. (현재 거리: ${distanceMeters}m)`,
    };
  }

  const path = `attendance/${params.record.id}`;
  try {
    await updateDoc(doc(db, 'attendance', params.record.id), {
      status: 'checked_out',
      checkOutAt: serverTimestamp(),
      checkOutLat: params.gps.lat,
      checkOutLng: params.gps.lng,
      checkOutDistanceMeters: distanceMeters,
      checkOutAccuracyMeters: Math.min(10000, Math.max(0, Math.round(params.gps.accuracyMeters))),
      updatedAt: serverTimestamp(),
    });
    const updatedSnap = await getDoc(doc(db, 'attendance', params.record.id));
    if (!updatedSnap.exists()) {
      return { ok: false, message: '퇴근 기록 확인에 실패했습니다.' };
    }
    return {
      ok: true,
      record: {
        id: updatedSnap.id,
        ...(updatedSnap.data() as Omit<AttendanceRecord, 'id'>),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeAllAttendance(
  onData: (records: AttendanceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'attendance';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: AttendanceRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AttendanceRecord, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateAttendanceStatusByAdmin(params: {
  record: AttendanceRecord;
  status: AttendanceStatus;
  checkOutDate?: Date | null;
}): Promise<void> {
  const { record, status, checkOutDate } = params;
  const path = `attendance/${record.id}`;

  try {
    if (status === 'checked_in') {
      await updateDoc(doc(db, 'attendance', record.id), {
        status: 'checked_in',
        checkOutAt: null,
        checkOutLat: null,
        checkOutLng: null,
        checkOutDistanceMeters: null,
        checkOutAccuracyMeters: null,
        checkOutByAdmin: false,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await updateDoc(doc(db, 'attendance', record.id), {
      status: 'checked_out',
      checkOutAt: checkOutDate
        ? Timestamp.fromDate(checkOutDate)
        : serverTimestamp(),
      checkOutLat:
        typeof record.checkOutLat === 'number'
          ? record.checkOutLat
          : record.checkInLat,
      checkOutLng:
        typeof record.checkOutLng === 'number'
          ? record.checkOutLng
          : record.checkInLng,
      checkOutDistanceMeters:
        typeof record.checkOutDistanceMeters === 'number'
          ? Math.min(5000, Math.max(0, record.checkOutDistanceMeters))
          : Math.min(5000, Math.max(0, record.checkInDistanceMeters)),
      checkOutAccuracyMeters:
        typeof record.checkOutAccuracyMeters === 'number'
          ? Math.min(10000, Math.max(0, record.checkOutAccuracyMeters))
          : Math.min(10000, Math.max(0, record.checkInAccuracyMeters)),
      checkOutByAdmin: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAttendanceByAdmin(recordId: string): Promise<void> {
  const path = `attendance/${recordId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'attendance', recordId));
    batch.delete(doc(db, 'siteDailyRosters', recordId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface ManualAttendanceCreateResult {
  createdCount: number;
  skippedCount: number;
}

export async function createManualAttendanceByAdmin(params: {
  workers: Worker[];
  site: Site;
  dateKey: string;
  status: AttendanceStatus;
  checkInDate: Date;
  checkOutDate?: Date | null;
}): Promise<ManualAttendanceCreateResult> {
  const { workers, site, dateKey, status, checkInDate, checkOutDate } = params;
  if (workers.length === 0) {
    return { createdCount: 0, skippedCount: 0 };
  }

  const allowedRadius = getSiteAllowedRadius(site);
  const safeLat =
    typeof site.latitude === 'number' &&
    Number.isFinite(site.latitude) &&
    site.latitude >= -90 &&
    site.latitude <= 90
      ? site.latitude
      : 0;
  const safeLng =
    typeof site.longitude === 'number' &&
    Number.isFinite(site.longitude) &&
    site.longitude >= -180 &&
    site.longitude <= 180
      ? site.longitude
      : 0;
  const checkInTs = Timestamp.fromDate(checkInDate);
  const checkOutTs =
    status === 'checked_out'
      ? Timestamp.fromDate(checkOutDate ?? checkInDate)
      : null;

  const entries = await Promise.all(
    workers.map(async (worker) => {
      const recordId = await computeAttendanceRecordId(
        worker.id,
        site.id,
        dateKey
      );
      return { worker, recordId };
    })
  );

  // Deduplicate by recordId and check which records already exist in Firestore
  const uniqueEntries = new Map<string, Worker>();
  for (const entry of entries) {
    if (!uniqueEntries.has(entry.recordId)) {
      uniqueEntries.set(entry.recordId, entry.worker);
    }
  }

  const toCreate: Array<{ recordId: string; worker: Worker }> = [];
  let skippedCount = 0;

  try {
    const checks = await Promise.all(
      Array.from(uniqueEntries.entries()).map(async ([recordId, worker]) => {
        const snap = await getDoc(doc(db, 'attendance', recordId));
        return { recordId, worker, exists: snap.exists() };
      })
    );
    for (const item of checks) {
      if (item.exists) {
        skippedCount += 1;
      } else {
        toCreate.push({ recordId: item.recordId, worker: item.worker });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'attendance');
  }

  if (toCreate.length === 0) {
    return { createdCount: 0, skippedCount };
  }

  // Commit in chunks of 200 workers (400 writes per batch < Firestore 500 limit)
  const chunkSize = 200;
  for (let i = 0; i < toCreate.length; i += chunkSize) {
    const chunk = toCreate.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const { recordId, worker } of chunk) {
      batch.set(doc(db, 'attendance', recordId), {
        workerId: worker.id,
        workerName: worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
        teamId: worker.teamId,
        teamName: worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
        siteId: site.id,
        siteName: site.name.slice(0, SCHEMA_LIMITS.siteName.max),
        dateKey,
        status,
        allowedRadiusMeters: allowedRadius,
        checkInAt: checkInTs,
        checkInLat: safeLat,
        checkInLng: safeLng,
        checkInDistanceMeters: 0,
        checkInAccuracyMeters: 0,
        checkOutAt: checkOutTs,
        checkOutLat: status === 'checked_out' ? safeLat : null,
        checkOutLng: status === 'checked_out' ? safeLng : null,
        checkOutDistanceMeters: status === 'checked_out' ? 0 : null,
        checkOutAccuracyMeters: status === 'checked_out' ? 0 : null,
        createdByAdmin: true,
        checkOutByAdmin: status === 'checked_out',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'siteDailyRosters', recordId), {
        siteId: site.id,
        dateKey,
        workerId: worker.id,
        workerName: worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
        teamName: worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'attendance');
    }
  }

  return {
    createdCount: toCreate.length,
    skippedCount,
  };
}

// --- Site Daily Checked-In Roster (Non-PII) ---

export function subscribeTodaySiteRoster(
  siteId: string,
  dateKey: string,
  onData: (roster: SiteDailyRoster[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'siteDailyRosters';
  const q = query(
    collection(db, path),
    where('siteId', '==', siteId),
    where('dateKey', '==', dateKey)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SiteDailyRoster[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SiteDailyRoster, 'id'>),
      }));
      list.sort((a, b) => a.workerName.localeCompare(b.workerName, 'ko'));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

// --- Work Dropdown Options (Admin Configurable) ---

export function subscribeWorkDropdowns(
  onData: (options: WorkDropdownOptions) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'settings/workDropdowns';
  return onSnapshot(
    doc(db, 'settings', 'workDropdowns'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_WORK_DROPDOWN_OPTIONS);
        return;
      }
      const data = snap.data() as Partial<WorkDropdownOptions>;
      onData({
        locations: Array.isArray(data.locations)
          ? data.locations
          : DEFAULT_WORK_DROPDOWN_OPTIONS.locations,
        causes: Array.isArray(data.causes)
          ? data.causes
          : DEFAULT_WORK_DROPDOWN_OPTIONS.causes,
        defectContents: Array.isArray(data.defectContents)
          ? data.defectContents
          : DEFAULT_WORK_DROPDOWN_OPTIONS.defectContents,
        repairMethods: Array.isArray(data.repairMethods)
          ? data.repairMethods
          : DEFAULT_WORK_DROPDOWN_OPTIONS.repairMethods,
        units: Array.isArray(data.units)
          ? data.units
          : DEFAULT_WORK_DROPDOWN_OPTIONS.units,
        quantities: Array.isArray(data.quantities)
          ? data.quantities
          : DEFAULT_WORK_DROPDOWN_OPTIONS.quantities,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveWorkDropdowns(
  options: WorkDropdownOptions,
  adminUid: string
): Promise<void> {
  const path = 'settings/workDropdowns';
  try {
    await setDoc(doc(db, 'settings', 'workDropdowns'), {
      locations: sanitizeDropdownList(options.locations),
      causes: sanitizeDropdownList(options.causes),
      defectContents: sanitizeDropdownList(options.defectContents),
      repairMethods: sanitizeDropdownList(options.repairMethods),
      units: sanitizeDropdownList(options.units),
      quantities: sanitizeDropdownList(options.quantities),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Work Reports (완료 확인서) ---

export function subscribeSiteWorkReports(
  siteId: string,
  onData: (reports: WorkReport[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workReports';
  const q = query(collection(db, path), where('siteId', '==', siteId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: WorkReport[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkReport, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllWorkReports(
  onData: (reports: WorkReport[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workReports';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: WorkReport[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkReport, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export interface DraftOrderPhoto {
  id?: string; // Present for existing Firestore photos
  caption: string;
  dataUrl: string;
}

export type DraftDocumentPhoto = DraftOrderPhoto;

const PHOTO_WRITE_CHUNK_SIZE = 8;

async function commitPhotoCreatesInChunks(params: {
  parentCollection: 'workOrders' | 'workReports';
  parentIdField: 'orderId' | 'reportId';
  parentId: string;
  siteId: string;
  photos: DraftOrderPhoto[];
}): Promise<void> {
  const { parentCollection, parentIdField, parentId, siteId, photos } = params;
  for (let start = 0; start < photos.length; start += PHOTO_WRITE_CHUNK_SIZE) {
    const chunk = photos.slice(start, start + PHOTO_WRITE_CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((photo, offset) => {
      const photoId = generateSafeDocId('ph');
      batch.set(doc(db, parentCollection, parentId, 'photos', photoId), {
        [parentIdField]: parentId,
        siteId,
        seq: start + offset + 1,
        caption: photo.caption.trim().slice(0, 100),
        dataUrl: photo.dataUrl.slice(0, 300000),
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
}

async function commitPhotoUpdatesInChunks(params: {
  parentCollection: 'workOrders' | 'workReports';
  parentIdField: 'orderId' | 'reportId';
  parentId: string;
  siteId: string;
  photos: DraftOrderPhoto[];
  removedPhotoIds: string[];
}): Promise<void> {
  const {
    parentCollection,
    parentIdField,
    parentId,
    siteId,
    photos,
    removedPhotoIds,
  } = params;

  if (removedPhotoIds.length > 0) {
    const delBatch = writeBatch(db);
    for (const removedId of removedPhotoIds) {
      delBatch.delete(doc(db, parentCollection, parentId, 'photos', removedId));
    }
    await delBatch.commit();
  }

  for (let start = 0; start < photos.length; start += PHOTO_WRITE_CHUNK_SIZE) {
    const chunk = photos.slice(start, start + PHOTO_WRITE_CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((photo, offset) => {
      const seq = start + offset + 1;
      if (photo.id) {
        batch.update(doc(db, parentCollection, parentId, 'photos', photo.id), {
          seq,
          caption: photo.caption.trim().slice(0, 100),
        });
      } else {
        const photoId = generateSafeDocId('ph');
        batch.set(doc(db, parentCollection, parentId, 'photos', photoId), {
          [parentIdField]: parentId,
          siteId,
          seq,
          caption: photo.caption.trim().slice(0, 100),
          dataUrl: photo.dataUrl.slice(0, 300000),
          createdAt: serverTimestamp(),
        });
      }
    });
    await batch.commit();
  }
}

export async function fetchWorkReportPhotos(
  reportId: string
): Promise<WorkReportPhoto[]> {
  const path = `workReports/${reportId}/photos`;
  try {
    const q = query(
      collection(db, 'workReports', reportId, 'photos'),
      where('reportId', '==', reportId)
    );
    const snap = await getDocs(q);
    const list: WorkReportPhoto[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WorkReportPhoto, 'id'>),
    }));
    list.sort((a, b) => a.seq - b.seq);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkReport(params: {
  site: Site;
  worker: Worker;
  workDate: string;
  dong: string;
  ho: string;
  completedCount: number;
  items: WorkReportItem[];
  workerNames: string;
  residentName: string;
  residentSignature: string;
  photos?: DraftOrderPhoto[];
}): Promise<string> {
  const id = generateSafeDocId('wr');
  const path = `workReports/${id}`;
  const cleanedItems = sanitizeWorkReportItems(params.items);
  if (cleanedItems.length === 0) {
    throw new Error('보수 내용을 최소 1건 이상 입력해 주세요.');
  }
  const safeCompletedCount = Math.min(
    100,
    Math.max(1, Math.round(params.completedCount || 1))
  );
  const boundedPhotos = (params.photos ?? []).slice(0, MAX_DOCUMENT_PHOTOS);

  try {
    await setDoc(doc(db, 'workReports', id), {
      siteId: params.site.id,
      siteName: params.site.name.slice(0, SCHEMA_LIMITS.siteName.max),
      workDate: params.workDate,
      dong: formatUnitPart(params.dong, '동').slice(0, 30),
      ho: formatUnitPart(params.ho, '호').slice(0, 30),
      completedCount: safeCompletedCount,
      items: cleanedItems,
      photoCount: boundedPhotos.length,
      workerNames: params.workerNames.trim().slice(0, 200),
      createdByWorkerId: params.worker.id,
      createdByWorkerName: params.worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
      teamId: params.worker.teamId,
      teamName: params.worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
      residentName: params.residentName.trim().slice(0, 40),
      residentSignature: params.residentSignature.slice(0, 200000),
      residentSignedAt: params.residentSignature ? serverTimestamp() : null,
      managerName: '',
      managerSignature: '',
      managerSignedAt: null,
      status: 'pending_manager',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (boundedPhotos.length > 0) {
      await commitPhotoCreatesInChunks({
        parentCollection: 'workReports',
        parentIdField: 'reportId',
        parentId: id,
        siteId: params.site.id,
        photos: boundedPhotos,
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkReport(
  reportId: string,
  params: {
    siteId?: string;
    workDate: string;
    dong: string;
    ho: string;
    completedCount: number;
    items: WorkReportItem[];
    workerNames: string;
    residentName: string;
    residentSignature: string;
    photos?: DraftOrderPhoto[];
    removedPhotoIds?: string[];
  }
): Promise<void> {
  const path = `workReports/${reportId}`;
  const cleanedItems = sanitizeWorkReportItems(params.items);
  if (cleanedItems.length === 0) {
    throw new Error('보수 내용을 최소 1건 이상 입력해 주세요.');
  }
  const safeCompletedCount = Math.min(
    100,
    Math.max(1, Math.round(params.completedCount || 1))
  );
  const hasPhotoUpdate = params.photos !== undefined;
  const boundedPhotos = (params.photos ?? []).slice(0, MAX_DOCUMENT_PHOTOS);

  const updatePayload: Record<string, unknown> = {
    workDate: params.workDate,
    dong: formatUnitPart(params.dong, '동').slice(0, 30),
    ho: formatUnitPart(params.ho, '호').slice(0, 30),
    completedCount: safeCompletedCount,
    items: cleanedItems,
    workerNames: params.workerNames.trim().slice(0, 200),
    residentName: params.residentName.trim().slice(0, 40),
    residentSignature: params.residentSignature.slice(0, 200000),
    residentSignedAt: params.residentSignature ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  };

  if (hasPhotoUpdate) {
    updatePayload.photoCount = boundedPhotos.length;
  }

  try {
    await updateDoc(doc(db, 'workReports', reportId), updatePayload);

    if (hasPhotoUpdate && params.siteId) {
      await commitPhotoUpdatesInChunks({
        parentCollection: 'workReports',
        parentIdField: 'reportId',
        parentId: reportId,
        siteId: params.siteId,
        photos: boundedPhotos,
        removedPhotoIds: params.removedPhotoIds ?? [],
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchApplyManagerSignature(params: {
  reportIds: string[];
  managerName: string;
  managerSignature: string;
}): Promise<number> {
  if (params.reportIds.length === 0) return 0;
  const path = 'workReports';
  const batch = writeBatch(db);
  const cleanName = params.managerName.trim().slice(0, 40);
  const cleanSig = params.managerSignature.slice(0, 200000);

  for (const reportId of params.reportIds) {
    batch.update(doc(db, 'workReports', reportId), {
      status: 'manager_signed',
      managerName: cleanName,
      managerSignature: cleanSig,
      managerSignedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return params.reportIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkReportByAdmin(reportId: string): Promise<void> {
  const path = `workReports/${reportId}`;
  try {
    const photos = await fetchWorkReportPhotos(reportId);
    const batch = writeBatch(db);
    for (const ph of photos) {
      batch.delete(doc(db, 'workReports', reportId, 'photos', ph.id));
    }
    batch.delete(doc(db, 'workReports', reportId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Work Orders (세대확인 작업지시서 + 사진 0~30장) ---

export function subscribeSiteWorkOrders(
  siteId: string,
  onData: (orders: WorkOrder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workOrders';
  const q = query(collection(db, path), where('siteId', '==', siteId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: WorkOrder[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkOrder, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllWorkOrders(
  onData: (orders: WorkOrder[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workOrders';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: WorkOrder[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkOrder, 'id'>),
      }));
      onData(sortByCreatedDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchWorkOrderPhotos(
  orderId: string
): Promise<WorkOrderPhoto[]> {
  const path = `workOrders/${orderId}/photos`;
  try {
    const q = query(
      collection(db, 'workOrders', orderId, 'photos'),
      where('orderId', '==', orderId)
    );
    const snap = await getDocs(q);
    const list: WorkOrderPhoto[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<WorkOrderPhoto, 'id'>),
    }));
    list.sort((a, b) => a.seq - b.seq);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkOrder(params: {
  site: Site;
  worker: Worker;
  workDate: string;
  dong: string;
  ho: string;
  items: WorkReportItem[];
  remarks: string;
  workerNames: string;
  photos: DraftOrderPhoto[];
  managerName?: string;
  managerSignature?: string;
}): Promise<string> {
  const orderId = generateSafeDocId('wo');
  const path = `workOrders/${orderId}`;
  const cleanedItems = sanitizeWorkReportItems(params.items);
  const cleanRemarks = params.remarks.trim().slice(0, 600);
  const boundedPhotos = params.photos.slice(0, MAX_DOCUMENT_PHOTOS);
  const cleanManagerName = (params.managerName ?? '').trim().slice(0, 40);
  const cleanManagerSig = (params.managerSignature ?? '').slice(0, 200000);
  const hasManagerSig = cleanManagerSig.length > 20;

  if (
    cleanedItems.length === 0 &&
    !cleanRemarks &&
    boundedPhotos.length === 0
  ) {
    throw new Error('보수부위, 비고, 또는 현장 사진 중 최소 1가지 이상을 입력해 주세요.');
  }

  try {
    await setDoc(doc(db, 'workOrders', orderId), {
      siteId: params.site.id,
      siteName: params.site.name.slice(0, SCHEMA_LIMITS.siteName.max),
      workDate: params.workDate,
      dong: formatUnitPart(params.dong, '동').slice(0, 30),
      ho: formatUnitPart(params.ho, '호').slice(0, 30),
      items: cleanedItems,
      remarks: cleanRemarks,
      photoCount: boundedPhotos.length,
      workerNames: params.workerNames.trim().slice(0, 200),
      createdByWorkerId: params.worker.id,
      createdByWorkerName: params.worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
      teamId: params.worker.teamId,
      teamName: params.worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
      managerName: cleanManagerName,
      managerSignature: hasManagerSig ? cleanManagerSig : '',
      managerSignedAt: hasManagerSig ? serverTimestamp() : null,
      status: hasManagerSig ? 'manager_signed' : 'pending_manager',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (boundedPhotos.length > 0) {
      await commitPhotoCreatesInChunks({
        parentCollection: 'workOrders',
        parentIdField: 'orderId',
        parentId: orderId,
        siteId: params.site.id,
        photos: boundedPhotos,
      });
    }

    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkOrder(
  orderId: string,
  params: {
    siteId: string;
    workDate: string;
    dong: string;
    ho: string;
    items: WorkReportItem[];
    remarks: string;
    workerNames: string;
    photos: DraftOrderPhoto[];
    removedPhotoIds: string[];
    managerName?: string;
    managerSignature?: string;
  }
): Promise<void> {
  const path = `workOrders/${orderId}`;
  const cleanedItems = sanitizeWorkReportItems(params.items);
  const cleanRemarks = params.remarks.trim().slice(0, 600);
  const boundedPhotos = params.photos.slice(0, MAX_DOCUMENT_PHOTOS);

  if (
    cleanedItems.length === 0 &&
    !cleanRemarks &&
    boundedPhotos.length === 0
  ) {
    throw new Error('보수부위, 비고, 또는 현장 사진 중 최소 1가지 이상을 입력해 주세요.');
  }

  const updatePayload: Record<string, unknown> = {
    workDate: params.workDate,
    dong: formatUnitPart(params.dong, '동').slice(0, 30),
    ho: formatUnitPart(params.ho, '호').slice(0, 30),
    items: cleanedItems,
    remarks: cleanRemarks,
    photoCount: boundedPhotos.length,
    workerNames: params.workerNames.trim().slice(0, 200),
    updatedAt: serverTimestamp(),
  };

  if (params.managerSignature !== undefined) {
    const cleanSig = params.managerSignature.slice(0, 200000);
    const hasSig = cleanSig.length > 20;
    updatePayload.managerName = (params.managerName ?? '').trim().slice(0, 40);
    updatePayload.managerSignature = hasSig ? cleanSig : '';
    updatePayload.managerSignedAt = hasSig ? serverTimestamp() : null;
    updatePayload.status = hasSig ? 'manager_signed' : 'pending_manager';
  }

  try {
    await updateDoc(doc(db, 'workOrders', orderId), updatePayload);
    await commitPhotoUpdatesInChunks({
      parentCollection: 'workOrders',
      parentIdField: 'orderId',
      parentId: orderId,
      siteId: params.siteId,
      photos: boundedPhotos,
      removedPhotoIds: params.removedPhotoIds,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function signWorkOrderManager(
  orderId: string,
  params: {
    managerName: string;
    managerSignature: string;
  }
): Promise<void> {
  const path = `workOrders/${orderId}`;
  const cleanName = params.managerName.trim().slice(0, 40);
  const cleanSig = params.managerSignature.slice(0, 200000);
  if (cleanSig.length <= 20) {
    throw new Error('현장담당자 서명을 입력해 주세요.');
  }

  try {
    await updateDoc(doc(db, 'workOrders', orderId), {
      managerName: cleanName,
      managerSignature: cleanSig,
      managerSignedAt: serverTimestamp(),
      status: 'manager_signed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkOrderByAdmin(orderId: string): Promise<void> {
  const path = `workOrders/${orderId}`;
  try {
    const photos = await fetchWorkOrderPhotos(orderId);
    const batch = writeBatch(db);
    for (const ph of photos) {
      batch.delete(doc(db, 'workOrders', orderId, 'photos', ph.id));
    }
    batch.delete(doc(db, 'workOrders', orderId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Notices (공지사항) ---

function sortNotices(items: Notice[]): Notice[] {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    const timeA = a.createdAt ? a.createdAt.toMillis() : 0;
    const timeB = b.createdAt ? b.createdAt.toMillis() : 0;
    return timeB - timeA;
  });
}

export function subscribeActiveNotices(
  onData: (notices: Notice[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'notices';
  const q = query(collection(db, path), where('isActive', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Notice[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Notice, 'id'>),
      }));
      onData(sortNotices(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllNotices(
  onData: (notices: Notice[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'notices';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: Notice[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Notice, 'id'>),
      }));
      onData(sortNotices(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createNotice(params: {
  title: string;
  content: string;
  isActive: boolean;
  showPopup: boolean;
  isPinned: boolean;
  adminUid: string;
}): Promise<string> {
  const id = generateSafeDocId('noti');
  const path = `notices/${id}`;
  const cleanTitle = params.title.trim().slice(0, 100);
  const cleanContent = params.content.trim().slice(0, 2000);
  if (!cleanTitle || !cleanContent) {
    throw new Error('공지 제목과 내용을 모두 입력해 주세요.');
  }
  try {
    await setDoc(doc(db, 'notices', id), {
      title: cleanTitle,
      content: cleanContent,
      isActive: params.isActive,
      showPopup: params.showPopup,
      isPinned: params.isPinned,
      createdBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNotice(
  noticeId: string,
  updates: {
    title?: string;
    content?: string;
    isActive?: boolean;
    showPopup?: boolean;
    isPinned?: boolean;
  }
): Promise<void> {
  const path = `notices/${noticeId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.title !== undefined) {
    const cleanTitle = updates.title.trim().slice(0, 100);
    if (!cleanTitle) {
      throw new Error('공지 제목을 입력해 주세요.');
    }
    payload.title = cleanTitle;
  }
  if (updates.content !== undefined) {
    const cleanContent = updates.content.trim().slice(0, 2000);
    if (!cleanContent) {
      throw new Error('공지 내용을 입력해 주세요.');
    }
    payload.content = cleanContent;
  }
  if (updates.isActive !== undefined) {
    payload.isActive = updates.isActive;
  }
  if (updates.showPopup !== undefined) {
    payload.showPopup = updates.showPopup;
  }
  if (updates.isPinned !== undefined) {
    payload.isPinned = updates.isPinned;
  }
  try {
    await updateDoc(doc(db, 'notices', noticeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotice(noticeId: string): Promise<void> {
  const path = `notices/${noticeId}`;
  try {
    await deleteDoc(doc(db, 'notices', noticeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Worker Live GPS Locations (30-minute periodic tracking & check-in/out) ---

export async function upsertWorkerLocation(params: {
  worker: Worker;
  gps: GpsFix;
  activeSiteId?: string;
  activeSiteName?: string;
  isWorking: boolean;
  source: WorkerLocationSource;
  dateKey?: string;
}): Promise<void> {
  const workerId = params.worker.id;
  const path = `workerLocations/${workerId}`;
  const safeSiteId = (params.activeSiteId ?? '').trim().slice(0, 128);
  const validSiteId = /^[a-zA-Z0-9_-]*$/.test(safeSiteId) ? safeSiteId : '';
  const safeSiteName = (params.activeSiteName ?? '')
    .trim()
    .slice(0, SCHEMA_LIMITS.siteName.max);
  const safeAccuracy = Math.min(
    10000,
    Math.max(0, Math.round(params.gps.accuracyMeters || 0))
  );
  const dateKey = params.dateKey ?? getLocalDateKey();

  const commonFields = {
    workerName: params.worker.name.slice(0, SCHEMA_LIMITS.workerName.max),
    teamId: params.worker.teamId,
    teamName: params.worker.teamName.slice(0, SCHEMA_LIMITS.teamName.max),
    latitude: Number(params.gps.lat.toFixed(6)),
    longitude: Number(params.gps.lng.toFixed(6)),
    accuracyMeters: safeAccuracy,
    activeSiteId: validSiteId,
    activeSiteName: safeSiteName,
    isWorking: params.isWorking,
    dateKey,
    source: params.source,
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = doc(db, 'workerLocations', workerId);
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      await updateDoc(docRef, commonFields);
    } else {
      await setDoc(docRef, {
        workerId,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAllWorkerLocations(
  onData: (locations: WorkerLocation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'workerLocations';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: WorkerLocation[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<WorkerLocation, 'id'>),
      }));
      list.sort((a, b) => {
        const timeA = a.updatedAt ? a.updatedAt.toMillis() : 0;
        const timeB = b.updatedAt ? b.updatedAt.toMillis() : 0;
        return timeB - timeA;
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
