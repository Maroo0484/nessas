import type { SiteStatus } from '../types/domain';
import { DEFAULT_ALLOWED_RADIUS_METERS } from './geo';

// Verbatim constants synced with firebase-blueprint.json
export const SCHEMA_LIMITS = {
  id: { min: 1, max: 128, pattern: /^[a-zA-Z0-9_-]+$/ },
  teamName: { min: 1, max: 60 },
  teamDescription: { min: 0, max: 200 },
  siteName: { min: 1, max: 100 },
  siteConstructorName: { min: 0, max: 60 },
  siteApartmentName: { min: 0, max: 100 },
  siteAddress: { min: 0, max: 200 },
  siteMemo: { min: 0, max: 300 },
  siteRadius: { min: 50, max: 5000 },
  siteDailyRate: { min: 0, max: 100000000 },
  workerName: { min: 1, max: 40 },
  workerPhone: { min: 9, max: 20, pattern: /^[0-9-]+$/ },
  workerPhoneNormalized: { min: 9, max: 12, pattern: /^[0-9]{9,12}$/ },
} as const;

export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, SCHEMA_LIMITS.workerPhoneNormalized.max);
}

export function formatPhoneNumber(raw: string): string {
  const digits = normalizePhone(raw);
  if (digits.length <= 3) return digits;
  if (digits.startsWith('02')) {
    if (digits.length <= 5) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    if (digits.length <= 9) {
      return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    }
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}`;
  }
  if (digits.length <= 7) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  if (digits.length <= 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
}

export function normalizeWorkerName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, SCHEMA_LIMITS.workerName.max);
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates deterministic 64-character SHA-256 hex ID from worker's normalized name + phone digits.
 */
export async function computeWorkerCredentialId(
  name: string,
  phoneRaw: string
): Promise<string> {
  const cleanName = normalizeWorkerName(name).toLowerCase();
  const cleanPhone = normalizePhone(phoneRaw);
  return sha256Hex(`${cleanName}|${cleanPhone}`);
}

/**
 * Generates deterministic 60-character attendance ID (`att_<56-hex>`) for (workerId, siteId, dateKey).
 * Matches Firestore rule isValidAttendanceId (`^att_[a-f0-9]{56}$`).
 */
export async function computeAttendanceRecordId(
  workerId: string,
  siteId: string,
  dateKey: string
): Promise<string> {
  const fullHash = await sha256Hex(`${workerId}|${siteId}|${dateKey}`);
  return `att_${fullHash.slice(0, 56)}`;
}

export function generateSafeDocId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

export function validateTeamInput(name: string, description: string): string | null {
  const cleanName = name.trim();
  if (cleanName.length < SCHEMA_LIMITS.teamName.min) {
    return '소속팀 이름을 입력해 주세요.';
  }
  if (cleanName.length > SCHEMA_LIMITS.teamName.max) {
    return `소속팀 이름은 ${SCHEMA_LIMITS.teamName.max}자 이내로 입력해 주세요.`;
  }
  if (description.trim().length > SCHEMA_LIMITS.teamDescription.max) {
    return `설명은 ${SCHEMA_LIMITS.teamDescription.max}자 이내로 입력해 주세요.`;
  }
  return null;
}

export interface ParsedSiteCoords {
  latitude: number | null;
  longitude: number | null;
  allowedRadiusMeters: number;
  error: string | null;
}

export function parseAndValidateSiteCoords(
  latInput: string,
  lngInput: string,
  radiusInput: string
): ParsedSiteCoords {
  const latTrim = latInput.trim();
  const lngTrim = lngInput.trim();
  const radiusTrim = radiusInput.trim();

  let radius = DEFAULT_ALLOWED_RADIUS_METERS;
  if (radiusTrim !== '') {
    const parsedRadius = Number(radiusTrim);
    if (
      !Number.isFinite(parsedRadius) ||
      parsedRadius < SCHEMA_LIMITS.siteRadius.min ||
      parsedRadius > SCHEMA_LIMITS.siteRadius.max
    ) {
      return {
        latitude: null,
        longitude: null,
        allowedRadiusMeters: DEFAULT_ALLOWED_RADIUS_METERS,
        error: `허용 반경은 ${SCHEMA_LIMITS.siteRadius.min}m ~ ${SCHEMA_LIMITS.siteRadius.max}m 사이 숫자로 입력해 주세요.`,
      };
    }
    radius = Math.round(parsedRadius);
  }

  if (latTrim === '' && lngTrim === '') {
    return {
      latitude: null,
      longitude: null,
      allowedRadiusMeters: radius,
      error: null,
    };
  }

  if (latTrim === '' || lngTrim === '') {
    return {
      latitude: null,
      longitude: null,
      allowedRadiusMeters: radius,
      error: '위도와 경도는 둘 다 입력하거나 둘 다 비워 두어야 합니다.',
    };
  }

  const lat = Number(latTrim);
  const lng = Number(lngTrim);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return {
      latitude: null,
      longitude: null,
      allowedRadiusMeters: radius,
      error: '위도는 -90 ~ 90 범위의 올바른 숫자로 입력해 주세요. (예: 37.5048)',
    };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return {
      latitude: null,
      longitude: null,
      allowedRadiusMeters: radius,
      error: '경도는 -180 ~ 180 범위의 올바른 숫자로 입력해 주세요. (예: 127.0049)',
    };
  }

  return {
    latitude: Number(lat.toFixed(6)),
    longitude: Number(lng.toFixed(6)),
    allowedRadiusMeters: radius,
    error: null,
  };
}

export function parseAndValidateDailyRate(rawInput: string): {
  dailyRate: number | null;
  error: string | null;
} {
  const cleaned = rawInput.replace(/[,\s원₩]/g, '').trim();
  if (cleaned === '') {
    return { dailyRate: null, error: null };
  }
  if (!/^\d+$/.test(cleaned)) {
    return {
      dailyRate: null,
      error: '일일단가는 0 이상의 숫자(원)로 입력해 주세요. (예: 250000)',
    };
  }
  const value = Number(cleaned);
  if (
    !Number.isFinite(value) ||
    value < SCHEMA_LIMITS.siteDailyRate.min ||
    value > SCHEMA_LIMITS.siteDailyRate.max
  ) {
    return {
      dailyRate: null,
      error: '일일단가는 0원 ~ 1억원 사이 숫자로 입력해 주세요.',
    };
  }
  return { dailyRate: Math.round(value), error: null };
}

export function formatKrw(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '—';
  }
  return `${Math.round(amount).toLocaleString('ko-KR')}원`;
}

export function validateSiteInput(
  name: string,
  address: string,
  memo: string,
  status: SiteStatus,
  constructorName = '',
  apartmentName = ''
): string | null {
  const cleanName = name.trim();
  if (cleanName.length < SCHEMA_LIMITS.siteName.min) {
    return '현장명을 입력해 주세요.';
  }
  if (cleanName.length > SCHEMA_LIMITS.siteName.max) {
    return `현장명은 ${SCHEMA_LIMITS.siteName.max}자 이내로 입력해 주세요.`;
  }
  if (constructorName.trim().length > SCHEMA_LIMITS.siteConstructorName.max) {
    return `건설사명은 ${SCHEMA_LIMITS.siteConstructorName.max}자 이내로 입력해 주세요.`;
  }
  if (apartmentName.trim().length > SCHEMA_LIMITS.siteApartmentName.max) {
    return `아파트명은 ${SCHEMA_LIMITS.siteApartmentName.max}자 이내로 입력해 주세요.`;
  }
  if (address.trim().length > SCHEMA_LIMITS.siteAddress.max) {
    return `주소는 ${SCHEMA_LIMITS.siteAddress.max}자 이내로 입력해 주세요.`;
  }
  if (memo.trim().length > SCHEMA_LIMITS.siteMemo.max) {
    return `메모는 ${SCHEMA_LIMITS.siteMemo.max}자 이내로 입력해 주세요.`;
  }
  if (!['active', 'scheduled', 'completed'].includes(status)) {
    return '올바른 현장 상태를 선택해 주세요.';
  }
  return null;
}

export function validateWorkerAuthInput(name: string, phone: string): string | null {
  const cleanName = normalizeWorkerName(name);
  const digits = normalizePhone(phone);
  if (cleanName.length < SCHEMA_LIMITS.workerName.min) {
    return '이름을 입력해 주세요.';
  }
  if (cleanName.length > SCHEMA_LIMITS.workerName.max) {
    return `이름은 ${SCHEMA_LIMITS.workerName.max}자 이내로 입력해 주세요.`;
  }
  if (!SCHEMA_LIMITS.workerPhoneNormalized.pattern.test(digits)) {
    return '전화번호는 숫자 9~12자리로 정확히 입력해 주세요.';
  }
  return null;
}

export function sanitizeDropdownList(items: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of items) {
    const val = raw.trim().slice(0, 60);
    if (!val || seen.has(val)) continue;
    seen.add(val);
    cleaned.push(val);
    if (cleaned.length >= 80) break;
  }
  return cleaned;
}

export function sanitizeWorkReportItems(
  items: Array<{
    location: string;
    cause: string;
    defectContent: string;
    repairMethod: string;
    unit: string;
    quantity: string;
    note: string;
  }>
) {
  const nonEmpty = items
    .map((item) => ({
      location: item.location.trim().slice(0, 60),
      cause: item.cause.trim().slice(0, 60),
      defectContent: item.defectContent.trim().slice(0, 100),
      repairMethod: item.repairMethod.trim().slice(0, 80),
      unit: item.unit.trim().slice(0, 30),
      quantity: item.quantity.trim().slice(0, 30),
      note: item.note.trim().slice(0, 120),
    }))
    .filter(
      (item) =>
        item.location ||
        item.cause ||
        item.defectContent ||
        item.repairMethod ||
        item.unit ||
        item.quantity ||
        item.note
    )
    .slice(0, 20);

  return nonEmpty.map((item, idx) => ({
    seq: idx + 1,
    ...item,
  }));
}

export function formatKoreanDateLabel(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[0]}년 ${Number(parts[1])}월 ${Number(parts[2])}일`;
}

/**
 * Ensures building/unit values explicitly include '동' or '호' suffix
 * (e.g. '101' -> '101동', '1204' -> '1204호', '101동' -> '101동').
 */
export function formatUnitPart(value: string, suffix: '동' | '호'): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.endsWith(suffix)) return trimmed;
  if (suffix === '호' && trimmed.endsWith('호수')) {
    return `${trimmed.slice(0, -1)}`;
  }
  return `${trimmed}${suffix}`;
}

/**
 * Formats dong and ho together with explicit '동'/'호' suffixes (e.g. '101동 1204호').
 */
export function formatDongHo(dong: string, ho: string): string {
  const parts = [formatUnitPart(dong, '동'), formatUnitPart(ho, '호')].filter(
    Boolean
  );
  return parts.length > 0 ? parts.join(' ') : '—';
}

/**
 * Computes 1-based chronological work sequence numbers grouped by (siteId, workDate).
 */
export function computeDocumentSequenceMap(
  docs: Array<{
    id: string;
    siteId: string;
    workDate: string;
    createdAt?: { toMillis: () => number } | null;
  }>
): Map<string, number> {
  const groups = new Map<
    string,
    Array<{ id: string; createdMs: number }>
  >();

  for (const doc of docs) {
    const key = `${doc.siteId}|${doc.workDate}`;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push({
      id: doc.id,
      createdMs: doc.createdAt ? doc.createdAt.toMillis() : 0,
    });
  }

  const seqMap = new Map<string, number>();
  for (const list of groups.values()) {
    list.sort((a, b) => {
      if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
      return a.id.localeCompare(b.id);
    });
    list.forEach((item, idx) => {
      seqMap.set(item.id, idx + 1);
    });
  }

  return seqMap;
}

/**
 * Formats official corporate document number as:
 * `현장명-YYYYMMDD-01`
 */
export function formatDocumentNumber(
  siteName: string,
  workDate: string,
  sequence?: number
): string {
  const cleanSite = siteName.trim() || '현장';
  const compactDate = workDate.replace(/-/g, '').trim() || '00000000';
  const seqStr = String(sequence && sequence > 0 ? sequence : 1).padStart(2, '0');
  return `${cleanSite}-${compactDate}-${seqStr}`;
}

