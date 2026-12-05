import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import {
  DEFAULT_WORK_DROPDOWN_OPTIONS,
  type WorkDropdownOptions,
} from '../../types/domain';
import { saveWorkDropdowns } from '../../lib/firestoreService';

interface AdminDropdownsPanelProps {
  options: WorkDropdownOptions;
  adminUid: string;
}

type CategoryKey = keyof WorkDropdownOptions;

const CATEGORY_META: Array<{
  key: CategoryKey;
  label: string;
  placeholder: string;
  helper: string;
}> = [
  {
    key: 'locations',
    label: '위치',
    placeholder: '예: 거실, 안방, 주방 (쉼표로 여러 개 추가 가능)',
    helper: '완료 확인서 "위치" 칸 드롭박스 선택지',
  },
  {
    key: 'causes',
    label: '원인',
    placeholder: '예: 시공하자, 자재불량, 습기/누수',
    helper: '완료 확인서 "원인" 칸 드롭박스 선택지',
  },
  {
    key: 'defectContents',
    label: '하자내용',
    placeholder: '예: 마루 찍힘, 마루 들뜸, 벌어짐',
    helper: '완료 확인서 "하자내용" 칸 드롭박스 선택지',
  },
  {
    key: 'repairMethods',
    label: '보수방법',
    placeholder: '예: 부분 교체, 퍼티/색맞춤 보수, 재접착',
    helper: '완료 확인서 "보수방법" 칸 드롭박스 선택지',
  },
  {
    key: 'units',
    label: '단위',
    placeholder: '예: 장, 개소, ㎡, BOX, 식',
    helper: '완료 확인서 "단위" 칸 드롭박스 선택지',
  },
  {
    key: 'quantities',
    label: '수량',
    placeholder: '예: 1, 2, 3, 5, 10',
    helper: '완료 확인서 "수량" 칸 드롭박스 선택지',
  },
];

export function AdminDropdownsPanel({
  options,
  adminUid,
}: AdminDropdownsPanelProps) {
  const [draft, setDraft] = useState<WorkDropdownOptions>(options);
  const [inputs, setInputs] = useState<Record<CategoryKey, string>>({
    locations: '',
    causes: '',
    defectContents: '',
    repairMethods: '',
    units: '',
    quantities: '',
  });
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(options);
    }
  }, [options, dirty]);

  const handleAddItems = (key: CategoryKey) => {
    const raw = inputs[key].trim();
    if (!raw) return;

    const pieces = raw
      .split(',')
      .map((s) => s.trim().slice(0, 60))
      .filter(Boolean);

    if (pieces.length === 0) return;

    setDraft((prev) => {
      const nextList = [...prev[key]];
      for (const piece of pieces) {
        if (!nextList.includes(piece) && nextList.length < 80) {
          nextList.push(piece);
        }
      }
      return { ...prev, [key]: nextList };
    });
    setInputs((prev) => ({ ...prev, [key]: '' }));
    setDirty(true);
    setFeedback(null);
  };

  const handleRemoveItem = (key: CategoryKey, value: string) => {
    setDraft((prev) => ({
      ...prev,
      [key]: prev[key].filter((item) => item !== value),
    }));
    setDirty(true);
    setFeedback(null);
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_WORK_DROPDOWN_OPTIONS);
    setDirty(true);
    setFeedback(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await saveWorkDropdowns(draft, adminUid);
      setDirty(false);
      setFeedback({
        type: 'success',
        text: '드롭박스 선택 항목이 저장되었습니다. 작업자 화면에 즉시 반영됩니다.',
      });
    } catch {
      setFeedback({
        type: 'error',
        text: '항목 저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-slate-900">
            완료 확인서 입력 드롭박스 설정
          </p>
          <p className="text-xs text-slate-500">
            작업자가 완료 확인서 작성 시 직접 입력하거나 드롭박스에서 빠르게 고를 수 있는 항목을 관리합니다.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            기본값 불러오기
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-timber-700 hover:bg-timber-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            변경사항 저장
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 6 Category Editors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {CATEGORY_META.map((cat) => {
          const items = draft[cat.key];
          return (
            <section
              key={cat.key}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {cat.label}
                  </h3>
                  <p className="text-xs text-slate-500">{cat.helper}</p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {items.length} / 80
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={inputs[cat.key]}
                  placeholder={cat.placeholder}
                  aria-label={`${cat.label} 항목 추가`}
                  onChange={(e) =>
                    setInputs((prev) => ({ ...prev, [cat.key]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddItems(cat.key);
                    }
                  }}
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-timber-600"
                />
                <button
                  type="button"
                  onClick={() => handleAddItems(cat.key)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  추가
                </button>
              </div>

              {items.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">
                  등록된 항목이 없습니다. 위 입력창에서 항목을 추가해 주세요.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {items.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(cat.key, item)}
                        aria-label={`${cat.label}에서 ${item} 삭제`}
                        className="p-0.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
