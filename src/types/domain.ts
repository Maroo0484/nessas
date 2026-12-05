import type { Timestamp } from 'firebase/firestore';

export type AppMode = 'worker' | 'admin';

export type SiteStatus = 'active' | 'scheduled' | 'completed';

export type WorkerStatus = 'active' | 'inactive';

export type AttendanceStatus = 'checked_in' | 'checked_out';

export type WorkReportStatus = 'pending_manager' | 'manager_signed';

export interface AdminAccount {
  id: string;
  email: string;
  name: string;
  createdAt: Timestamp | null;
}

export interface Team {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Site {
  id: string;
  name: string;
  constructorName?: string;
  apartmentName?: string;
  address: string;
  memo: string;
  status: SiteStatus;
  latitude?: number | null;
  longitude?: number | null;
  allowedRadiusMeters?: number;
  dailyRate?: number | null;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Worker {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string;
  teamId: string;
  teamName: string;
  status: WorkerStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AttendanceRecord {
  id: string;
  workerId: string;
  workerName: string;
  teamId: string;
  teamName: string;
  siteId: string;
  siteName: string;
  dateKey: string;
  status: AttendanceStatus;
  allowedRadiusMeters: number;
  checkInAt: Timestamp | null;
  checkInLat: number;
  checkInLng: number;
  checkInDistanceMeters: number;
  checkInAccuracyMeters: number;
  checkOutAt: Timestamp | null;
  checkOutLat: number | null;
  checkOutLng: number | null;
  checkOutDistanceMeters: number | null;
  checkOutAccuracyMeters: number | null;
  createdByAdmin?: boolean;
  checkOutByAdmin?: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SiteDailyRoster {
  id: string;
  siteId: string;
  dateKey: string;
  workerId: string;
  workerName: string;
  teamName: string;
  createdAt: Timestamp | null;
}

export interface WorkDropdownOptions {
  locations: string[];
  causes: string[];
  defectContents: string[];
  repairMethods: string[];
  units: string[];
  quantities: string[];
}

export const DEFAULT_WORK_DROPDOWN_OPTIONS: WorkDropdownOptions = {
  locations: ['거실', '안방', '작은방1', '작은방2', '주방', '복도', '드레스룸', '현관'],
  causes: ['시공하자', '자재불량', '찍힘/충격', '습기/누수', '수축/팽창', '생활스크래치', '기타'],
  defectContents: [
    '마루 찍힘',
    '마루 긁힘',
    '마루 들뜸',
    '마루 벌어짐',
    '마루 변색',
    '단차 발생',
    '소음/삐걱거림',
    '걸레받이 탈락',
  ],
  repairMethods: [
    '부분 교체',
    '전체 교체',
    '퍼티/색맞춤 보수',
    '재접착',
    '샌딩/코팅',
    '실리콘 마감',
    '걸레받이 재시공',
  ],
  units: ['장', '개소', '㎡', 'EA', 'BOX', '식', 'm'],
  quantities: ['1', '2', '3', '4', '5', '10'],
};

export interface WorkReportItem {
  seq: number;
  location: string;
  cause: string;
  defectContent: string;
  repairMethod: string;
  unit: string;
  quantity: string;
  note: string;
}

export const MAX_DOCUMENT_PHOTOS = 30;

export interface WorkReport {
  id: string;
  siteId: string;
  siteName: string;
  workDate: string;
  dong: string;
  ho: string;
  completedCount?: number;
  items: WorkReportItem[];
  photoCount?: number;
  workerNames: string;
  createdByWorkerId: string;
  createdByWorkerName: string;
  teamId: string;
  teamName: string;
  residentName?: string;
  residentSignature: string;
  residentSignedAt: Timestamp | null;
  managerName: string;
  managerSignature: string;
  managerSignedAt: Timestamp | null;
  status: WorkReportStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface WorkReportPhoto {
  id: string;
  reportId: string;
  siteId: string;
  seq: number;
  caption: string;
  dataUrl: string;
  createdAt: Timestamp | null;
}

export interface WorkOrderPhoto {
  id: string;
  orderId: string;
  siteId: string;
  seq: number;
  caption: string;
  dataUrl: string;
  createdAt: Timestamp | null;
}

export interface WorkOrder {
  id: string;
  siteId: string;
  siteName: string;
  workDate: string;
  dong: string;
  ho: string;
  items: WorkReportItem[];
  remarks: string;
  photoCount: number;
  workerNames: string;
  createdByWorkerId: string;
  createdByWorkerName: string;
  teamId: string;
  teamName: string;
  managerName?: string;
  managerSignature?: string;
  managerSignedAt?: Timestamp | null;
  status?: WorkReportStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  isActive: boolean;
  showPopup: boolean;
  isPinned: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type WorkerLocationSource = 'auto_30m' | 'check_in' | 'check_out' | 'manual';

export interface WorkerLocation {
  id: string;
  workerId: string;
  workerName: string;
  teamId: string;
  teamName: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  activeSiteId: string;
  activeSiteName: string;
  isWorking: boolean;
  dateKey: string;
  source: WorkerLocationSource;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyMeters: number;
  capturedAt: number;
}

export type WorkerScreen =
  | 'auth'
  | 'site-select'
  | 'site-menu'
  | 'attendance'
  | 'work-progress'
  | 'unit-check';

export type AdminSection =
  | 'sites'
  | 'worker-locations'
  | 'work-reports'
  | 'work-orders'
  | 'attendance'
  | 'notices'
  | 'dropdowns'
  | 'teams'
  | 'workers';

export const SITE_STATUS_LABEL: Record<SiteStatus, string> = {
  active: '진행중',
  scheduled: '예정',
  completed: '완료',
};

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  checked_in: '출근중',
  checked_out: '퇴근완료',
};

export const WORK_REPORT_STATUS_LABEL: Record<WorkReportStatus, string> = {
  pending_manager: '현장담당자 서명대기',
  manager_signed: '완료확인 서명완료',
};

export const WORKER_LOCATION_SOURCE_LABEL: Record<WorkerLocationSource, string> = {
  auto_30m: '1시간 자동확인',
  check_in: '출근 인증',
  check_out: '퇴근 인증',
  manual: '수동 갱신',
};
