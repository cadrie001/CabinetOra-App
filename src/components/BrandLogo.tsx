import React, { useState } from 'react';

export interface BrandLogoProps {
  variant?: 'full' | 'compact' | 'icon';
  tone?: 'auto' | 'light' | 'dark';
  className?: string;
  showTagline?: boolean;
}

/**
 * Official CABINETORA Brand Identity Component.
 * Attempts to render the supplied transparent PNG at `/cabinetora-logo.png`
 * with strict aspect-ratio preservation (`object-contain`, transparent background).
 * If no raster file is present at that path, renders a crisp transparent SVG lockup
 * matching the official CABINETORA brand colours (#082D5B Navy, #0756A5 Blue, #F36C0B Orange).
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'compact',
  tone = 'auto',
  className = '',
  showTagline = false,
}) => {
  const [pngMissing, setPngMissing] = useState(false);

  const heightClass =
    variant === 'full'
      ? 'h-16 sm:h-20'
      : variant === 'icon'
        ? 'h-8 w-8'
        : 'h-9 sm:h-10';

  const wordmarkColor =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
        ? 'text-[#082D5B]'
        : 'text-[#082D5B] dark:text-white';

  const subtextColor =
    tone === 'dark'
      ? 'text-slate-300'
      : tone === 'light'
        ? 'text-[#64748B]'
        : 'text-[#64748B] dark:text-slate-400';

  const iconSizeClass =
    variant === 'full'
      ? 'w-14 h-14 sm:w-16 sm:h-16'
      : variant === 'icon'
        ? 'w-8 h-8'
        : 'w-9 h-9';

  return (
    <div
      className={`inline-flex ${
        variant === 'full' ? 'flex-col items-center text-center gap-3' : 'items-center gap-2.5'
      } select-none bg-transparent ${className}`}
    >
      {!pngMissing ? (
        <img
          src={variant === 'icon' ? '/cabinetora-icon.png' : '/cabinetora-logo.png'}
          alt="CABINETORA — Cabinet Design & Manufacturing Software"
          referrerPolicy="no-referrer"
          onError={() => setPngMissing(true)}
          className={`${heightClass} w-auto max-w-full object-contain bg-transparent shrink-0`}
        />
      ) : (
        <>
          {/* Simplified Isometric Cabinet Brand Symbol (transparent background) */}
          <svg
            viewBox="0 0 64 64"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className={`${iconSizeClass} shrink-0`}
          >
            {/* Outer isometric carcass frame */}
            <path
              d="M32 6L56 18V46L32 58L8 46V18L32 6Z"
              fill="#082D5B"
              stroke="#0756A5"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {/* Top worktop facet */}
            <path
              d="M32 6L56 18L32 30L8 18L32 6Z"
              fill="#0756A5"
            />
            {/* Right front cabinet doors */}
            <path
              d="M32 30L56 18V46L32 58V30Z"
              fill="#082D5B"
            />
            {/* Precision orange accent division & door reveal */}
            <path
              d="M32 30V58"
              stroke="#F36C0B"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <path
              d="M8 18L32 30L56 18"
              stroke="#F36C0B"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {/* Drawer / cabinet shelf line on left */}
            <path
              d="M12 29L28 37"
              stroke="#FFFFFF"
              strokeOpacity="0.85"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M12 38L28 46"
              stroke="#FFFFFF"
              strokeOpacity="0.55"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Door handle accent on right */}
            <path
              d="M38 35V46"
              stroke="#F36C0B"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>

          {variant !== 'icon' && (
            <div className={variant === 'full' ? 'flex flex-col items-center' : 'min-w-0'}>
              <span
                className={`font-display font-extrabold tracking-wider whitespace-nowrap ${
                  variant === 'full' ? 'text-2xl sm:text-3xl' : 'text-base sm:text-lg'
                } ${wordmarkColor}`}
              >
                CABINET<span className="text-[#F36C0B]">ORA</span>
              </span>
              {showTagline && (
                <span className={`text-[11px] font-medium tracking-[0.14em] uppercase mt-1 ${subtextColor}`}>
                  DESIGN • CALCULATE • MANUFACTURE
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
