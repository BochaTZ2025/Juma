import React, { useId } from 'react';

/**
 * Shared Winpari brand wordmark & mark — matches the exact SVG geometry
 * and emerald (#10e682 -> #00d97e) + obsidian/white palette from the splash screen.
 */
export const WinpariWordmark: React.FC<{
  className?: string;
  pariColor?: string;
  title?: string;
}> = ({ className = 'h-7 w-auto', pariColor = '#ffffff', title = 'Winpari' }) => {
  const gradId = `wp-green-${useId().replace(/:/g, '')}`;
  return (
    <svg
      className={`block ${className}`}
      viewBox="0 0 296 90"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="140" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10e682" />
          <stop offset="100%" stopColor="#00d97e" />
        </linearGradient>
      </defs>
      <g transform="translate(8, 13)">
        <path
          d="M2 6 L18 56 L30 22"
          stroke={`url(#${gradId})`}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M9.5 6 L22 44 L34 10"
          stroke={`url(#${gradId})`}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <polygon points="34,6 45,6 28,58 17,58" fill={`url(#${gradId})`} />
        <polygon points="48,6 59,6 42,58 31,58" fill={`url(#${gradId})`} />
        <polygon points="24,6 32,6 38,24 30,24" fill={`url(#${gradId})`} />
      </g>
      <text
        x="63"
        y="69"
        fill={`url(#${gradId})`}
        fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif"
        fontSize="68"
        fontWeight="900"
        letterSpacing="-3.5"
      >
        in
      </text>
      <text
        x="121"
        y="69"
        fill={pariColor}
        fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif"
        fontSize="68"
        fontWeight="800"
        letterSpacing="-2.8"
      >
        pari
      </text>
    </svg>
  );
};

export const WinpariIconMark: React.FC<{ className?: string }> = ({ className = 'h-9 w-9' }) => {
  const gradId = `wp-mark-${useId().replace(/:/g, '')}`;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl border border-[#10e682]/30 bg-[#0b0c0d] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" fill="none" className="h-[72%] w-[72%]">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#10e682" />
            <stop offset="100%" stopColor="#00d97e" />
          </linearGradient>
        </defs>
        <path
          d="M4 9 L20 55 L31 24"
          stroke={`url(#${gradId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M11 9 L23 44 L34 12"
          stroke={`url(#${gradId})`}
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polygon points="34,9 44,9 29,56 19,56" fill={`url(#${gradId})`} />
        <polygon points="47,9 57,9 42,56 32,56" fill={`url(#${gradId})`} />
        <polygon points="25,9 32,9 38,25 30,25" fill={`url(#${gradId})`} />
      </svg>
    </span>
  );
};
