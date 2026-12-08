import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  applyProceduralSurfaceAssets,
  type PowerLevel,
  type SurfaceMode,
} from '../core/frostGenerator';
import {
  brandGradient,
  computeOverrideSurface,
  conditionToKind,
  getSeason,
  getTimeSlot,
  type FrostState,
  type Season,
  type TimeSlot,
  type WeatherKind,
  type WeatherOverride,
} from '../core/seasonalTheme';
import {
  detectSpecialEvents,
  isValidHolidayDisplayMode,
  parseSpecialEventParam,
  type HolidayDisplayMode,
  type SpecialEventId,
  type SpecialEventInfo,
} from '../core/specialEvents';
import {
  deriveLiveWeatherAndPower,
  getTierLabel,
  isValidWeatherCondition,
  type WeatherCondition,
} from '../core/weatherCatalog';
import {
  fetchLiveWeather,
  type WeatherLocationConfig,
  type WeatherSample,
} from '../core/weatherFetcher';
import { useIsDark } from './useIsDark';

export interface AtmosphereContextValue {
  now: Date;
  season: Season;
  slot: TimeSlot;
  locationName: string;
  weather: WeatherSample;
  wxKind: WeatherKind;
  condition: WeatherCondition;
  power: PowerLevel;
  tierLabel: string;
  frostPower: 0 | PowerLevel;
  glazePower: 0 | PowerLevel;
  frost: FrostState;
  specialEvent: SpecialEventInfo | null;
  activeEvents: SpecialEventInfo[];
  grad: { a: string; b: string; accent: string };
  enabled: boolean;
  mode: 'auto' | 'off';
  wxOverride: WeatherOverride;
  powerOverride: PowerLevel | 'auto';
  eventOverride: SpecialEventId | 'auto' | 'none';
  eventOverrides: SpecialEventId[] | 'auto' | 'none';
  setMode: (next: 'auto' | 'off') => void;
  setWxOverride: (next: WeatherOverride) => void;
  setPowerOverride: (next: PowerLevel | 'auto') => void;
  setEventOverride: (next: SpecialEventId | 'auto' | 'none') => void;
  setEventOverrides: (next: SpecialEventId[] | 'auto' | 'none') => void;
  toggleEventOverride: (id: SpecialEventId) => void;
  resetOverrides: () => void;
  spectralSeed: number;
  randomizeSpectralSeed: () => void;
  holidayDisplay: HolidayDisplayMode;
  setHolidayDisplay: (next: HolidayDisplayMode | 'auto') => void;
  badgeDismissed: boolean;
  dismissBadge: () => void;
}

export interface AtmosphereProviderProps {
  children: ReactNode;
  /** Target coordinates & timezone for Open-Meteo weather + DST-aware holiday timing. */
  location?: WeatherLocationConfig | undefined;
  /** Optional custom JSON weather proxy URL returning Open-Meteo shaped `{ current: ... }`. */
  proxyUrl?: string | undefined;
  /** LocalStorage / SessionStorage key prefix. Default: 'wfx'. */
  storagePrefix?: string | undefined;
  /** Initial enablement mode when no URL/storage override exists. Default: 'auto'. */
  defaultMode?: 'auto' | 'off' | undefined;
  /** Default weather override when neither query params nor session storage exist. Default: 'auto'. */
  defaultWx?: WeatherOverride | undefined;
  /** Default power level when neither query params nor session storage exist. Default: 'auto'. */
  defaultPower?: PowerLevel | 'auto' | undefined;
  /** How active holidays render by default. Default: 'ephemeral'. */
  defaultHolidayDisplay?: HolidayDisplayMode | undefined;
  /** Disable remote Open-Meteo polling (useful for offline demos or tests). */
  disableRemoteWeather?: boolean | undefined;
}

const DEFAULT_LOCATION: WeatherLocationConfig = {
  lat: 40.4406,
  lon: -79.9959,
  name: 'Local Weather',
  timeZone: 'America/New_York',
};

const AtmosphereReactContext = createContext<AtmosphereContextValue | null>(null);

function parsePowerValue(raw: string | null): PowerLevel | 'auto' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto') return 'auto';
  if (s === '1' || s === '2' || s === '3' || s === '4') return Number(s) as PowerLevel;
  return null;
}

function readQueryParams(): {
  wx: WeatherOverride | null;
  power: PowerLevel | 'auto' | null;
  event: SpecialEventId[] | 'auto' | 'none' | null;
  holidayDisplay: HolidayDisplayMode | null;
  night: number | undefined;
} {
  if (typeof window === 'undefined') {
    return { wx: null, power: null, event: null, holidayDisplay: null, night: undefined };
  }
  const sp = new URLSearchParams(window.location.search);

  let wx: WeatherOverride | null = null;
  const rawWx = sp.get('wx')?.toLowerCase().trim();
  if (rawWx === 'auto' || rawWx === 'off') wx = rawWx;
  else if (isValidWeatherCondition(rawWx)) wx = rawWx;
  else {
    const rawFrost = sp.get('frost')?.toLowerCase().trim();
    if (rawFrost === 'on' || rawFrost === 'max') wx = 'frost';
    else if (rawFrost === 'off') wx = 'off';
  }

  const power = parsePowerValue(sp.get('power') ?? sp.get('level'));
  const event = parseSpecialEventParam(sp.get('event'));

  let night: number | undefined;
  const rawNight = sp.get('night');
  if (rawNight) {
    const parsed = Number(rawNight);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8) {
      night = Math.round(parsed);
    }
  }

  const rawHolidayDisplay = sp.get('holidayDisplay')?.toLowerCase().trim() ?? sp.get('holiday')?.toLowerCase().trim();
  const holidayDisplay = isValidHolidayDisplayMode(rawHolidayDisplay) ? rawHolidayDisplay : null;

  return { wx, power, event, holidayDisplay, night };
}

export function AtmosphereProvider({
  children,
  location = DEFAULT_LOCATION,
  proxyUrl,
  storagePrefix = 'wfx',
  defaultMode = 'auto',
  defaultWx = 'auto',
  defaultPower = 'auto',
  defaultHolidayDisplay = 'ephemeral',
  disableRemoteWeather = false,
}: AtmosphereProviderProps) {
  const modeKey = `${storagePrefix}-atmosphere-mode`;
  const wxPreviewKey = `${storagePrefix}-atmosphere-wx`;
  const powerPreviewKey = `${storagePrefix}-atmosphere-power`;
  const eventPreviewKey = `${storagePrefix}-atmosphere-event`;
  const holidayDisplayKey = `${storagePrefix}-holiday-display`;
  const badgeDismissedKey = `${storagePrefix}-event-badge-dismissed`;

  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState<WeatherSample>({ available: false });
  const [mode, setModeState] = useState<'auto' | 'off'>(() => {
    const q = readQueryParams();
    if (q.wx === 'off') return 'off';
    try {
      const saved = localStorage.getItem(modeKey);
      if (saved === 'off' || saved === 'auto') return saved;
    } catch {
      /* ignore */
    }
    return defaultMode;
  });

  const [wxOverride, setWxOverrideState] = useState<WeatherOverride>(() => {
    const q = readQueryParams();
    if (q.wx) return q.wx;
    try {
      const saved = sessionStorage.getItem(wxPreviewKey);
      if (saved === 'auto' || saved === 'off') return saved;
      if (isValidWeatherCondition(saved)) return saved;
    } catch {
      /* ignore */
    }
    return defaultWx;
  });

  const [powerOverride, setPowerOverrideState] = useState<PowerLevel | 'auto'>(() => {
    const q = readQueryParams();
    if (q.power) return q.power;
    if (q.wx && q.wx !== 'auto' && q.wx !== 'off') return 2;
    try {
      const saved = parsePowerValue(sessionStorage.getItem(powerPreviewKey));
      if (saved) return saved;
    } catch {
      /* ignore */
    }
    return defaultPower;
  });

  const [eventOverrides, setEventOverridesState] = useState<SpecialEventId[] | 'auto' | 'none'>(() => {
    const q = readQueryParams();
    if (q.event) return q.event;
    try {
      const parsed = parseSpecialEventParam(sessionStorage.getItem(eventPreviewKey));
      if (parsed) return parsed;
    } catch {
      /* ignore */
    }
    return 'auto';
  });

  const [nightOverride] = useState<number | undefined>(() => readQueryParams().night);
  const [holidayDisplayOverride, setHolidayDisplayOverride] = useState<HolidayDisplayMode | 'auto'>(() => {
    const q = readQueryParams();
    if (q.holidayDisplay) return q.holidayDisplay;
    try {
      const saved = sessionStorage.getItem(holidayDisplayKey);
      if (isValidHolidayDisplayMode(saved)) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [badgeDismissed, setBadgeDismissed] = useState<boolean>(() => {
    const q = readQueryParams();
    if (q.event && q.event !== 'none') return false;
    if (q.wx && q.wx !== 'auto' && q.wx !== 'off') return false;
    try {
      return sessionStorage.getItem(badgeDismissedKey) === '1';
    } catch {
      return false;
    }
  });

  const [spectralSeed, setSpectralSeed] = useState<number>(() => 2026);
  const randomizeSpectralSeed = useCallback(() => {
    setSpectralSeed((prev) => (prev + 7919) | 0 || 2026);
  }, []);

  const isDark = useIsDark();

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (disableRemoteWeather) return;
    let cancelled = false;
    const poll = async () => {
      const sample = await fetchLiveWeather({
        lat: location.lat,
        lon: location.lon,
        ...(location.name ? { name: location.name } : {}),
        ...(location.timeZone ? { timeZone: location.timeZone } : {}),
        ...(proxyUrl ? { proxyUrl } : {}),
      });
      if (!cancelled && sample) setWeather(sample);
    };
    void poll();
    const id = window.setInterval(() => void poll(), 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [disableRemoteWeather, location.lat, location.lon, location.name, location.timeZone, proxyUrl]);

  const setMode = useCallback(
    (next: 'auto' | 'off') => {
      setModeState(next);
      try {
        localStorage.setItem(modeKey, next);
      } catch {
        /* ignore */
      }
    },
    [modeKey],
  );

  const setWxOverride = useCallback(
    (next: WeatherOverride) => {
      if (next === 'off') {
        setMode('off');
        setWxOverrideState('auto');
        try {
          sessionStorage.removeItem(wxPreviewKey);
        } catch {
          /* ignore */
        }
        return;
      }
      setMode('auto');
      setWxOverrideState(next);
      if (next !== 'auto') setBadgeDismissed(false);
      try {
        if (next === 'auto') sessionStorage.removeItem(wxPreviewKey);
        else sessionStorage.setItem(wxPreviewKey, next);
      } catch {
        /* ignore */
      }
    },
    [setMode, wxPreviewKey],
  );

  const setPowerOverride = useCallback(
    (next: PowerLevel | 'auto') => {
      setMode('auto');
      setPowerOverrideState(next);
      try {
        if (next === 'auto') sessionStorage.removeItem(powerPreviewKey);
        else sessionStorage.setItem(powerPreviewKey, String(next));
      } catch {
        /* ignore */
      }
    },
    [setMode, powerPreviewKey],
  );

  const setEventOverrides = useCallback(
    (next: SpecialEventId[] | 'auto' | 'none') => {
      setMode('auto');
      const normalized = Array.isArray(next) ? (next.length > 0 ? next : 'none') : next;
      setEventOverridesState(normalized);
      if (normalized !== 'none') setBadgeDismissed(false);
      try {
        if (normalized === 'auto') sessionStorage.removeItem(eventPreviewKey);
        else if (normalized === 'none') sessionStorage.setItem(eventPreviewKey, 'none');
        else sessionStorage.setItem(eventPreviewKey, normalized.join(','));
        if (normalized !== 'none') sessionStorage.removeItem(badgeDismissedKey);
      } catch {
        /* ignore */
      }
    },
    [setMode, eventPreviewKey, badgeDismissedKey],
  );

  const setEventOverride = useCallback(
    (next: SpecialEventId | 'auto' | 'none') => {
      if (next === 'auto' || next === 'none') setEventOverrides(next);
      else setEventOverrides([next]);
    },
    [setEventOverrides],
  );

  const resetOverrides = useCallback(() => {
    setMode('auto');
    setWxOverrideState('auto');
    setPowerOverrideState('auto');
    setEventOverridesState('auto');
    setHolidayDisplayOverride('auto');
    setBadgeDismissed(false);
    try {
      sessionStorage.removeItem(wxPreviewKey);
      sessionStorage.removeItem(powerPreviewKey);
      sessionStorage.removeItem(eventPreviewKey);
      sessionStorage.removeItem(holidayDisplayKey);
      sessionStorage.removeItem(badgeDismissedKey);
    } catch {
      /* ignore */
    }
  }, [setMode, wxPreviewKey, powerPreviewKey, eventPreviewKey, holidayDisplayKey, badgeDismissedKey]);

  const setHolidayDisplay = useCallback(
    (next: HolidayDisplayMode | 'auto') => {
      setHolidayDisplayOverride(next);
      if (next === 'pill' || next === 'both') setBadgeDismissed(false);
      try {
        if (next === 'auto') sessionStorage.removeItem(holidayDisplayKey);
        else sessionStorage.setItem(holidayDisplayKey, next);
      } catch {
        /* ignore */
      }
    },
    [holidayDisplayKey],
  );

  const holidayDisplay: HolidayDisplayMode =
    holidayDisplayOverride === 'auto' ? defaultHolidayDisplay : holidayDisplayOverride;

  const dismissBadge = useCallback(() => {
    setBadgeDismissed(true);
    try {
      sessionStorage.setItem(badgeDismissedKey, '1');
    } catch {
      /* ignore */
    }
  }, [badgeDismissedKey]);

  const enabled = mode !== 'off' && wxOverride !== 'off';
  const season = useMemo(() => getSeason(now), [now]);
  const slot = useMemo(() => getTimeSlot(now), [now]);

  const activeEvents = useMemo(() => {
    if (!enabled) return [];
    return detectSpecialEvents(now, eventOverrides, nightOverride, location.timeZone);
  }, [enabled, now, eventOverrides, nightOverride, location.timeZone]);

  const specialEvent = activeEvents[0] ?? null;

  const toggleEventOverride = useCallback(
    (id: SpecialEventId) => {
      setMode('auto');
      setEventOverridesState((prev) => {
        const base: SpecialEventId[] =
          prev === 'none'
            ? []
            : prev === 'auto'
              ? detectSpecialEvents(now, 'auto', nightOverride, location.timeZone).map((e) => e.id)
              : prev;
        const exists = base.includes(id);
        const nextArr = exists ? base.filter((x) => x !== id) : [...base, id];
        const next: SpecialEventId[] | 'auto' | 'none' = nextArr.length > 0 ? nextArr : 'none';
        try {
          if (next === 'none') sessionStorage.setItem(eventPreviewKey, 'none');
          else sessionStorage.setItem(eventPreviewKey, next.join(','));
          sessionStorage.removeItem(badgeDismissedKey);
        } catch {
          /* ignore */
        }
        return next;
      });
      setBadgeDismissed(false);
    },
    [setMode, now, nightOverride, location.timeZone, eventPreviewKey, badgeDismissedKey],
  );

  const eventOverride: SpecialEventId | 'auto' | 'none' = useMemo(() => {
    if (eventOverrides === 'auto' || eventOverrides === 'none') return eventOverrides;
    return eventOverrides[0] ?? 'none';
  }, [eventOverrides]);

  const liveDerived = useMemo(
    () => deriveLiveWeatherAndPower(weather, activeEvents),
    [weather, activeEvents],
  );

  const condition: WeatherCondition = useMemo(() => {
    if (!enabled) return 'clear';
    if (wxOverride !== 'auto') return wxOverride;
    return liveDerived.condition;
  }, [enabled, wxOverride, liveDerived.condition]);

  const power: PowerLevel = useMemo(() => {
    if (!enabled) return 1;
    if (powerOverride !== 'auto') return powerOverride;
    if (wxOverride !== 'auto') return 2;
    return liveDerived.power;
  }, [enabled, powerOverride, wxOverride, liveDerived.power]);

  const isDayForLabel = weather.available
    ? weather.isDay !== false
    : slot !== 'night' && slot !== 'pre-dawn' && slot !== 'dusk';
  const tierLabel = useMemo(
    () => (enabled ? getTierLabel(condition, power, isDayForLabel) : 'Off'),
    [enabled, condition, power, isDayForLabel],
  );

  const surface = useMemo(() => {
    if (!enabled) return { frostPower: 0 as const, glazePower: 0 as const, frostLevel: 0 };
    if (wxOverride === 'auto' && powerOverride === 'auto') {
      return {
        frostPower: liveDerived.frostPower,
        glazePower: liveDerived.glazePower,
        frostLevel: liveDerived.frostLevel,
      };
    }
    return computeOverrideSurface(condition, power);
  }, [enabled, wxOverride, powerOverride, liveDerived, condition, power]);

  const frost: FrostState = useMemo(() => {
    const baseWind = weather.windMph ?? 6;
    const simWind =
      condition === 'wind'
        ? baseWind + power * 11
        : condition === 'storm' || condition === 'hail'
          ? Math.max(baseWind, 10 + power * 9)
          : condition === 'snow' && power >= 3
            ? Math.max(baseWind, 12 + (power - 2) * 8)
            : baseWind;
    return {
      active: enabled && surface.frostPower > 0,
      level: surface.frostLevel,
      tier: tierLabel,
      snowing: condition === 'snow' || condition === 'sleet',
      windMph: simWind,
    };
  }, [enabled, surface.frostPower, surface.frostLevel, tierLabel, condition, power, weather.windMph]);

  const wxKind = useMemo(() => conditionToKind(condition), [condition]);

  const grad = useMemo(
    () => brandGradient(season, slot, enabled ? condition : 'clear', enabled ? activeEvents : []),
    [season, slot, enabled, condition, activeEvents],
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-wfx-atmosphere', enabled ? 'on' : 'off');
    root.setAttribute('data-wfx-wx', enabled ? condition : 'off');
    root.setAttribute('data-wfx-power', String(power));

    const surfMode: SurfaceMode = !enabled
      ? 'none'
      : surface.glazePower !== 0
        ? 'glaze'
        : surface.frostPower !== 0
          ? 'frost'
          : 'none';
    const surfPower: PowerLevel =
      surface.glazePower !== 0
        ? surface.glazePower
        : surface.frostPower !== 0
          ? surface.frostPower
          : 1;

    applyProceduralSurfaceAssets(root, surfMode, surfPower, isDark, spectralSeed);

    if (enabled && surface.frostPower > 0) {
      const lv = surface.frostLevel;
      root.setAttribute('data-wfx-frost', 'on');
      root.style.setProperty('--wfx-frost-level', lv.toFixed(3));
      root.style.setProperty('--wfx-frost-rim-op', Math.min(1, 0.38 + surface.frostPower * 0.16).toFixed(3));
      root.style.setProperty('--wfx-frost-corner-op', Math.min(0.96, 0.42 + surface.frostPower * 0.14).toFixed(3));
      root.style.setProperty('--wfx-frost-border-op', Math.min(0.75, 0.25 + surface.frostPower * 0.12).toFixed(3));
    } else {
      root.removeAttribute('data-wfx-frost');
      root.style.removeProperty('--wfx-frost-level');
      root.style.removeProperty('--wfx-frost-rim-op');
      root.style.removeProperty('--wfx-frost-corner-op');
      root.style.removeProperty('--wfx-frost-border-op');
    }

    if (enabled && surface.glazePower > 0) {
      root.setAttribute('data-wfx-glaze', 'on');
      root.style.setProperty('--wfx-glaze-op', (0.38 + surface.glazePower * 0.15).toFixed(3));
    } else {
      root.removeAttribute('data-wfx-glaze');
      root.style.removeProperty('--wfx-glaze-op');
    }

    if (enabled && activeEvents.length > 0 && holidayDisplay !== 'off') {
      const first = activeEvents[0]!;
      root.setAttribute('data-wfx-event', first.id);
      root.setAttribute('data-wfx-events', activeEvents.map((e) => e.id).join(','));
      root.setAttribute('data-wfx-holiday-display', holidayDisplay);
      root.style.setProperty('--wfx-event-accent', first.accent);
      root.style.setProperty('--wfx-event-glow', first.glow);
      if (activeEvents.length === 1) {
        root.style.setProperty(
          '--wfx-event-gradient',
          `linear-gradient(90deg, transparent 0%, ${first.accent} 50%, transparent 100%)`,
        );
      } else {
        const stops = activeEvents
          .map((e, idx) => {
            const pct = Math.round(18 + (idx / (activeEvents.length - 1)) * 64);
            return `${e.accent} ${pct}%`;
          })
          .join(', ');
        root.style.setProperty(
          '--wfx-event-gradient',
          `linear-gradient(90deg, transparent 0%, ${stops}, transparent 100%)`,
        );
      }
    } else {
      root.removeAttribute('data-wfx-event');
      root.removeAttribute('data-wfx-events');
      root.setAttribute('data-wfx-holiday-display', holidayDisplay);
      root.style.removeProperty('--wfx-event-accent');
      root.style.removeProperty('--wfx-event-glow');
      root.style.removeProperty('--wfx-event-gradient');
    }
  }, [enabled, condition, power, surface.frostPower, surface.glazePower, surface.frostLevel, activeEvents, isDark, spectralSeed, holidayDisplay]);

  const locationName = location.name ?? 'Local Weather';

  const value = useMemo<AtmosphereContextValue>(
    () => ({
      now,
      season,
      slot,
      locationName,
      weather,
      wxKind,
      condition,
      power,
      tierLabel,
      frostPower: surface.frostPower,
      glazePower: surface.glazePower,
      frost,
      specialEvent,
      activeEvents,
      grad,
      enabled,
      mode,
      wxOverride,
      powerOverride,
      eventOverride,
      eventOverrides,
      setMode,
      setWxOverride,
      setPowerOverride,
      setEventOverride,
      setEventOverrides,
      toggleEventOverride,
      resetOverrides,
      spectralSeed,
      randomizeSpectralSeed,
      holidayDisplay,
      setHolidayDisplay,
      badgeDismissed,
      dismissBadge,
    }),
    [
      now,
      season,
      slot,
      locationName,
      weather,
      wxKind,
      condition,
      power,
      tierLabel,
      surface.frostPower,
      surface.glazePower,
      frost,
      specialEvent,
      activeEvents,
      grad,
      enabled,
      mode,
      wxOverride,
      powerOverride,
      eventOverride,
      eventOverrides,
      setMode,
      setWxOverride,
      setPowerOverride,
      setEventOverride,
      setEventOverrides,
      toggleEventOverride,
      resetOverrides,
      spectralSeed,
      randomizeSpectralSeed,
      holidayDisplay,
      setHolidayDisplay,
      badgeDismissed,
      dismissBadge,
    ],
  );

  return (
    <AtmosphereReactContext.Provider value={value}>
      {children}
    </AtmosphereReactContext.Provider>
  );
}

export function useAtmosphere(): AtmosphereContextValue {
  const ctx = useContext(AtmosphereReactContext);
  if (!ctx) throw new Error('useAtmosphere must be used inside <AtmosphereProvider>');
  return ctx;
}
