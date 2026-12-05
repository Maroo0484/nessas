import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';

interface ComboInputProps {
  value: string;
  onChange: (next: string) => void;
  options: string[];
  placeholder?: string;
  ariaLabel?: string;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
  variant?: 'cell' | 'field';
}

interface MenuPos {
  top: number;
  left: number;
  width: number;
}

/**
 * Hybrid input supporting both direct free-text entry and tapping a dropdown option.
 * Uses a document.body portal so dropdown menus never clip inside scrollable tables or modals.
 */
export function ComboInput({
  value,
  onChange,
  options,
  placeholder,
  ariaLabel,
  maxLength = 80,
  disabled = false,
  className = '',
  variant = 'cell',
}: ComboInputProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const updatePosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 136);
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);
    const estimatedHeight = Math.min(options.length * 40 + 12, 224);
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estimatedHeight && rect.top > estimatedHeight
        ? rect.top - estimatedHeight - 4
        : rect.bottom + 4;

    setMenuPos({
      top: Math.max(8, top),
      left: Math.min(rect.left, maxLeft),
      width: menuWidth,
    });
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  const handleSelect = (opt: string) => {
    onChange(opt);
    setOpen(false);
  };

  const inputClasses =
    variant === 'field'
      ? 'w-full min-h-[44px] pl-3 pr-10 py-2 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:border-timber-600 disabled:bg-slate-50 disabled:text-slate-500'
      : 'w-full min-h-[38px] pl-2 pr-6 py-1.5 text-xs sm:text-sm text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:bg-timber-50/40 disabled:bg-slate-50 disabled:text-slate-500';

  const buttonClasses =
    variant === 'field'
      ? 'absolute right-0 top-0 bottom-0 w-10 flex items-center justify-center text-slate-400 hover:text-slate-700 border-l border-slate-200 rounded-r-xl'
      : 'absolute right-0 top-0 bottom-0 w-6 flex items-center justify-center text-slate-400 hover:text-slate-700';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <input
        type="text"
        value={value}
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        className={inputClasses}
      />
      {!disabled && options.length > 0 && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${ariaLabel || '항목'} 드롭박스 열기`}
          onClick={() => setOpen((prev) => !prev)}
          className={buttonClasses}
        >
          <ChevronDown
            className={`${variant === 'field' ? 'w-4 h-4' : 'w-3.5 h-3.5'} transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      )}

      {open &&
        menuPos &&
        options.length > 0 &&
        createPortal(
          <ul
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
            }}
            className="z-[80] max-h-52 overflow-y-auto bg-white border border-slate-300 rounded-lg shadow-xl py-1"
          >
            {options.map((opt) => (
              <li key={opt}>
                <button
                  type="button"
                  onClick={() => handleSelect(opt)}
                  className={`w-full text-left px-3 py-2 text-xs sm:text-sm hover:bg-timber-50 transition-colors ${
                    value === opt
                      ? 'bg-timber-50/70 font-semibold text-timber-800'
                      : 'text-slate-800'
                  }`}
                >
                  {opt}
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </div>
  );
}
