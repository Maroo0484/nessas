import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SITE_STATUS_LABEL,
  type AttendanceRecord,
  type Site,
  type SiteStatus,
} from '../../types/domain';
import {
  batchCreateSites,
  createSite,
  deleteSite,
  updateSite,
} from '../../lib/firestoreService';
import {
  DEFAULT_ALLOWED_RADIUS_METERS,
  getLocalDateKey,
  getSiteAllowedRadius,
  hasSiteCoordinates,
} from '../../lib/geo';
import {
  formatKrw,
  parseAndValidateDailyRate,
  parseAndValidateSiteCoords,
  SCHEMA_LIMITS,
  validateSiteInput,
} from '../../lib/validation';
import { SiteLocationPicker } from '../maps/SiteLocationPicker';

interface AdminSitesPanelProps {
  sites: Site[];
  attendance?: AttendanceRecord[];
  loading: boolean;
  adminUid: string;
}

type AdminSiteFilter = 'all' | SiteStatus;

function formatDate(ts: Site['createdAt']): string {
  if (!ts) return '방금 전';
  const d = ts.toDate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AdminSitesPanel({
  sites,
  attendance = [],
  loading,
  adminUid,
}: AdminSitesPanelProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdminSiteFilter>('all');
  const [onlyMissingCoords, setOnlyMissingCoords] = useState(false);
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);

  // Single create/edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<Site | null>(null);
  const [name, setName] = useState('');
  const [constructorName, setConstructorName] = useState('');
  const [apartmentName, setApartmentName] = useState('');
  const [address, setAddress] = useState('');
  const [memo, setMemo] = useState('');
  const [status, setStatus] = useState<SiteStatus>('active');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [radiusInput, setRadiusInput] = useState(String(DEFAULT_ALLOWED_RADIUS_METERS));
  const [dailyRateInput, setDailyRateInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk import modal state (up to 100 sites)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const coordCount = useMemo(
    () => sites.filter((s) => hasSiteCoordinates(s)).length,
    [sites]
  );

  const todayKey = getLocalDateKey();
  const todayAttendanceSummaryBySite = useMemo(() => {
    const map: Record<string, { total: number; checkedIn: number; checkedOut: number }> = {};
    for (const rec of attendance) {
      if (rec.dateKey !== todayKey) continue;
      if (!map[rec.siteId]) {
        map[rec.siteId] = { total: 0, checkedIn: 0, checkedOut: 0 };
      }
      map[rec.siteId].total += 1;
      if (rec.status === 'checked_out') {
        map[rec.siteId].checkedOut += 1;
      } else {
        map[rec.siteId].checkedIn += 1;
      }
    }
    return map;
  }, [attendance, todayKey]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      if (filter !== 'all' && s.status !== filter) return false;
      if (onlyMissingCoords && hasSiteCoordinates(s)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.constructorName ?? '').toLowerCase().includes(q) ||
        (s.apartmentName ?? '').toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q) ||
        s.memo.toLowerCase().includes(q)
      );
    });
  }, [sites, search, filter, onlyMissingCoords]);

  const totalPages = Math.max(1, Math.ceil(filteredSites.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedSites = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSites.slice(start, start + pageSize);
  }, [filteredSites, safePage, pageSize]);

  const parsedPreviewLat =
    latInput.trim() !== '' && Number.isFinite(Number(latInput))
      ? Number(latInput)
      : null;
  const parsedPreviewLng =
    lngInput.trim() !== '' && Number.isFinite(Number(lngInput))
      ? Number(lngInput)
      : null;
  const parsedPreviewRadius =
    radiusInput.trim() !== '' && Number.isFinite(Number(radiusInput))
      ? Math.max(50, Math.min(5000, Math.round(Number(radiusInput))))
      : DEFAULT_ALLOWED_RADIUS_METERS;

  const openCreateModal = () => {
    setEditingSite(null);
    setName('');
    setConstructorName('');
    setApartmentName('');
    setAddress('');
    setMemo('');
    setStatus('active');
    setLatInput('');
    setLngInput('');
    setRadiusInput(String(DEFAULT_ALLOWED_RADIUS_METERS));
    setDailyRateInput('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (site: Site) => {
    setEditingSite(site);
    setName(site.name);
    setConstructorName(site.constructorName ?? '');
    setApartmentName(site.apartmentName ?? '');
    setAddress(site.address);
    setMemo(site.memo);
    setStatus(site.status);
    setLatInput(
      typeof site.latitude === 'number' ? String(site.latitude) : ''
    );
    setLngInput(
      typeof site.longitude === 'number' ? String(site.longitude) : ''
    );
    setRadiusInput(String(getSiteAllowedRadius(site)));
    setDailyRateInput(
      typeof site.dailyRate === 'number'
        ? site.dailyRate.toLocaleString('ko-KR')
        : ''
    );
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseError = validateSiteInput(
      name,
      address,
      memo,
      status,
      constructorName,
      apartmentName
    );
    if (baseError) {
      setFormError(baseError);
      return;
    }

    const coords = parseAndValidateSiteCoords(latInput, lngInput, radiusInput);
    if (coords.error) {
      setFormError(coords.error);
      return;
    }

    const rate = parseAndValidateDailyRate(dailyRateInput);
    if (rate.error) {
      setFormError(rate.error);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingSite) {
        await updateSite(editingSite.id, {
          name,
          constructorName,
          apartmentName,
          address,
          memo,
          status,
          latitude: coords.latitude,
          longitude: coords.longitude,
          allowedRadiusMeters: coords.allowedRadiusMeters,
          dailyRate: rate.dailyRate,
        });
      } else {
        await createSite({
          name,
          constructorName,
          apartmentName,
          address,
          memo,
          status,
          latitude: coords.latitude,
          longitude: coords.longitude,
          allowedRadiusMeters: coords.allowedRadiusMeters,
          dailyRate: rate.dailyRate,
          adminUid,
        });
      }
      setModalOpen(false);
    } catch {
      setFormError('현장 저장 중 오류가 발생했습니다. 입력값과 권한을 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulkError(null);

    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      setBulkError('등록할 현장 데이터를 한 줄 이상 입력해 주세요.');
      return;
    }
    if (lines.length > 100) {
      setBulkError('한 번에 최대 100개 현장까지 일괄 등록할 수 있습니다.');
      return;
    }

    const parsedItems: Array<{
      name: string;
      constructorName: string;
      apartmentName: string;
      address: string;
      memo: string;
      status: SiteStatus;
      latitude: number | null;
      longitude: number | null;
      allowedRadiusMeters: number;
      dailyRate: number | null;
    }> = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const cols = (line.includes('\t') ? line.split('\t') : line.split(',')).map(
        (c) => c.trim()
      );

      // Skip optional header row
      if (i === 0 && (cols[0] === '현장명' || cols[0].toLowerCase() === 'name')) {
        continue;
      }

      const siteName = cols[0] || '';
      const siteConstructor = cols[1] || '';
      const siteApartment = cols[2] || '';
      const siteAddress = cols[3] || '';
      const siteLat = cols[4] || '';
      const siteLng = cols[5] || '';
      const siteRadius = cols[6] || String(DEFAULT_ALLOWED_RADIUS_METERS);
      const siteRateRaw = cols[7] || '';
      const siteMemo = cols[8] || '';

      const baseErr = validateSiteInput(
        siteName,
        siteAddress,
        siteMemo,
        'active',
        siteConstructor,
        siteApartment
      );
      if (baseErr) {
        setBulkError(`${i + 1}번째 줄 오류: ${baseErr}`);
        return;
      }

      const coords = parseAndValidateSiteCoords(siteLat, siteLng, siteRadius);
      if (coords.error) {
        setBulkError(`${i + 1}번째 줄 좌표 오류: ${coords.error}`);
        return;
      }

      const rate = parseAndValidateDailyRate(siteRateRaw);
      if (rate.error) {
        setBulkError(`${i + 1}번째 줄 일일단가 오류: ${rate.error}`);
        return;
      }

      parsedItems.push({
        name: siteName,
        constructorName: siteConstructor,
        apartmentName: siteApartment,
        address: siteAddress,
        memo: siteMemo,
        status: 'active',
        latitude: coords.latitude,
        longitude: coords.longitude,
        allowedRadiusMeters: coords.allowedRadiusMeters,
        dailyRate: rate.dailyRate,
      });
    }

    if (parsedItems.length === 0) {
      setBulkError('헤더 외에 등록할 현장 데이터가 없습니다.');
      return;
    }

    setBulkSaving(true);
    try {
      await batchCreateSites(parsedItems, adminUid);
      setBulkText('');
      setBulkOpen(false);
    } catch {
      setBulkError('일괄 등록 중 오류가 발생했습니다. 데이터 형식을 다시 확인해 주세요.');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleStatusChange = async (siteId: string, nextStatus: SiteStatus) => {
    setBusyId(siteId);
    try {
      await updateSite(siteId, { status: nextStatus });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (siteId: string) => {
    setBusyId(siteId);
    try {
      await deleteSite(siteId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center flex-wrap gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="현장명, 건설사, 아파트명, 주소 검색..."
              className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
            {(
              [
                { id: 'all', label: '전체' },
                { id: 'active', label: '진행중' },
                { id: 'scheduled', label: '예정' },
                { id: 'completed', label: '완료' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={onlyMissingCoords}
              onChange={(e) => {
                setOnlyMissingCoords(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300 text-timber-700 focus:ring-timber-600"
            />
            좌표 미등록만 보기
          </label>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setBulkError(null);
              setBulkOpen(true);
            }}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            일괄 등록 (최대 100개)
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-timber-700 hover:bg-timber-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            현장 생성
          </button>
        </div>
      </div>

      {/* Summary Line */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2 tabular-nums">
          <span>등록 현장 {sites.length}개</span>
          <span aria-hidden="true">·</span>
          <span className="text-emerald-700 font-medium">
            GPS 좌표 등록 {coordCount}개
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-amber-700 font-medium">
            미등록 {sites.length - coordCount}개
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span>표시 개수</span>
          <select
            aria-label="페이지당 현장 수"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="border border-slate-200 rounded-md px-2 py-1 bg-white text-xs text-slate-700"
          >
            <option value={20}>20개씩</option>
            <option value={50}>50개씩</option>
            <option value={100}>100개씩</option>
          </select>
        </div>
      </div>

      {/* Sites Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : sites.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                생성된 현장이 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                현장과 GPS 좌표(위도·경도)를 등록하면 작업자가 반경 300m 이내에서 출퇴근을 기록할 수 있습니다.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                첫 현장 생성하기
              </button>
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                엑셀/CSV 일괄 등록
              </button>
            </div>
          </div>
        ) : filteredSites.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            조건에 맞는 현장이 없습니다.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">현장명</th>
                    <th className="py-3 px-4">건설사</th>
                    <th className="py-3 px-4">아파트명</th>
                    <th className="py-3 px-4">주소 / 지역</th>
                    <th className="py-3 px-4 text-right">일일단가</th>
                    <th className="py-3 px-4">GPS 좌표 (위도, 경도)</th>
                    <th className="py-3 px-4 text-right">허용 반경</th>
                    <th className="py-3 px-4">진행 상태</th>
                    <th className="py-3 px-4 text-right">등록일</th>
                    <th className="py-3 px-4 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pagedSites.map((site) => {
                    const isBusy = busyId === site.id;
                    const coordsReady = hasSiteCoordinates(site);
                    const radius = getSiteAllowedRadius(site);
                    const siteToday = todayAttendanceSummaryBySite[site.id] ?? {
                      total: 0,
                      checkedIn: 0,
                      checkedOut: 0,
                    };

                    return (
                      <tr
                        key={site.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <span>{site.name}</span>
                            {site.status === 'active' &&
                              (siteToday.total > 0 ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 tabular-nums">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0"
                                    aria-hidden="true"
                                  />
                                  출역 {siteToday.total}명
                                  {siteToday.checkedIn > 0 && siteToday.checkedOut > 0
                                    ? ` (근무 ${siteToday.checkedIn} · 퇴근 ${siteToday.checkedOut})`
                                    : siteToday.checkedOut === siteToday.total
                                      ? ' (퇴근완료)'
                                      : ''}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0"
                                    aria-hidden="true"
                                  />
                                  미출역
                                </span>
                              ))}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                          {site.constructorName || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 max-w-[180px] truncate">
                          {site.apartmentName || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 max-w-[180px] truncate">
                          {site.address || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-800 whitespace-nowrap">
                          {formatKrw(site.dailyRate)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {coordsReady ? (
                            <span className="font-mono tabular-nums text-xs text-slate-700 inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              {site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditModal(site)}
                              className="text-xs font-semibold text-amber-700 hover:underline underline-offset-4"
                            >
                              좌표 미등록 (입력하기)
                            </button>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {radius}m
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <select
                            aria-label={`${site.name} 상태 변경`}
                            value={site.status}
                            disabled={isBusy}
                            onChange={(e) =>
                              handleStatusChange(site.id, e.target.value as SiteStatus)
                            }
                            className={`text-xs font-semibold bg-transparent border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:border-timber-600 ${
                              site.status === 'active'
                                ? 'text-emerald-700'
                                : site.status === 'scheduled'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            <option value="active">{SITE_STATUS_LABEL.active}</option>
                            <option value="scheduled">{SITE_STATUS_LABEL.scheduled}</option>
                            <option value="completed">{SITE_STATUS_LABEL.completed}</option>
                          </select>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {formatDate(site.createdAt)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === site.id ? (
                            <div className="inline-flex items-center gap-2">
                              <span className="text-xs text-red-700 font-medium">
                                삭제할까요?
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(site.id)}
                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                              >
                                삭제
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 rounded border border-slate-300 text-slate-600 hover:bg-slate-100 text-xs font-medium"
                              >
                                취소
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(site)}
                                aria-label={`${site.name} 수정`}
                                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(site.id)}
                                aria-label={`${site.name} 삭제`}
                                className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span className="tabular-nums">
                  {(safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, filteredSites.length)} / 총{' '}
                  {filteredSites.length}개 현장
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="이전 페이지"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-mono tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="다음 페이지"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Create / Edit Site Modal with Google Maps Picker */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="site-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xl my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2
                id="site-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                {editingSite ? '현장 정보 및 GPS 좌표 수정' : '새 현장 생성'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="site-name-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    현장명
                  </label>
                  <input
                    id="site-name-input"
                    type="text"
                    autoFocus
                    maxLength={SCHEMA_LIMITS.siteName.max}
                    placeholder="예: 래미안 원베일리"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="site-status-select"
                    className="block text-sm font-medium text-slate-700"
                  >
                    진행 상태
                  </label>
                  <select
                    id="site-status-select"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SiteStatus)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  >
                    <option value="active">진행중 (작업자 앱 노출)</option>
                    <option value="scheduled">예정 (작업자 앱 노출)</option>
                    <option value="completed">완료 (작업자 선택 목록 숨김)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="site-constructor-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    건설사
                  </label>
                  <input
                    id="site-constructor-input"
                    type="text"
                    maxLength={SCHEMA_LIMITS.siteConstructorName.max}
                    placeholder="예: 삼성물산, 현대건설, GS건설"
                    value={constructorName}
                    onChange={(e) => setConstructorName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="site-apartment-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    아파트명
                  </label>
                  <input
                    id="site-apartment-input"
                    type="text"
                    maxLength={SCHEMA_LIMITS.siteApartmentName.max}
                    placeholder="예: 래미안 원베일리"
                    value={apartmentName}
                    onChange={(e) => setApartmentName(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="site-address-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    현장 주소
                  </label>
                  <input
                    id="site-address-input"
                    type="text"
                    maxLength={SCHEMA_LIMITS.siteAddress.max}
                    placeholder="예: 서울 서초구 반포대로 275"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="site-daily-rate-input"
                    className="block text-sm font-medium text-slate-700"
                  >
                    일일단가 (원)
                  </label>
                  <div className="relative">
                    <input
                      id="site-daily-rate-input"
                      type="text"
                      inputMode="numeric"
                      placeholder="예: 250,000"
                      value={dailyRateInput}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 9);
                        setDailyRateInput(
                          digits ? Number(digits).toLocaleString('ko-KR') : ''
                        );
                      }}
                      className="w-full min-h-[42px] pl-3.5 pr-9 py-2 rounded-lg border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
                      원
                    </span>
                  </div>
                </div>
              </div>

              {/* Interactive Location Picker (Google Places + Clickable Map + 300m Circle) */}
              <div className="pt-2 border-t border-slate-100 space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  GPS 출퇴근 기준 위치 및 반경 설정
                </p>

                <SiteLocationPicker
                  lat={parsedPreviewLat}
                  lng={parsedPreviewLng}
                  radiusMeters={parsedPreviewRadius}
                  onChangeLocation={(next) => {
                    setLatInput(String(next.lat));
                    setLngInput(String(next.lng));
                    if (next.address) {
                      setAddress(next.address);
                    }
                    if (!name.trim() && next.displayName) {
                      setName(next.displayName);
                    }
                  }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="site-lat-input"
                      className="block text-xs font-medium text-slate-600"
                    >
                      위도 (Latitude)
                    </label>
                    <input
                      id="site-lat-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="37.504821"
                      value={latInput}
                      onChange={(e) => setLatInput(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="site-lng-input"
                      className="block text-xs font-medium text-slate-600"
                    >
                      경도 (Longitude)
                    </label>
                    <input
                      id="site-lng-input"
                      type="text"
                      inputMode="decimal"
                      placeholder="127.004912"
                      value={lngInput}
                      onChange={(e) => setLngInput(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="site-radius-input"
                      className="block text-xs font-medium text-slate-600"
                    >
                      허용 반경 (m)
                    </label>
                    <input
                      id="site-radius-input"
                      type="number"
                      min={SCHEMA_LIMITS.siteRadius.min}
                      max={SCHEMA_LIMITS.siteRadius.max}
                      step={10}
                      value={radiusInput}
                      onChange={(e) => setRadiusInput(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 font-mono tabular-nums text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-timber-600"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="site-memo-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  현장 메모 (선택)
                </label>
                <textarea
                  id="site-memo-input"
                  rows={2}
                  maxLength={SCHEMA_LIMITS.siteMemo.max}
                  placeholder="예: 입주 전 원목마루 찍힘·긁힘 하자 보수"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600 resize-none"
                />
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-timber-700 hover:bg-timber-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingSite ? '수정 저장' : '현장 생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Site Registration Modal (Excel / CSV Paste up to 100 sites) */}
      {bulkOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-site-title"
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h2
                id="bulk-site-title"
                className="text-lg font-bold text-slate-900"
              >
                현장 일괄 등록 (엑셀 / CSV 붙여넣기)
              </h2>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                aria-label="닫기"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 space-y-1 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <p className="font-semibold text-slate-800">
                입력 형식 (한 줄에 1개 현장, 쉼표 또는 엑셀 탭 구분 · 최대 100개)
              </p>
              <p className="font-mono text-slate-600">
                현장명, 건설사, 아파트명, 주소, 위도, 경도, 허용반경(m), 일일단가(원), 메모
              </p>
              <p className="text-slate-500">
                예시: 반포 현장, 삼성물산, 래미안 원베일리, 서울 서초구 반포동, 37.5065, 126.9994, 300, 250000, 원목마루 보수
              </p>
            </div>

            <form onSubmit={handleBulkImport} className="space-y-4">
              <textarea
                rows={9}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'반포 현장, 삼성물산, 래미안 원베일리, 서울 서초구 반포동, 37.5065, 126.9994, 300, 250000, 1차 보수\n송파 현장, 현대산업개발, 헬리오시티 2단지, 서울 송파구 가락동, 37.4979, 127.1086, 300, 280000, 입주 전 점검'}
                className="w-full p-3.5 rounded-xl border border-slate-300 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
              />

              {bulkError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{bulkError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-timber-700 hover:bg-timber-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2"
                >
                  {bulkSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  일괄 등록 실행
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
