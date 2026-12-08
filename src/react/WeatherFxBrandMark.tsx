// SPDX-License-Identifier: AGPL-3.0-only

import { useId } from 'react';
import {
  WFX_BRAND_ADDENDUM,
  WFX_BRAND_NAME,
  type BrandIconSize,
} from '../core/brandMark';
import { useIsDark } from './useIsDark';

export interface WeatherFxBrandMarkProps {
  /** Icon detail tier: 'sm' (20px), 'md' (40px), or 'lg' (88px). Default: 'md'. */
  size?: BrandIconSize | undefined;
  /** Pixel width/height override; inherits tier default when omitted. */
  px?: number | undefined;
  /** Render the "Weather-FX" + "by Falcon Technix" lockup beside the emblem. Default: false. */
  showWordmark?: boolean | undefined;
  /** Color theme override. Default: 'auto'. */
  theme?: 'dark' | 'light' | 'auto' | undefined;
  className?: string | undefined;
}

export function WeatherFxBrandMark({
  size = 'md',
  px,
  showWordmark = false,
  theme = 'auto',
  className = '',
}: WeatherFxBrandMarkProps) {
  const autoDark = useIsDark();
  const resolvedDark = theme === 'auto' ? autoDark : theme === 'dark';
  const uid = useId().replace(/:/g, '');

  const sky = resolvedDark ? '#38bdf8' : '#0284c7';
  const ice = resolvedDark ? '#bae6fd' : '#0369a1';
  const gold = resolvedDark ? '#fbbf24' : '#d97706';
  const rim = resolvedDark ? 'rgba(186,230,253,0.26)' : 'rgba(15,23,42,0.22)';
  const surfaceBg = resolvedDark ? '#0b131e' : '#f8fafc';
  const titleColor = resolvedDark ? '#f8fafc' : '#0f172a';
  const subColor = resolvedDark ? '#94a3b8' : '#475569';

  const dim = px ?? (size === 'sm' ? 20 : size === 'md' ? 40 : 88);

  const renderIcon = () => {
    if (size === 'sm') {
      return (
        <svg
          width={dim}
          height={dim}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          style={{ flexShrink: 0, display: 'block' }}
        >
          <path d="M4.5 15.5A8 8 0 0 1 18.2 7.2" stroke={ice} strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M5 13.5L13.2 6.2L19.8 8.4L12.6 11.4L17.4 13.2L8.4 17.5Z"
            fill={sky}
            fillOpacity="0.92"
          />
          <path
            d="M18.2 13.6C18.2 13.6 20.5 16.4 20.5 17.9A2.3 2.3 0 1 1 15.9 17.9C15.9 16.4 18.2 13.6 18.2 13.6Z"
            fill={gold}
          />
        </svg>
      );
    }

    if (size === 'md') {
      const gradId = `wfx-md-${uid}`;
      return (
        <svg
          width={dim}
          height={dim}
          viewBox="0 0 48 48"
          fill="none"
          aria-hidden="true"
          style={{ flexShrink: 0, display: 'block' }}
        >
          <defs>
            <linearGradient id={gradId} x1="8" y1="12" x2="39" y2="34" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={ice} />
              <stop offset="55%" stopColor={sky} />
              <stop offset="100%" stopColor={gold} />
            </linearGradient>
          </defs>
          <circle cx="24" cy="24" r="20.5" fill={surfaceBg} stroke={rim} strokeWidth="1.4" />
          <path
            d="M9.5 30A15.5 15.5 0 1 1 38.5 30"
            stroke={ice}
            strokeOpacity="0.65"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M24 6.5V9.5M12.5 11.5L14.5 13.5M35.5 11.5L33.5 13.5M7.5 23.5H10.5M40.5 23.5H37.5"
            stroke={gold}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path d="M10.5 27.5L26 12L38 15.5L25 22L34.5 25L19 33L10.5 27.5Z" fill={`url(#${gradId})`} />
          <path
            d="M13 28.5L23.5 23L19.5 31.2"
            stroke={surfaceBg}
            strokeOpacity="0.7"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M35.5 27.5C35.5 27.5 39 31.5 39 33.7A3.5 3.5 0 1 1 32 33.7C32 31.5 35.5 27.5 35.5 27.5Z"
            fill={gold}
          />
          <polygon
            points="12,13.5 14.2,14.8 14.2,17.2 12,18.5 9.8,17.2 9.8,14.8"
            stroke={ice}
            strokeWidth="1.15"
            fill={sky}
            fillOpacity="0.22"
          />
        </svg>
      );
    }

    const glowId = `wfx-lg-glow-${uid}`;
    const wingId = `wfx-lg-wing-${uid}`;
    return (
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 96 96"
        fill="none"
        aria-hidden="true"
        style={{ flexShrink: 0, display: 'block' }}
      >
        <defs>
          <radialGradient id={glowId} cx="48" cy="44" r="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={sky} stopOpacity="0.22" />
            <stop offset="70%" stopColor={surfaceBg} stopOpacity="0.96" />
            <stop offset="100%" stopColor={surfaceBg} />
          </radialGradient>
          <linearGradient id={wingId} x1="18" y1="26" x2="78" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={ice} />
            <stop offset="50%" stopColor={sky} />
            <stop offset="100%" stopColor={gold} />
          </linearGradient>
        </defs>
        <circle cx="48" cy="48" r="45.5" fill={`url(#${glowId})`} stroke={rim} strokeWidth="1.5" />
        <circle cx="48" cy="48" r="37" stroke={sky} strokeOpacity="0.28" strokeWidth="1" strokeDasharray="3 3" />
        {Array.from({ length: 24 }, (_, i) => {
          const rad = ((i * 15 - 90) * Math.PI) / 180;
          const major = i % 3 === 0;
          const r1 = major ? 39 : 41;
          const r2 = 44.5;
          return (
            <line
              key={i}
              x1={(48 + Math.cos(rad) * r1).toFixed(1)}
              y1={(48 + Math.sin(rad) * r1).toFixed(1)}
              x2={(48 + Math.cos(rad) * r2).toFixed(1)}
              y2={(48 + Math.sin(rad) * r2).toFixed(1)}
              stroke={major ? gold : ice}
              strokeOpacity={major ? 0.88 : 0.42}
              strokeWidth={major ? 1.6 : 1}
              strokeLinecap="round"
            />
          );
        })}
        <path
          d="M22 65.5C27.5 60 32.5 70.5 38 65.5C43.5 60.5 48.5 70.5 54 65.5C59.5 60.5 64.5 70 70 65.5"
          stroke={sky}
          strokeOpacity="0.72"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M26 70.5C32 67 37 74.5 43 70.5C49 66.5 54 74 60 70.5C64.5 67.8 68.5 71.5 72 69.5"
          stroke={ice}
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <path
          d="M21 53.5L51.5 24L75.5 30.5L51.5 41.5L70 46.5L47.5 54.5L60.5 57.5L36.5 62L21 53.5Z"
          fill={`url(#${wingId})`}
        />
        <path
          d="M25.5 54L47 42.5M31 57.5L48 49.5M48 48L59.5 34.5"
          stroke={surfaceBg}
          strokeOpacity="0.65"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="48" cy="48" r="3" fill={surfaceBg} stroke={gold} strokeWidth="1.5" />
        <path d="M48 48L62 32" stroke={gold} strokeWidth="1.8" strokeLinecap="round" />
        <polygon
          points="24,25 27.5,27 27.5,31 24,33 20.5,31 20.5,27"
          stroke={ice}
          strokeWidth="1.3"
          fill={sky}
          fillOpacity="0.22"
        />
        <path
          d="M72 52.5C72 52.5 76.5 58 76.5 61A4.5 4.5 0 1 1 67.5 61C67.5 58 72 52.5 72 52.5Z"
          fill={gold}
          fillOpacity="0.95"
        />
      </svg>
    );
  };

  if (!showWordmark) {
    return className ? <span className={className} style={{ display: 'inline-flex' }}>{renderIcon()}</span> : renderIcon();
  }

  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: size === 'sm' ? 7 : size === 'md' ? 10 : 14,
      }}
    >
      {renderIcon()}
      <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
        <span
          style={{
            fontWeight: 800,
            letterSpacing: '-0.02em',
            fontSize: size === 'sm' ? 12 : size === 'md' ? 15 : 22,
            color: titleColor,
          }}
        >
          {WFX_BRAND_NAME}
        </span>
        <span
          style={{
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            fontSize: size === 'sm' ? 8.5 : size === 'md' ? 9.5 : 11.5,
            color: subColor,
          }}
        >
          {WFX_BRAND_ADDENDUM}
        </span>
      </span>
    </span>
  );
}
