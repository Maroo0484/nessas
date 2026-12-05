import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Team, Worker } from '../../types/domain';
import { createTeam, deleteTeam, updateTeam } from '../../lib/firestoreService';
import { SCHEMA_LIMITS, validateTeamInput } from '../../lib/validation';

interface AdminTeamsPanelProps {
  teams: Team[];
  workers: Worker[];
  loading: boolean;
  adminUid: string;
}

export function AdminTeamsPanel({
  teams,
  workers,
  loading,
  adminUid,
}: AdminTeamsPanelProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const workerCountByTeam = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of workers) {
      map.set(w.teamId, (map.get(w.teamId) ?? 0) + 1);
    }
    return map;
  }, [workers]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }, [teams, search]);

  const openCreateModal = () => {
    setEditingTeam(null);
    setName('');
    setDescription('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (team: Team) => {
    setEditingTeam(team);
    setName(team.name);
    setDescription(team.description);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const error = validateTeamInput(name, description);
    if (error) {
      setFormError(error);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingTeam) {
        await updateTeam(editingTeam.id, { name, description });
      } else {
        await createTeam({ name, description, adminUid });
      }
      setModalOpen(false);
    } catch {
      setFormError('저장 중 오류가 발생했습니다. 권한 및 네트워크 상태를 확인해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (team: Team) => {
    setBusyId(team.id);
    try {
      await updateTeam(team.id, { isActive: !team.isActive });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (teamId: string) => {
    setBusyId(teamId);
    try {
      await deleteTeam(teamId);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="소속팀명 또는 담당 구역 검색..."
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
          />
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[42px] px-4 py-2 rounded-lg bg-timber-700 hover:bg-timber-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          소속팀 등록
        </button>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : teams.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900">
                등록된 소속팀이 없습니다
              </h3>
              <p className="text-sm text-slate-500">
                소속팀을 등록하면 작업자 회원가입 화면의 소속팀 선택 목록에 바로 반영됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              첫 소속팀 등록하기
            </button>
          </div>
        ) : filteredTeams.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            검색어와 일치하는 소속팀이 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">소속팀명</th>
                  <th className="py-3 px-4">담당 구역 / 메모</th>
                  <th className="py-3 px-4 text-right">소속 인원</th>
                  <th className="py-3 px-4">가입 선택 상태</th>
                  <th className="py-3 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredTeams.map((team) => {
                  const count = workerCountByTeam.get(team.id) ?? 0;
                  const isBusy = busyId === team.id;

                  return (
                    <tr
                      key={team.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {team.name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 max-w-md truncate">
                        {team.description || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {count}명
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleActive(team)}
                          className={`text-xs font-semibold underline-offset-4 hover:underline disabled:opacity-50 ${
                            team.isActive ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {team.isActive ? '활성 (노출중)' : '비활성 (숨김)'}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === team.id ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-xs text-red-700 font-medium">
                              삭제할까요?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(team.id)}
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
                              onClick={() => openEditModal(team)}
                              aria-label={`${team.name} 수정`}
                              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(team.id)}
                              aria-label={`${team.name} 삭제`}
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
        )}
      </div>

      {/* Create / Edit Team Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2
                id="team-modal-title"
                className="text-lg font-bold text-slate-900"
              >
                {editingTeam ? '소속팀 수정' : '새 소속팀 등록'}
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
              <div className="space-y-1.5">
                <label
                  htmlFor="team-name-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  소속팀명
                </label>
                <input
                  id="team-name-input"
                  type="text"
                  autoFocus
                  maxLength={SCHEMA_LIMITS.teamName.max}
                  placeholder="예: 강남 1팀, 경기 남부 보수팀"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="team-desc-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  담당 구역 / 메모 (선택)
                </label>
                <input
                  id="team-desc-input"
                  type="text"
                  maxLength={SCHEMA_LIMITS.teamDescription.max}
                  placeholder="예: 서초·강남권 아파트 보수 전담"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-timber-600/20 focus:border-timber-600"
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
                  {editingTeam ? '수정 저장' : '등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
