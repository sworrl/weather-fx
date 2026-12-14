// SPDX-License-Identifier: AGPL-3.0-only

import { detectAttributionDarkMode, registerFtAttribution } from './attributionRegistry';
import { DEFAULT_FLEET_PULSE_URL } from './fleetPulse';

export const WFX_BRAND_NAME = 'Weather-FX';
export const WFX_VERSION = '1.16.2';
export const WFX_BRAND_ADDENDUM = 'by Falcon Technix';
export const WFX_BRAND_FULL = 'Weather-FX by Falcon Technix';
export const WFX_BRAND_URL = 'https://falcontechnix.com/#weather-fx';
export const WFX_REPO_URL = 'https://github.com/sworrl/weather-fx';
export const WFX_LICENSE_SPDX = 'AGPL-3.0-only';

export type BrandIconSize = 'sm' | 'md' | 'lg';

export interface BrandIconOptions {
  theme?: 'dark' | 'light' | undefined;
  className?: string | undefined;
}

export function getBrandIconDimensions(size: BrandIconSize): { viewBox: string; px: number } {
  switch (size) {
    case 'sm':
      return { viewBox: '0 0 24 24', px: 20 };
    case 'md':
      return { viewBox: '0 0 48 48', px: 40 };
    case 'lg':
      return { viewBox: '0 0 96 96', px: 88 };
  }
}

/**
 * Bespoke three-tier vector icon set with progressive complexity per view size:
 * - sm (24x24): crisp 16-24px geometric falcon wing + barometric arc + dew point
 * - md (48x48): sculpted wing crest + graduated barometer ring + ice/water facets
 * - lg (96x96): full instrument dial with compass ticks, FFT wave arc, needle, dew & hex nodes
 */
export function getBrandIconSvg(
  size: BrandIconSize,
  options: BrandIconOptions = {},
): string {
  const isLight = options.theme === 'light';
  const clsAttr = options.className ? ` class="${options.className.replace(/"/g, '')}"` : '';
  const sky = isLight ? '#0284c7' : '#38bdf8';
  const ice = isLight ? '#0369a1' : '#bae6fd';
  const gold = isLight ? '#d97706' : '#fbbf24';
  const rim = isLight ? 'rgba(15,23,42,0.22)' : 'rgba(186,230,253,0.26)';
  const surfaceBg = isLight ? '#f8fafc' : '#0b131e';

  if (size === 'sm') {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"${clsAttr}>` +
      `<path d="M4.5 15.5A8 8 0 0 1 18.2 7.2" stroke="${ice}" stroke-width="1.8" stroke-linecap="round"/>` +
      `<path d="M5 13.5L13.2 6.2L19.8 8.4L12.6 11.4L17.4 13.2L8.4 17.5Z" fill="${sky}" fill-opacity="0.92"/>` +
      `<path d="M18.2 13.6C18.2 13.6 20.5 16.4 20.5 17.9A2.3 2.3 0 1 1 15.9 17.9C15.9 16.4 18.2 13.6 18.2 13.6Z" fill="${gold}"/>` +
      `</svg>`
    );
  }

  if (size === 'md') {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="40" height="40" fill="none" aria-hidden="true"${clsAttr}>` +
      `<defs>` +
      `<linearGradient id="wfxMdWing" x1="8" y1="12" x2="39" y2="34" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0%" stop-color="${ice}"/>` +
      `<stop offset="55%" stop-color="${sky}"/>` +
      `<stop offset="100%" stop-color="${gold}"/>` +
      `</linearGradient>` +
      `</defs>` +
      `<circle cx="24" cy="24" r="20.5" fill="${surfaceBg}" stroke="${rim}" stroke-width="1.4"/>` +
      `<path d="M9.5 30A15.5 15.5 0 1 1 38.5 30" stroke="${ice}" stroke-opacity="0.65" stroke-width="1.6" stroke-linecap="round"/>` +
      `<path d="M24 6.5V9.5M12.5 11.5L14.5 13.5M35.5 11.5L33.5 13.5M7.5 23.5H10.5M40.5 23.5H37.5" stroke="${gold}" stroke-width="1.4" stroke-linecap="round"/>` +
      `<path d="M10.5 27.5L26 12L38 15.5L25 22L34.5 25L19 33L10.5 27.5Z" fill="url(#wfxMdWing)"/>` +
      `<path d="M13 28.5L23.5 23L19.5 31.2" stroke="${surfaceBg}" stroke-opacity="0.7" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M35.5 27.5C35.5 27.5 39 31.5 39 33.7A3.5 3.5 0 1 1 32 33.7C32 31.5 35.5 27.5 35.5 27.5Z" fill="${gold}"/>` +
      `<polygon points="12,13.5 14.2,14.8 14.2,17.2 12,18.5 9.8,17.2 9.8,14.8" stroke="${ice}" stroke-width="1.15" fill="${sky}" fill-opacity="0.22"/>` +
      `</svg>`
    );
  }

  // lg (96x96): Full Falcon Technix atmospheric instrument crest
  const ticks: string[] = [];
  for (let i = 0; i < 24; i++) {
    const rad = ((i * 15 - 90) * Math.PI) / 180;
    const major = i % 3 === 0;
    const r1 = major ? 39 : 41;
    const r2 = 44.5;
    const x1 = (48 + Math.cos(rad) * r1).toFixed(1);
    const y1 = (48 + Math.sin(rad) * r1).toFixed(1);
    const x2 = (48 + Math.cos(rad) * r2).toFixed(1);
    const y2 = (48 + Math.sin(rad) * r2).toFixed(1);
    ticks.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${major ? gold : ice}" stroke-opacity="${major ? '0.88' : '0.42'}" stroke-width="${major ? '1.6' : '1'}" stroke-linecap="round"/>`,
    );
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="88" height="88" fill="none" aria-hidden="true"${clsAttr}>` +
    `<defs>` +
    `<radialGradient id="wfxLgGlow" cx="48" cy="44" r="44" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0%" stop-color="${sky}" stop-opacity="0.22"/>` +
    `<stop offset="70%" stop-color="${surfaceBg}" stop-opacity="0.96"/>` +
    `<stop offset="100%" stop-color="${surfaceBg}"/>` +
    `</radialGradient>` +
    `<linearGradient id="wfxLgWing" x1="18" y1="26" x2="78" y2="62" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0%" stop-color="${ice}"/>` +
    `<stop offset="50%" stop-color="${sky}"/>` +
    `<stop offset="100%" stop-color="${gold}"/>` +
    `</linearGradient>` +
    `</defs>` +
    `<circle cx="48" cy="48" r="45.5" fill="url(#wfxLgGlow)" stroke="${rim}" stroke-width="1.5"/>` +
    `<circle cx="48" cy="48" r="37" stroke="${sky}" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="3 3"/>` +
    ticks.join('') +
    `<path d="M22 65.5C27.5 60 32.5 70.5 38 65.5C43.5 60.5 48.5 70.5 54 65.5C59.5 60.5 64.5 70 70 65.5" stroke="${sky}" stroke-opacity="0.72" stroke-width="1.7" stroke-linecap="round"/>` +
    `<path d="M26 70.5C32 67 37 74.5 43 70.5C49 66.5 54 74 60 70.5C64.5 67.8 68.5 71.5 72 69.5" stroke="${ice}" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/>` +
    `<path d="M21 53.5L51.5 24L75.5 30.5L51.5 41.5L70 46.5L47.5 54.5L60.5 57.5L36.5 62L21 53.5Z" fill="url(#wfxLgWing)"/>` +
    `<path d="M25.5 54L47 42.5M31 57.5L48 49.5M48 48L59.5 34.5" stroke="${surfaceBg}" stroke-opacity="0.65" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="48" cy="48" r="3" fill="${surfaceBg}" stroke="${gold}" stroke-width="1.5"/>` +
    `<path d="M48 48L62 32" stroke="${gold}" stroke-width="1.8" stroke-linecap="round"/>` +
    `<polygon points="24,25 27.5,27 27.5,31 24,33 20.5,31 20.5,27" stroke="${ice}" stroke-width="1.3" fill="${sky}" fill-opacity="0.22"/>` +
    `<path d="M72 52.5C72 52.5 76.5 58 76.5 61A4.5 4.5 0 1 1 67.5 61C67.5 58 72 52.5 72 52.5Z" fill="${gold}" fill-opacity="0.95"/>` +
    `</svg>`
  );
}

function fnv1aHex8(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).toUpperCase().padStart(8, '0');
}

/**
 * Computes the deterministic signature segment for a Falcon Technix commercial key.
 * Keys follow: `WFX-FT-<HOSTTAG>-<SERIAL4>-<SIG8>`
 */
export function computeCommercialLicenseSignature(
  hostTag: string,
  serial4: string,
): string {
  const payload = `WFX-COMMERCIAL|${hostTag.toUpperCase()}|${serial4.toUpperCase()}|FALCON-TECHNIX-2026`;
  const a = fnv1aHex8(payload);
  const b = fnv1aHex8(`${a}:${payload}:AGPL-DUAL`);
  return `${a.slice(0, 4)}${b.slice(4, 8)}`;
}

/**
 * Verifies a Falcon Technix commercial dual-license override key.
 * Returns `false` for missing, placeholder, or malformed tokens so standard AGPL builds
 * retain mandatory footer attribution.
 */
export function verifyCommercialLicenseKey(
  key?: string | null,
  hostname?: string | null,
): boolean {
  if (!key) return false;
  const trimmed = key.trim().toUpperCase();
  const match = /^WFX-FT-([A-Z0-9*]{2,24})-([A-Z0-9]{4})-([A-F0-9]{8})$/.exec(trimmed);
  if (!match) return false;
  const [, hostTag, serial4, sig] = match;
  if (!hostTag || !serial4 || !sig) return false;

  const expected = computeCommercialLicenseSignature(hostTag, serial4);
  if (sig !== expected) return false;

  if (hostTag === '*') return true;
  if (!hostname) return true;
  const cleanHost = hostname.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleanHost.includes(hostTag) || hostTag === 'FALCONTECHNIX';
}

export interface WeatherFxAttributionOptions {
  commercialLicenseKey?: string | undefined;
  isDark?: boolean | undefined;
  pulseUrl?: string | undefined;
  disablePulse?: boolean | undefined;
}

export interface AttributionHandle {
  updateTheme: (nextDark: boolean) => void;
  unregister: () => void;
}

/**
 * Registers Weather-FX into the shared Falcon Technix sister attribution pill
 * (`__FT_ATTRIBUTION_REGISTRY__`). Safe to call from React, Svelte, or vanilla apps.
 */
export function registerWeatherFxAttribution(
  options: WeatherFxAttributionOptions = {},
): AttributionHandle {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { updateTheme: () => {}, unregister: () => {} };
  }
  if (verifyCommercialLicenseKey(options.commercialLicenseKey, window.location.hostname)) {
    return { updateTheme: () => {}, unregister: () => {} };
  }

  const dark = options.isDark ?? detectAttributionDarkMode();
  return registerFtAttribution(
    {
      id: 'weather-fx',
      order: 10,
      name: WFX_BRAND_NAME,
      brandUrl: WFX_BRAND_URL,
      repoUrl: WFX_REPO_URL,
      licenseLabel: 'AGPL-3.0',
      accentDark: '#38bdf8',
      accentLight: '#0369a1',
      borderDark: 'rgba(56, 189, 248, 0.24)',
      borderLight: 'rgba(2, 132, 199, 0.22)',
      legacyHostAttr: 'data-wfx-attribution-host',
      currentVersion: WFX_VERSION,
      latestVersionUrl: 'https://raw.githubusercontent.com/sworrl/weather-fx/main/package.json',
      runtimeManifestUrl: '/weather-fx-runtime/manifest.json',
      pulseUrl: options.pulseUrl ?? DEFAULT_FLEET_PULSE_URL,
      disablePulse: options.disablePulse,
      getIconSvg: (iconTheme) => getBrandIconSvg('sm', { theme: iconTheme }),
    },
    dark,
  );
}
