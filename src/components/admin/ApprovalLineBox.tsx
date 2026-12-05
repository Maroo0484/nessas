import React, { useState } from 'react';
import { Plus, RotateCcw, Settings2, X } from 'lucide-react';

export const MAX_APPROVAL_ROLES = 8;
export const DEFAULT_APPROVAL_ROLES: string[] = ['담당', '팀장', '부장', '대표이사'];
const STORAGE_KEY_ROLES = 'ness_approval_line_roles_v1';
const STORAGE_KEY_ENABLED = 'ness_approval_line_enabled_v1';

export function loadSavedApprovalRoles(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ROLES);
    if (!raw) return [...DEFAULT_APPROVAL_ROLES];
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length >= 1 &&
      parsed.length <= MAX_APPROVAL_ROLES &&
      parsed.every((v) => typeof v === 'string' && v.trim().length > 0)
    ) {
      return parsed.map((v) => v.trim());
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_APPROVAL_ROLES];
}

export function saveApprovalRoles(roles: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_ROLES, JSON.stringify(roles));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedApprovalEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ENABLED);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function saveApprovalEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY_ENABLED, String(enabled));
  } catch {
    // ignore storage errors
  }
}

interface ApprovalLineBoxProps {
  roles: string[];
  compact?: boolean;
}

/**
 * Standard Korean corporate document approval stamp box (결재란)
 * Used in report screen previews, window.print(), and PDF export.
 */
export function ApprovalLineBox({ roles, compact = false }: ApprovalLineBoxProps) {
  const safeRoles = roles.length > 0 ? roles : DEFAULT_APPROVAL_ROLES;
  const isDense = compact || safeRoles.length >= 6;
  const isMedium = !isDense && safeRoles.length === 5;

  const colWidthClass = isDense
    ? 'w-[50px] sm:w-[56px]'
    : isMedium
      ? 'w-[58px] sm:w-[62px]'
      : 'w-[64px] sm:w-[70px]';

  const boxHeightClass = isDense ? 'h-11' : 'h-12 sm:h-[52px]';

  return (
    <table
      aria-label="결재란"
      className="border-collapse border border-[#142952] bg-white shrink-0"
    >
      <tbody>
        <tr>
          <th
            rowSpan={2}
            className={`border-r border-[#142952] bg-[#F3F6FB] text-[#142952] font-bold text-center align-middle leading-tight select-none ${
              isDense ? 'w-6 text-[10px] px-0.5' : 'w-6.5 text-[11px] px-1'
            }`}
          >
            <div>결</div>
            <div className="mt-1">재</div>
          </th>
          {safeRoles.map((role, idx) => (
            <th
              key={`role-head-${idx}`}
              className={`border-b border-slate-400 border-r last:border-r-0 border-slate-300 bg-[#F3F6FB] text-[#142952] font-bold text-center whitespace-nowrap ${colWidthClass} ${
                isDense ? 'py-1 px-0.5 text-[10px]' : 'py-1 px-1 text-[11px]'
              }`}
            >
              {role}
            </th>
          ))}
        </tr>
        <tr>
          {safeRoles.map((_, idx) => (
            <td
              key={`role-sign-${idx}`}
              className={`border-r last:border-r-0 border-slate-300 bg-white ${boxHeightClass} ${colWidthClass}`}
            />
          ))}
        </tr>
      </tbody>
    </table>
  );
}

interface ApprovalLineToolbarProps {
  showApprovalLine: boolean;
  onToggleShow: (show: boolean) => void;
  roles: string[];
  onChangeRoles: (roles: string[]) => void;
}

/**
 * Toolbar controls to toggle 결재라인 표기/미표기 and optionally edit role labels.
 */
export function ApprovalLineToolbar({
  showApprovalLine,
  onToggleShow,
  roles,
  onChangeRoles,
}: ApprovalLineToolbarProps) {
  const [editingRoles, setEditingRoles] = useState(false);

  const handleRoleChange = (idx: number, value: string) => {
    const next = [...roles];
    next[idx] = value;
    onChangeRoles(next);
  };

  const handleAddRole = () => {
    if (roles.length >= MAX_APPROVAL_ROLES) return;
    onChangeRoles([...roles, '결재']);
  };

  const handleRemoveRole = (idx: number) => {
    if (roles.length <= 1) return;
    onChangeRoles(roles.filter((_, i) => i !== idx));
  };

  const handleResetRoles = () => {
    onChangeRoles([...DEFAULT_APPROVAL_ROLES]);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-600 whitespace-nowrap">
          결재라인
        </span>
        <div
          role="group"
          aria-label="결재라인 표기 여부"
          className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
        >
          <button
            type="button"
            onClick={() => onToggleShow(true)}
            className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
              showApprovalLine
                ? 'bg-white text-[#142952] shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            표기
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleShow(false);
              setEditingRoles(false);
            }}
            className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
              !showApprovalLine
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            미표기
          </button>
        </div>

        {showApprovalLine && (
          <button
            type="button"
            onClick={() => setEditingRoles((v) => !v)}
            className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
              editingRoles
                ? 'border-[#142952] bg-[#EEF3FA] text-[#142952]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            직급 편집
          </button>
        )}
      </div>

      {showApprovalLine && editingRoles && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <span className="text-[11px] font-medium text-slate-500 mr-1">
            결재 칸 ({roles.length}/{MAX_APPROVAL_ROLES}):
          </span>
          {roles.map((role, idx) => (
            <div
              key={`edit-role-${idx}`}
              className="inline-flex items-center rounded-md border border-slate-300 bg-white overflow-hidden focus-within:border-[#142952]"
            >
              <input
                type="text"
                aria-label={`결재 직급 ${idx + 1}`}
                value={role}
                maxLength={8}
                onChange={(e) => handleRoleChange(idx, e.target.value)}
                placeholder="직급"
                className="w-18 px-2 py-1 text-xs font-medium text-slate-800 text-center focus:outline-none"
              />
              {roles.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRemoveRole(idx)}
                  aria-label={`${role || '직급'} 칸 삭제`}
                  className="px-1.5 py-1 text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}

          {roles.length < MAX_APPROVAL_ROLES && (
            <button
              type="button"
              onClick={handleAddRole}
              className="min-h-[28px] px-2 py-1 rounded-md border border-dashed border-slate-300 hover:border-[#142952] text-[11px] font-semibold text-slate-600 hover:text-[#142952] inline-flex items-center gap-0.5 transition-colors"
            >
              <Plus className="w-3 h-3" />
              칸 추가
            </button>
          )}

          <button
            type="button"
            onClick={handleResetRoles}
            className="min-h-[28px] px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 inline-flex items-center gap-1 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            기본값
          </button>
        </div>
      )}
    </div>
  );
}
