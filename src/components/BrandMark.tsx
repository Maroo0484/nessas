import React from 'react';

export const COMPANY_NAME = '(주)네스에프엔씨';
export const COMPANY_LOGO_SRC = '/assets/aistudio/ness___01057c3d.png';

interface BrandMarkProps {
  /** Render style: 'light' for white headers/sidebars, 'overlay' for dark image banners */
  variant?: 'light' | 'overlay';
  /** Visual size preset */
  size?: 'sm' | 'md' | 'lg';
  /** Optional role/context label shown beside or under company name */
  subtitle?: string;
  /** Hide Korean text label on very narrow screens when space is tight */
  compactNameOnMobile?: boolean;
}

const LOGO_BOX_CLASS: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'h-7 w-[74px]',
  md: 'h-8 w-[84px]',
  lg: 'h-10 w-[108px]',
};

export function BrandMark({
  variant = 'light',
  size = 'md',
  subtitle,
  compactNameOnMobile = false,
}: BrandMarkProps) {
  const logoFrameClass =
    variant === 'overlay'
      ? 'bg-white/95 rounded-lg px-2 py-1 shadow-xs ring-1 ring-black/5'
      : 'bg-white rounded-md';

  const nameColorClass = variant === 'overlay' ? 'text-white' : 'text-slate-900';
  const subColorClass = variant === 'overlay' ? 'text-slate-200' : 'text-slate-500';

  return (
    <div className="inline-flex items-center gap-2.5 min-w-0 shrink-0">
      <div className={`shrink-0 flex items-center justify-center ${logoFrameClass}`}>
        <div className={`${LOGO_BOX_CLASS[size]} overflow-hidden shrink-0`}>
          <img
            src={COMPANY_LOGO_SRC}
            alt={`${COMPANY_NAME} 로고`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center select-none"
          />
        </div>
      </div>

      <div
        className={`min-w-0 leading-tight ${
          compactNameOnMobile ? 'hidden sm:block' : 'block'
        }`}
      >
        <div
          className={`font-bold tracking-tight whitespace-nowrap ${
            size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-lg' : 'text-base'
          } ${nameColorClass}`}
        >
          {COMPANY_NAME}
        </div>
        {subtitle && (
          <div className={`text-[11px] font-medium tracking-tight whitespace-nowrap ${subColorClass}`}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
