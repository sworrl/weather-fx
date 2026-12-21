// SPDX-License-Identifier: AGPL-3.0-only

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  resolveHostLocation,
  type HostLocationConfig,
  type ResolvedLocation,
} from '../core/locationEngine';
import {
  describeWmoCode,
  fetchForecastWeather,
  readCachedForecast,
  type ForecastBundle,
  type WmoIconKind,
} from '../core/weatherFetcher';
import { useOptionalAtmosphere } from './AtmosphereContext';
import { useOptionalWeatherLocation } from './LocationContext';

export type WeatherPillDisplayMode = 'both' | 'host' | 'viewer';
export type WeatherPillStyle = 'embossed' | 'glass';

export interface WeatherPillProps {
  /** Turn the WeatherPill & forecast/radar screen on or off cleanly. Default: true. */
  enabled?: boolean | undefined;
  /** Show hosting site, viewer, or both conjoined/merged. Default: 'both'. */
  displayMode?: WeatherPillDisplayMode | undefined;
  /** Automatically merge Host & Viewer when viewer is at/near Host. Default: true. */
  autoMerge?: boolean | undefined;
  /** Visual token treatment: 'embossed' (gold/blue) or 'glass' (dark translucent). Default: 'embossed'. */
  pillStyle?: WeatherPillStyle | undefined;
  /** Override compact uppercase label for hosting site (e.g. 'JB', 'KVN', 'HQ'). */
  hostLabel?: string | undefined;
  /** Show Windy interactive radar tab inside popover screen. Default: true. */
  showRadar?: boolean | undefined;
  /** Show source detection & GPS/manual override controls on screen. Default: true. */
  showLocationControls?: boolean | undefined;
  /** Show compact atmosphere/power toggles inside the screen when inside AtmosphereProvider. Default: false. */
  showAtmosphereControls?: boolean | undefined;
  /** Optional base URL for classic raster icons (e.g. '/img/weather'). Omit to use crisp built-in retro SVG icons. */
  iconBaseUrl?: string | undefined;
  /** Optional override for host location when used standalone outside LocationProvider/AtmosphereProvider. */
  hostLocation?: HostLocationConfig | undefined;
  /** Optional backend proxy URL for GeoIP / geocoding / weather. */
  proxyUrl?: string | undefined;
  /** Popover horizontal alignment relative to the pill. Default: 'right'. */
  align?: 'left' | 'right' | undefined;
  /** Extra CSS class name on root wrapper. */
  className?: string | undefined;
}

type ScreenVariant = 'host' | 'viewer' | 'merged' | 'glass';

interface RetroPalette {
  bg: string;
  border: string;
  tabFg: string;
  tabBg: string;
  ribbonFg: string;
  ribbonBg: string;
  accent: string;
  accent2: string;
  headerBorder: string;
  footerStripe: string;
}

function getScreenPalette(variant: ScreenVariant): RetroPalette {
  if (variant === 'viewer') {
    return {
      bg: 'linear-gradient(180deg, #1d3a52 0%, #0d2236 60%, #051321 100%)',
      border: '#5fbfd9',
      tabFg: '#0b2436',
      tabBg: 'linear-gradient(180deg, #cfe9f8 0%, #5fbfd9 100%)',
      ribbonFg: '#5fbfd9',
      ribbonBg: '#0b2436',
      accent: '#cfe9f8',
      accent2: '#5fbfd9',
      headerBorder: '#5fbfd9',
      footerStripe:
        'repeating-linear-gradient(90deg, #5fbfd9 0, #5fbfd9 4px, #0b2436 4px, #0b2436 8px)',
    };
  }
  if (variant === 'glass') {
    return {
      bg: 'linear-gradient(180deg, #1a1308 0%, #0d0a05 60%, #050402 100%)',
      border: '#d4a746',
      tabFg: '#14110a',
      tabBg: 'linear-gradient(180deg, #fde68a 0%, #d4a746 100%)',
      ribbonFg: '#d4a746',
      ribbonBg: '#08080b',
      accent: '#fde68a',
      accent2: '#d4a746',
      headerBorder: '#d4a746',
      footerStripe:
        'repeating-linear-gradient(90deg, #d4a746 0, #d4a746 4px, #08080b 4px, #08080b 8px)',
    };
  }
  return {
    bg: 'linear-gradient(180deg, #3a2c10 0%, #20180a 60%, #100c05 100%)',
    border: '#d4a746',
    tabFg: '#14241a',
    tabBg: 'linear-gradient(180deg, #fde68a 0%, #d4a746 100%)',
    ribbonFg: '#d4a746',
    ribbonBg: '#14241a',
    accent: '#fde68a',
    accent2: '#80c895',
    headerBorder: '#d4a746',
    footerStripe:
      'repeating-linear-gradient(90deg, #d4a746 0, #d4a746 4px, #14241a 4px, #14241a 8px)',
  };
}

function RetroWeatherGlyph({
  kind,
  gifFile,
  iconBaseUrl,
  size = 26,
}: {
  kind: WmoIconKind;
  gifFile: string;
  iconBaseUrl?: string | undefined;
  size?: number;
}) {
  if (iconBaseUrl) {
    const cleanBase = iconBaseUrl.replace(/\/+$/, '');
    return (
      <img
        src={`${cleanBase}/${gifFile}`}
        alt=""
        width={size}
        height={size}
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          imageRendering: 'pixelated',
          filter: 'drop-shadow(1px 1px 0 rgba(0,0,0,0.45))',
          flexShrink: 0,
        }}
      />
    );
  }

  const isNight = kind === 'clear_night' || kind === 'mostly_clear_night';
  const hasSun = kind === 'clear_day' || kind === 'mostly_clear_day' || kind === 'partly_cloudy';
  const hasCloud =
    kind === 'mostly_clear_day' ||
    kind === 'mostly_clear_night' ||
    kind === 'partly_cloudy' ||
    kind === 'cloudy' ||
    kind === 'fog' ||
    kind === 'shower' ||
    kind === 'rain' ||
    kind === 'freezing_rain' ||
    kind === 'light_snow' ||
    kind === 'heavy_snow' ||
    kind === 'thunderstorm';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        filter: 'drop-shadow(1px 1px 0 rgba(0,0,0,0.5))',
      }}
    >
      {hasSun && (
        <g>
          <circle cx={kind === 'clear_day' ? 16 : 11} cy={kind === 'clear_day' ? 16 : 12} r={kind === 'clear_day' ? 7 : 5.5} fill="#fbbf24" stroke="#f59e0b" strokeWidth="1.2" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const cx = kind === 'clear_day' ? 16 : 11;
            const cy = kind === 'clear_day' ? 16 : 12;
            const r1 = kind === 'clear_day' ? 9.5 : 7.5;
            const r2 = kind === 'clear_day' ? 13 : 10;
            return (
              <line
                key={deg}
                x1={cx + Math.cos(rad) * r1}
                y1={cy + Math.sin(rad) * r1}
                x2={cx + Math.cos(rad) * r2}
                y2={cy + Math.sin(rad) * r2}
                stroke="#fde047"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            );
          })}
        </g>
      )}
      {isNight && (
        <path
          d={
            kind === 'clear_night'
              ? 'M19 6 A9 9 0 1 0 26 21 A7 7 0 1 1 19 6 Z'
              : 'M14 5 A6.5 6.5 0 1 0 20 15.5 A5 5 0 1 1 14 5 Z'
          }
          fill="#fef08a"
          stroke="#f59e0b"
          strokeWidth="1"
        />
      )}
      {hasCloud && (
        <path
          d="M9 21 H23 A4.2 4.2 0 0 0 23.5 12.7 A6 6 0 0 0 12 11.2 A4.5 4.5 0 0 0 9 21 Z"
          fill={kind === 'thunderstorm' ? '#64748b' : '#cbd5e1'}
          stroke="#475569"
          strokeWidth="1.2"
        />
      )}
      {kind === 'fog' && (
        <g stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round">
          <line x1="6" y1="24" x2="26" y2="24" />
          <line x1="9" y1="27.5" x2="23" y2="27.5" />
        </g>
      )}
      {(kind === 'shower' || kind === 'rain' || kind === 'freezing_rain') && (
        <g
          stroke={kind === 'freezing_rain' ? '#bae6fd' : '#38bdf8'}
          strokeWidth="1.9"
          strokeLinecap="round"
        >
          <line x1="11" y1="23" x2="9.5" y2="27.5" />
          <line x1="16" y1="23" x2="14.5" y2="28" />
          <line x1="21" y1="23" x2="19.5" y2="27.5" />
        </g>
      )}
      {(kind === 'light_snow' || kind === 'heavy_snow') && (
        <g fill="#e0f2fe">
          <circle cx="11" cy="25" r="1.6" />
          <circle cx="16.5" cy="27" r="1.8" />
          <circle cx="21.5" cy="25" r="1.6" />
          {kind === 'heavy_snow' && <circle cx="13.5" cy="29" r="1.4" />}
        </g>
      )}
      {kind === 'thunderstorm' && (
        <polygon points="16,19 12,25 15.5,25 13.5,30 20.5,23.5 17,23.5" fill="#facc15" />
      )}
    </svg>
  );
}

function PillLocationControls({
  palette,
}: {
  palette: RetroPalette;
}) {
  const locCtx = useOptionalWeatherLocation();
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!locCtx) return null;
  const { viewer, locatingPrecise, preciseDenied, preciseError, requestPrecise, setManualLocation, clearViewerOverride } = locCtx;

  const baseSource =
    viewer?.source === 'gps'
      ? `GPS${viewer.accuracyM ? ` (~${Math.round(viewer.accuracyM)}m)` : ''}`
      : viewer?.source === 'manual'
        ? 'Manual'
        : viewer?.source === 'lan'
          ? 'Host LAN'
          : viewer?.source === 'consensus'
            ? 'IP Consensus'
            : viewer?.uncertain
              ? 'IP Estimate (uncertain)'
              : 'IP Estimate';
  const sourceLabel = viewer?.isVpn ? `${baseSource} · VPN` : baseSource;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setErr(null);
    const res = await setManualLocation(query);
    setBusy(false);
    if (res.ok) {
      setEditing(false);
      setQuery('');
    } else {
      setErr(res.error ?? 'Could not find that place');
    }
  };

  return (
    <div
      className="wfx-wp-ctrl"
      style={{
        background: palette.ribbonBg,
        color: palette.ribbonFg,
        borderTop: `1px dotted ${palette.headerBorder}55`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="wfx-wp-ctrl-row">
        <span style={{ opacity: 0.85 }}>Source: {sourceLabel}</span>
        <div className="wfx-wp-ctrl-btns">
          {!preciseDenied && viewer?.source !== 'gps' && viewer?.source !== 'lan' && (
            <button
              type="button"
              onClick={() => requestPrecise()}
              disabled={locatingPrecise}
              className="wfx-wp-mini-btn"
              style={{ color: palette.accent, borderColor: `${palette.headerBorder}66` }}
            >
              {locatingPrecise ? 'Locating...' : 'Use my location'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setEditing((v) => !v);
              setErr(null);
            }}
            className="wfx-wp-mini-btn"
            style={{ color: palette.ribbonFg, borderColor: `${palette.headerBorder}55` }}
          >
            {editing ? 'Cancel' : 'Change'}
          </button>
          {(viewer?.source === 'gps' || viewer?.source === 'manual') && (
            <button
              type="button"
              onClick={() => clearViewerOverride()}
              className="wfx-wp-mini-btn"
              style={{ color: palette.ribbonFg, borderColor: `${palette.headerBorder}44`, opacity: 0.82 }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {preciseError && <p className="wfx-wp-msg wfx-wp-msg--warn">{preciseError}</p>}

      {editing && (
        <form onSubmit={(e) => void onSubmit(e)} className="wfx-wp-form">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ZIP or City, ST"
            className="wfx-wp-input"
            style={{ borderColor: `${palette.headerBorder}77` }}
          />
          <button
            type="submit"
            disabled={busy}
            className="wfx-wp-submit"
            style={{ background: palette.accent, color: '#14241a' }}
          >
            {busy ? '...' : 'Set'}
          </button>
        </form>
      )}
      {err && <p className="wfx-wp-msg wfx-wp-msg--err">{err}</p>}
    </div>
  );
}

function PillAtmosphereControls({ palette }: { palette: RetroPalette }) {
  const atm = useOptionalAtmosphere();
  if (!atm) return null;

  return (
    <div
      className="wfx-wp-ctrl"
      style={{
        background: palette.ribbonBg,
        color: palette.ribbonFg,
        borderTop: `1px dotted ${palette.headerBorder}55`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="wfx-wp-ctrl-row">
        <span>
          FX: {atm.enabled ? `P${atm.power} ${atm.tierLabel}` : 'Off'}
          {atm.activeEvents.length > 0 ? ` · ${atm.activeEvents.map((e) => e.shortLabel).join(' + ')}` : ''}
        </span>
        {(atm.wxOverride !== 'auto' || atm.powerOverride !== 'auto' || !atm.enabled) && (
          <button
            type="button"
            onClick={() => atm.resetOverrides()}
            className="wfx-wp-mini-btn"
            style={{ color: palette.accent, borderColor: `${palette.headerBorder}66` }}
          >
            Reset
          </button>
        )}
      </div>
      <div className="wfx-wp-chip-row">
        {(['auto', 1, 2, 3, 4] as const).map((lv) => {
          const active = atm.powerOverride === lv;
          return (
            <button
              key={String(lv)}
              type="button"
              onClick={() => atm.setPowerOverride(lv)}
              className="wfx-wp-mini-btn"
              style={{
                background: active ? palette.accent : 'rgba(0,0,0,0.28)',
                color: active ? palette.ribbonBg : palette.ribbonFg,
                borderColor: `${palette.headerBorder}44`,
              }}
            >
              {lv === 'auto' ? 'Auto' : `P${lv}`}
            </button>
          );
        })}
        {(['auto', 'snow', 'rain', 'clear', 'off'] as const).map((wx) => {
          const active = (atm.enabled ? atm.wxOverride : 'off') === wx;
          return (
            <button
              key={wx}
              type="button"
              onClick={() => atm.setWxOverride(wx)}
              className="wfx-wp-mini-btn"
              style={{
                background: active ? palette.accent2 : 'rgba(0,0,0,0.28)',
                color: active ? palette.ribbonBg : palette.ribbonFg,
                borderColor: `${palette.headerBorder}44`,
              }}
            >
              {wx}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ForecastScreen({
  loc,
  wx,
  variant,
  showRadar,
  showLocationControls,
  showAtmosphereControls,
  iconBaseUrl,
  align,
  refreshing,
  onRefresh,
  onClose,
}: {
  loc: ResolvedLocation;
  wx: ForecastBundle;
  variant: ScreenVariant;
  showRadar: boolean;
  showLocationControls: boolean;
  showAtmosphereControls: boolean;
  iconBaseUrl?: string | undefined;
  align: 'left' | 'right';
  refreshing: boolean;
  onRefresh: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'forecast' | 'radar'>('forecast');
  const atm = useOptionalAtmosphere();
  const palette = getScreenPalette(variant);
  const c = wx.current;
  const cur = describeWmoCode(c.code, c.isDay);
  const showHolidayStrip = Boolean(
    atm &&
      atm.holidayDisplay !== 'off' &&
      (atm.activeEvents.length > 0 || atm.upcomingEvents.length > 0),
  );

  return (
    <div
      role="dialog"
      aria-label={`Weather for ${loc.name}`}
      className={`wfx-wp-pop ${align === 'left' ? 'wfx-wp-pop--left' : 'wfx-wp-pop--right'}`}
      style={{
        background: palette.bg,
        borderColor: palette.border,
      }}
    >
      <div
        className="wfx-wp-tabs"
        style={{
          background: palette.tabBg,
          borderBottomColor: palette.tabFg,
          color: palette.tabFg,
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setTab('forecast');
          }}
          className="wfx-wp-tab"
          style={{
            background: tab === 'forecast' ? 'rgba(0,0,0,0.18)' : 'transparent',
            borderRight: showRadar ? `2px solid ${palette.tabFg}` : undefined,
          }}
        >
          Forecast
        </button>
        {showRadar && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setTab('radar');
            }}
            className="wfx-wp-tab"
            style={{ background: tab === 'radar' ? 'rgba(0,0,0,0.18)' : 'transparent' }}
          >
            Radar
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close weather screen"
          className="wfx-wp-tab wfx-wp-tab--close"
          style={{ borderLeft: `2px solid ${palette.tabFg}` }}
        >
          x
        </button>
      </div>

      <div
        className="wfx-wp-ribbon"
        style={{
          background: palette.ribbonBg,
          color: palette.ribbonFg,
          borderBottomColor: palette.headerBorder,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {loc.name}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRefresh();
          }}
          disabled={refreshing}
          className="wfx-wp-mini-btn"
          style={{ color: palette.ribbonFg, borderColor: `${palette.headerBorder}55` }}
        >
          {refreshing ? '...' : 'Refresh'}
        </button>
      </div>

      <div
        className="wfx-wp-stamp"
        style={{ background: palette.ribbonBg, color: `${palette.ribbonFg}aa` }}
      >
        Data as of{' '}
        {new Date(wx.fetchedAt).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
        })}
        {c.precipMm !== undefined && c.precipMm > 0.05 && ` · ${c.precipMm.toFixed(1)}mm/hr now`}
      </div>

      {tab === 'forecast' && (
        <>
          <div className="wfx-wp-hero" style={{ borderBottomColor: palette.headerBorder }}>
            <RetroWeatherGlyph
              kind={cur.kind}
              gifFile={cur.gifFile}
              iconBaseUrl={iconBaseUrl}
              size={72}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                <span className="wfx-wp-temp" style={{ color: palette.accent }}>
                  {c.tempF}°
                </span>
                {c.feels !== undefined && (
                  <span style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', color: palette.accent2 }}>
                    Feels {c.feels}°
                  </span>
                )}
              </div>
              <div style={{ marginTop: 2, fontSize: 15, fontWeight: 700, textTransform: 'uppercase', color: '#ffffff' }}>
                {cur.label}
              </div>
              <div style={{ marginTop: 5, display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12, fontWeight: 700, color: palette.accent2 }}>
                {c.humidity !== undefined && <span>HUM {c.humidity}%</span>}
                {c.wind !== undefined && <span>WND {c.wind}MPH</span>}
                {c.uv !== undefined && <span>UV {Math.round(c.uv)}</span>}
              </div>
            </div>
          </div>

          {atm?.weather?.alerts && atm.weather.alerts.length > 0 && (
            <div
              className="wfx-wp-alerts"
              style={{
                padding: '7px 12px',
                borderBottom: `1px solid ${palette.headerBorder}`,
                background: 'rgba(153, 27, 27, 0.55)',
                color: '#fef2f2',
                fontSize: 11.5,
                fontWeight: 700,
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
              }}
            >
              {atm.weather.alerts.slice(0, 2).map((al, idx) => (
                <div key={`${al.event}-${idx}`} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.07em',
                      padding: '1px 5px',
                      borderRadius: 3,
                      background: al.severity === 'Extreme' ? '#ef4444' : '#f59e0b',
                      color: '#09090b',
                      flexShrink: 0,
                    }}
                  >
                    {al.severity}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {al.event}
                  </span>
                </div>
              ))}
            </div>
          )}

          {showHolidayStrip && atm && (
            <div
              className="wfx-wp-holidays"
              style={{
                padding: '7px 12px',
                borderBottom: `1px dotted ${palette.headerBorder}55`,
                background: 'rgba(0,0,0,0.22)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {atm.activeEvents.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, fontSize: 11 }}>
                  <span
                    style={{
                      fontSize: 9,
                      fontWeight: 900,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: palette.accent,
                      border: `1px solid ${palette.accent}66`,
                      borderRadius: 4,
                      padding: '1px 5px',
                    }}
                  >
                    {atm.activeEvents.length > 1 ? `${atm.activeEvents.length} Active` : 'Active'}
                  </span>
                  {atm.activeEvents.map((ev) => (
                    <span
                      key={ev.id}
                      style={{
                        fontWeight: 800,
                        color: ev.accent,
                        background: 'rgba(255,255,255,0.06)',
                        borderRadius: 4,
                        padding: '1px 6px',
                      }}
                    >
                      {ev.label}
                    </span>
                  ))}
                </div>
              )}
              {atm.upcomingEvents.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '3px 8px',
                    fontSize: 10.5,
                    color: palette.accent2,
                  }}
                >
                  <span style={{ fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', opacity: 0.85 }}>
                    {atm.relatedEvents.length > 0 ? 'Related / Soon:' : 'Upcoming:'}
                  </span>
                  {atm.upcomingEvents.slice(0, 4).map((u) => (
                    <span key={u.event.id} style={{ whiteSpace: 'nowrap' }}>
                      <strong style={{ color: '#fff', fontWeight: 700 }}>{u.event.shortLabel}</strong>{' '}
                      <span style={{ opacity: 0.8 }}>{u.daysUntil === 1 ? '1d' : `${u.daysUntil}d`}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="wfx-wp-days">
            {wx.daily.map((d, i) => {
              const ic = describeWmoCode(d.codeMax, true);
              return (
                <div
                  key={d.date}
                  className="wfx-wp-day"
                  style={{
                    background: i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'transparent',
                    borderBottomColor: `${palette.headerBorder}33`,
                  }}
                >
                  <div style={{ width: 68, flexShrink: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 900, lineHeight: 1.1, color: palette.accent }}>
                      {d.day}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.1, color: palette.accent2 }}>
                      {d.dateShort}
                    </div>
                  </div>
                  <RetroWeatherGlyph
                    kind={ic.kind}
                    gifFile={ic.gifFile}
                    iconBaseUrl={iconBaseUrl}
                    size={40}
                  />
                  <span className="wfx-wp-day-lbl">{ic.label}</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 18, fontWeight: 900, color: palette.accent }}>{d.max}°</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: palette.accent2 }}>{d.min}°</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {showRadar && tab === 'radar' && (
        <div>
          <iframe
            title={`Weather radar · ${loc.name}`}
            src={`https://embed.windy.com/embed2.html?lat=${loc.lat}&lon=${loc.lon}&detailLat=${loc.lat}&detailLon=${loc.lon}&width=400&height=320&zoom=6&level=surface&overlay=radar&product=radar&menu=&message=&marker=true&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=mph&metricTemp=%C2%B0F&radarRange=-1`}
            loading="lazy"
            style={{ width: '100%', height: 300, border: 0, display: 'block', background: '#000' }}
          />
          <div
            style={{
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: palette.accent2,
              background: 'rgba(0,0,0,0.42)',
              borderTop: `1px dotted ${palette.headerBorder}55`,
            }}
          >
            Radar · Windy.com · {loc.name}
          </div>
        </div>
      )}

      {showAtmosphereControls && <PillAtmosphereControls palette={palette} />}
      {showLocationControls && variant !== 'host' && <PillLocationControls palette={palette} />}

      <div className="wfx-wp-stripe" style={{ background: palette.footerStripe }} />
      <div aria-hidden="true" className="wfx-wp-scanlines" />
    </div>
  );
}

/**
 * Toggleable top navigation Weather Pill & WeatherStar Forecast/Radar screens
 * with dual Host + Viewer detection. Zero external CSS framework required.
 */
export function WeatherPill({
  enabled = true,
  displayMode = 'both',
  autoMerge = true,
  pillStyle = 'embossed',
  hostLabel,
  showRadar = true,
  showLocationControls = true,
  showAtmosphereControls = false,
  iconBaseUrl,
  hostLocation,
  proxyUrl: explicitProxyUrl,
  align = 'right',
  className = '',
}: WeatherPillProps = {}) {
  const locCtx = useOptionalWeatherLocation();
  const atm = useOptionalAtmosphere();
  const [standaloneHost, setStandaloneHost] = useState<ResolvedLocation | null>(null);

  const proxyUrl = explicitProxyUrl ?? locCtx?.proxyUrl;

  useEffect(() => {
    if (!enabled || locCtx || !hostLocation) return;
    let mounted = true;
    void resolveHostLocation(hostLocation, { proxyUrl }).then((res) => {
      if (mounted && res) setStandaloneHost(res);
    });
    return () => {
      mounted = false;
    };
  }, [enabled, hostLocation, locCtx, proxyUrl]);

  const effectiveHost: ResolvedLocation | null =
    locCtx?.host ??
    standaloneHost ??
    (atm
      ? {
          name: atm.locationName,
          city: atm.locationName.split(',')[0]!.trim(),
          region: atm.locationName.includes(',') ? atm.locationName.split(',')[1]!.trim() : '',
          country: 'US',
          abbr: atm.locationName.slice(0, 3).toUpperCase(),
          lat: 40.4406,
          lon: -79.9959,
          isPrecise: true,
          isVpn: false,
          org: '',
          source: 'configured',
          confidence: 'high',
        }
      : null);

  const effectiveViewer = locCtx?.viewer ?? null;

  const showHost = enabled && displayMode !== 'viewer' && effectiveHost !== null;
  const showViewer = enabled && displayMode !== 'host' && effectiveViewer !== null;
  const merged = Boolean(
    showHost && showViewer && autoMerge && locCtx?.isNearHost,
  );

  const hostLat = effectiveHost?.lat;
  const hostLon = effectiveHost?.lon;
  const hostKey = hostLat != null && hostLon != null ? `${hostLat.toFixed(3)},${hostLon.toFixed(3)}` : '';
  const viewerLat = effectiveViewer?.lat;
  const viewerLon = effectiveViewer?.lon;
  const viewerKey = viewerLat != null && viewerLon != null ? `${viewerLat.toFixed(3)},${viewerLon.toFixed(3)}` : '';

  const cachedHostWx = useMemo(
    () => (hostLat != null && hostLon != null ? readCachedForecast(hostLat, hostLon) : null),
    [hostLat, hostLon],
  );
  const cachedViewerWx = useMemo(
    () => (viewerLat != null && viewerLon != null ? readCachedForecast(viewerLat, viewerLon) : null),
    [viewerLat, viewerLon],
  );
  const [hostWxEntry, setHostWxEntry] = useState<{ key: string; data: ForecastBundle } | null>(null);
  const [viewerWxEntry, setViewerWxEntry] = useState<{ key: string; data: ForecastBundle } | null>(null);
  const hostWx = hostWxEntry?.key === hostKey ? hostWxEntry.data : cachedHostWx;
  const viewerWx = viewerWxEntry?.key === viewerKey ? viewerWxEntry.data : cachedViewerWx;
  const [hostOffline, setHostOffline] = useState(false);
  const [hostRefreshing, setHostRefreshing] = useState(false);
  const [viewerRefreshing, setViewerRefreshing] = useState(false);
  const [openFor, setOpenFor] = useState<'host' | 'viewer' | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showHost || hostLat == null || hostLon == null) return;
    let mounted = true;
    const tick = async () => {
      const next = await fetchForecastWeather({ lat: hostLat, lon: hostLon, proxyUrl });
      if (!mounted) return;
      if (next) {
        setHostWxEntry({ key: hostKey, data: next });
        setHostOffline(false);
      } else {
        setHostOffline(true);
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 5 * 60 * 1000);
    return () => {
      mounted = false;
      window.clearInterval(id);
    };
  }, [showHost, hostLat, hostLon, hostKey, proxyUrl]);

  useEffect(() => {
    if (!showViewer || merged || viewerLat == null || viewerLon == null) return;
    let mounted = true;
    const tick = async () => {
      const next = await fetchForecastWeather({ lat: viewerLat, lon: viewerLon, proxyUrl });
      if (mounted && next) setViewerWxEntry({ key: viewerKey, data: next });
    };
    void tick();
    const id = window.setInterval(() => void tick(), 5 * 60 * 1000);
    return () => {
      mounted = false;
      window.clearInterval(id);
    };
  }, [showViewer, merged, viewerLat, viewerLon, viewerKey, proxyUrl]);

  useEffect(() => {
    if (!openFor) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpenFor(null);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [openFor]);

  const refreshHost = useCallback(async () => {
    if (hostLat == null || hostLon == null) return;
    setHostRefreshing(true);
    const next = await fetchForecastWeather({ lat: hostLat, lon: hostLon, proxyUrl });
    if (next) {
      setHostWxEntry({ key: hostKey, data: next });
      setHostOffline(false);
    }
    setHostRefreshing(false);
  }, [hostLat, hostLon, hostKey, proxyUrl]);

  const refreshViewer = useCallback(async () => {
    if (viewerLat == null || viewerLon == null) return;
    setViewerRefreshing(true);
    const next = await fetchForecastWeather({ lat: viewerLat, lon: viewerLon, proxyUrl });
    if (next) setViewerWxEntry({ key: viewerKey, data: next });
    setViewerRefreshing(false);
  }, [viewerLat, viewerLon, viewerKey, proxyUrl]);

  if (!enabled) return null;
  const ready =
    (!showHost || Boolean(hostWx) || hostOffline) &&
    !locCtx?.loadingViewer &&
    (!showViewer || merged || Boolean(viewerWx));
  if (!showHost && !showViewer) {
    return (
      <div className={`wfx-wp-wrap ${className}`.trim()} data-wfx-ready={ready ? 'true' : 'false'}>
        <span className="wfx-wp-status">Locating weather...</span>
      </div>
    );
  }

  const hostCompact = hostLabel || effectiveHost?.shortName || effectiveHost?.abbr || 'HQ';
  const hostDisplay = effectiveHost?.name || hostCompact;
  const viewerCompact = effectiveViewer?.abbr || 'YOU';
  const viewerDisplay = effectiveViewer?.name || viewerCompact;

  const isDual = showHost && showViewer && !merged;

  if (!hostWx && !viewerWx) {
    return (
      <div className={`wfx-wp-wrap ${className}`.trim()} data-wfx-ready={ready ? 'true' : 'false'}>
        <button
          type="button"
          data-wfx-ignore
          onClick={() => void (showHost ? refreshHost() : refreshViewer())}
          className={`wfx-wp-status ${hostOffline ? 'wfx-wp-status--offline' : ''}`}
        >
          <span className="wfx-wp-dot" aria-hidden="true" />
          {hostOffline ? `${hostCompact} · offline · retry` : `${showHost ? hostCompact : viewerCompact} · loading`}
        </button>
      </div>
    );
  }

  // Dual conjoined Host + Viewer pill
  if (isDual && effectiveHost && effectiveViewer) {
    const hIc = hostWx ? describeWmoCode(hostWx.current.code, hostWx.current.isDay) : null;
    const vIc = viewerWx ? describeWmoCode(viewerWx.current.code, viewerWx.current.isDay) : null;
    const pillClass = pillStyle === 'glass' ? 'wfx-wp-conjoined wfx-wp-conjoined--glass' : 'wfx-wp-conjoined';

    return (
      <div ref={wrapRef} className={`wfx-wp-wrap ${className}`.trim()} data-wfx-ready={ready ? 'true' : 'false'}>
        <div className={pillClass} aria-label={`Weather: ${hostDisplay} and ${viewerDisplay}`}>
          <button
            type="button"
            data-wfx-ignore
            disabled={!hostWx}
            aria-expanded={openFor === 'host'}
            onClick={() => setOpenFor((cur) => (cur === 'host' ? null : 'host'))}
            title={hIc ? `${hostDisplay} · ${hIc.label}` : hostDisplay}
            className="wfx-wp-half wfx-wp-half--host"
          >
            {hostWx && hIc ? (
              <>
                <RetroWeatherGlyph kind={hIc.kind} gifFile={hIc.gifFile} iconBaseUrl={iconBaseUrl} size={24} />
                <span className="wfx-wp-val">{hostWx.current.tempF}°</span>
                <span className="wfx-wp-sep" />
                <span className="wfx-wp-abbr">{hostCompact}</span>
                <span className="wfx-wp-full">{hostDisplay}</span>
              </>
            ) : (
              <span className="wfx-wp-abbr">{hostCompact}</span>
            )}
          </button>

          <span aria-hidden="true" className="wfx-wp-sheen" />

          <button
            type="button"
            data-wfx-ignore
            disabled={!viewerWx}
            aria-expanded={openFor === 'viewer'}
            onClick={() => setOpenFor((cur) => (cur === 'viewer' ? null : 'viewer'))}
            title={vIc ? `${viewerDisplay} · ${vIc.label}` : viewerDisplay}
            className="wfx-wp-half wfx-wp-half--viewer"
          >
            {viewerWx && vIc ? (
              <>
                <RetroWeatherGlyph kind={vIc.kind} gifFile={vIc.gifFile} iconBaseUrl={iconBaseUrl} size={24} />
                <span className="wfx-wp-val">{viewerWx.current.tempF}°</span>
                <span className="wfx-wp-sep" />
                <span className="wfx-wp-abbr">{viewerCompact}</span>
                <span className="wfx-wp-full">{viewerDisplay}</span>
              </>
            ) : (
              <span className="wfx-wp-abbr">{viewerCompact}</span>
            )}
          </button>
        </div>

        {openFor === 'host' && hostWx && (
          <ForecastScreen
            loc={effectiveHost}
            wx={hostWx}
            variant={pillStyle === 'glass' ? 'glass' : 'host'}
            showRadar={showRadar}
            showLocationControls={showLocationControls}
            showAtmosphereControls={showAtmosphereControls}
            iconBaseUrl={iconBaseUrl}
            align={align}
            refreshing={hostRefreshing}
            onRefresh={() => void refreshHost()}
            onClose={() => setOpenFor(null)}
          />
        )}
        {openFor === 'viewer' && viewerWx && (
          <ForecastScreen
            loc={effectiveViewer}
            wx={viewerWx}
            variant="viewer"
            showRadar={showRadar}
            showLocationControls={showLocationControls}
            showAtmosphereControls={showAtmosphereControls}
            iconBaseUrl={iconBaseUrl}
            align={align}
            refreshing={viewerRefreshing}
            onRefresh={() => void refreshViewer()}
            onClose={() => setOpenFor(null)}
          />
        )}
      </div>
    );
  }

  // Single pill (either merged, host-only, or viewer-only)
  const singleIsViewer = !showHost && showViewer;
  const activeLoc = singleIsViewer ? effectiveViewer! : effectiveHost!;
  const activeWx = singleIsViewer ? viewerWx : hostWx;
  const ic = activeWx ? describeWmoCode(activeWx.current.code, activeWx.current.isDay) : null;
  const singleClass =
    pillStyle === 'glass'
      ? 'wfx-wp-single wfx-wp-single--glass'
      : singleIsViewer
        ? 'wfx-wp-single wfx-wp-single--viewer'
        : 'wfx-wp-single wfx-wp-single--embossed';

  return (
    <div ref={wrapRef} className={`wfx-wp-wrap ${className}`.trim()} data-wfx-ready={ready ? 'true' : 'false'}>
      <button
        type="button"
        data-wfx-ignore
        disabled={!activeWx}
        aria-expanded={openFor !== null}
        title={ic ? `${activeLoc.name} · ${ic.label}` : activeLoc.name}
        onClick={() => setOpenFor((cur) => (cur ? null : singleIsViewer ? 'viewer' : 'host'))}
        className={singleClass}
      >
        {activeWx && ic ? (
          <>
            <RetroWeatherGlyph kind={ic.kind} gifFile={ic.gifFile} iconBaseUrl={iconBaseUrl} size={24} />
            <span className="wfx-wp-val">{activeWx.current.tempF}°F</span>
            <span className="wfx-wp-sep" />
            <span className="wfx-wp-abbr">{singleIsViewer ? viewerCompact : hostCompact}</span>
            <span className="wfx-wp-full">{activeLoc.name}</span>
          </>
        ) : (
          <span>{activeLoc.name}</span>
        )}
      </button>

      {openFor && activeWx && (
        <ForecastScreen
          loc={activeLoc}
          wx={activeWx}
          variant={
            pillStyle === 'glass'
              ? 'glass'
              : singleIsViewer
                ? 'viewer'
                : merged
                  ? 'merged'
                  : 'host'
          }
          showRadar={showRadar}
          showLocationControls={showLocationControls}
          showAtmosphereControls={showAtmosphereControls}
          iconBaseUrl={iconBaseUrl}
          align={align}
          refreshing={singleIsViewer ? viewerRefreshing : hostRefreshing}
          onRefresh={() => void (singleIsViewer ? refreshViewer() : refreshHost())}
          onClose={() => setOpenFor(null)}
        />
      )}
    </div>
  );
}
