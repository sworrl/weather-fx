import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  computeAirProperties,
  computeHumidityAtmosphere,
  computeSurfaceRadiativeCooling,
  computeThermalIndices,
  computeWetBulbC,
  celsiusToFahrenheit,
  fahrenheitToCelsius,
  type AirProperties,
  type HumidityAtmosphere,
  type ThermalIndices,
} from '../core/atmosphericPhysics';
import {
  computeLunarPosition,
  computeOpticalPhenomena,
  computePhysicalSkyPalette,
  computeSolarPosition,
  type LunarPosition,
  type OpticalPhenomena,
  type PhysicalSkyPalette,
  type SolarPosition,
} from '../core/celestialOptics';
import {
  applyProceduralSurfaceAssets,
  getFrostAssetsVersion,
  setFrostVariantCap,
  subscribeFrostAssets,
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
  detectHolidayContext,
  detectSpecialEvents,
  isValidHolidayDisplayMode,
  parseSpecialEventParam,
  type HolidayCategory,
  type HolidayContext,
  type HolidayDisplayMode,
  type SpecialEventId,
  type SpecialEventInfo,
  type UpcomingHolidayInfo,
} from '../core/specialEvents';
import {
  AdaptivePerformanceGovernor,
  TIER_ORDER,
  type HardwareCapabilities,
  type PerformanceProfile,
  type PerformanceTier,
  type PerformanceTierSetting,
} from '../core/performanceTuner';
import {
  getClearingMethodById,
  isValidClearingMethodId,
  type ClearingMethodId,
} from '../core/clearingCatalog';
import {
  DEFAULT_MOTION_STATE,
  DeviceMotionController,
  type MotionPermissionState,
  type MotionPhysicsState,
} from '../core/deviceMotion';
import {
  FooterBasinEngine,
  isValidBasinFillLevel,
  type BasinFillLevel,
  type BasinHudState,
  type DemoFillKind,
} from '../core/footerBasinEngine';
import type { BasinDepositEvent } from '../core/surfacePhysics';
import {
  classifyRarity,
  defaultIntensityForPower,
  deriveLiveWeatherAndPower,
  getTierLabel,
  isValidWeatherCondition,
  type AerosolRegime,
  type SecondaryHazard,
  type WeatherCondition,
  type WeatherRarity,
} from '../core/weatherCatalog';
import type { HostLocationConfig } from '../core/locationEngine';
import {
  fetchLiveWeather,
  readCachedLiveWeather,
  type WeatherLocationConfig,
  type WeatherSample,
} from '../core/weatherFetcher';
import { LocationProvider } from './LocationContext';
import { useIsDark } from './useIsDark';

export type OpticsOverride = 'auto' | 'none' | 'rainbow' | 'halo' | 'aurora';

export interface AtmosphereContextValue {
  now: Date;
  season: Season;
  slot: TimeSlot;
  locationName: string;
  weather: WeatherSample;
  wxKind: WeatherKind;
  condition: WeatherCondition;
  power: PowerLevel;
  intensity: number;
  rarity: WeatherRarity;
  tierLabel: string;
  frostPower: 0 | PowerLevel;
  glazePower: 0 | PowerLevel;
  frost: FrostState;
  humidityPct: number;
  humidity: HumidityAtmosphere;
  humidityOverride: number | 'auto';
  setHumidityOverride: (next: number | 'auto') => void;
  effectiveTempF: number;
  wetBulbF: number;
  surfaceTempF: number;
  radiativeCoolingF: number;
  visibilityKm: number;
  windDirectionDeg: number;
  windDirOverride: number | 'auto';
  setWindDirOverride: (next: number | 'auto') => void;
  aerosolRegime: AerosolRegime;
  aerosolOverride: AerosolRegime | 'auto';
  setAerosolOverride: (next: AerosolRegime | 'auto') => void;
  opticsOverride: OpticsOverride;
  setOpticsOverride: (next: OpticsOverride) => void;
  secondaryHazards: SecondaryHazard[];
  solar: SolarPosition;
  lunar: LunarPosition;
  skyPalette: PhysicalSkyPalette;
  optics: OpticalPhenomena;
  thermal: ThermalIndices;
  air: AirProperties;
  specialEvent: SpecialEventInfo | null;
  activeEvents: SpecialEventInfo[];
  holidayContext: HolidayContext;
  upcomingEvents: UpcomingHolidayInfo[];
  relatedEvents: UpcomingHolidayInfo[];
  performanceSetting: PerformanceTierSetting;
  performanceTier: PerformanceTier;
  performanceProfile: PerformanceProfile;
  hardwareCaps: HardwareCapabilities;
  setPerformanceSetting: (next: PerformanceTierSetting) => void;
  performanceGovernor: AdaptivePerformanceGovernor;
  grad: { a: string; b: string; accent: string };
  enabled: boolean;
  mode: 'auto' | 'off';
  wxOverride: WeatherOverride;
  powerOverride: PowerLevel | 'auto';
  intensityOverride: number | 'auto';
  eventOverride: SpecialEventId | 'auto' | 'none';
  eventOverrides: SpecialEventId[] | 'auto' | 'none';
  setMode: (next: 'auto' | 'off') => void;
  setWxOverride: (next: WeatherOverride) => void;
  setPowerOverride: (next: PowerLevel | 'auto') => void;
  setIntensityOverride: (next: number | 'auto') => void;
  setEventOverride: (next: SpecialEventId | 'auto' | 'none') => void;
  setEventOverrides: (next: SpecialEventId[] | 'auto' | 'none') => void;
  toggleEventOverride: (id: SpecialEventId) => void;
  resetOverrides: () => void;
  spectralSeed: number;
  randomizeSpectralSeed: () => void;
  sloughSignal: number;
  triggerSlough: () => void;
  holidayDisplay: HolidayDisplayMode;
  setHolidayDisplay: (next: HolidayDisplayMode | 'auto') => void;
  badgeDismissed: boolean;
  dismissBadge: () => void;
  registerBasinSink: (sink: ((evt: BasinDepositEvent) => void) | null) => void;
  emitBasinDeposit: (evt: BasinDepositEvent) => void;
  basinLevel: BasinFillLevel;
  setBasinLevel: (next: BasinFillLevel) => void;
  basinHud: BasinHudState | null;
  notifyBasinHud: (hud: BasinHudState | null) => void;
  registerBasinEngine: (engine: FooterBasinEngine | null) => void;
  basinClearingMethod: ClearingMethodId | 'auto';
  setBasinClearingMethod: (next: ClearingMethodId | 'auto') => void;
  dispatchBasinClear: (methodId?: ClearingMethodId) => void;
  dispatchBasinFill: (kind: DemoFillKind) => void;
  getDeviceMotion: () => MotionPhysicsState;
  deviceMotionActive: boolean;
  deviceMotionPermission: MotionPermissionState;
  requestDeviceMotionPermission: () => Promise<MotionPermissionState>;
  simulatedTiltDeg: number | null;
  setSimulatedTiltDeg: (deg: number | null) => void;
  demoMode: boolean;
  commercialLicenseKey?: string | undefined;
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
  /** Default footer basin fill height level before auto-clear triggers. Default: 'low'. */
  defaultBasinLevel?: BasinFillLevel | undefined;
  /** Restrict automatic holiday calendar detection to specific categories (all enabled by default). */
  holidayCategories?: readonly HolidayCategory[] | undefined;
  /** Allow winter holidays to add trace frost when available & temp <= 48F. Default: false. */
  holidayWintryBoost?: boolean | undefined;
  /** Disable remote Open-Meteo polling (useful for offline demos or tests). */
  disableRemoteWeather?: boolean | undefined;
  /** Explicit or query-based hosting site location for dual-pill / distance features. */
  hostLocation?: HostLocationConfig | undefined;
  /** Detect viewer location (LAN / GeoIP consensus / GPS / manual). Default: true. */
  enableViewerLocation?: boolean | undefined;
  /** Radius in miles to merge Host and Viewer pills. Default: 1.5. */
  mergeRadiusMiles?: number | undefined;
  /** Disable remote GeoIP/geocode requests in LocationProvider. Default: false. */
  disableLocationLookup?: boolean | undefined;
  /** Enable interactive demo controls (e.g. dry basin fills / demo toolbar). Default: false. */
  demo?: boolean | undefined;
  /** Hardware performance tier lock or `'auto'` hardware + FPS scaling. Default: `'auto'`. */
  performanceTier?: PerformanceTierSetting | undefined;
  /** Default performance tier when no URL/storage override exists. Default: `'auto'`. */
  defaultPerformanceTier?: PerformanceTierSetting | undefined;
  /** Optional Falcon Technix commercial dual-license key for white-label footer configuration. */
  commercialLicenseKey?: string | undefined;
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

function parseIntensityValue(raw: string | null): number | 'auto' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto') return 'auto';
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const normalized = n > 1.01 ? n / 100 : n;
  return Math.max(0.05, Math.min(1, Number(normalized.toFixed(3))));
}

function parseHumidityValue(raw: string | null): number | 'auto' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto') return 'auto';
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.max(20, Math.min(100, Math.round(n)));
}

function parseWindDirValue(raw: string | null): number | 'auto' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto') return 'auto';
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return ((Math.round(n) % 360) + 360) % 360;
}

function parseAerosolValue(raw: string | null): AerosolRegime | 'auto' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto' || s === 'none' || s === 'urban_haze' || s === 'wildfire_smoke' || s === 'blowing_dust' || s === 'pollen') {
    return s;
  }
  return null;
}

function parseOpticsValue(raw: string | null): OpticsOverride | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (s === 'auto' || s === 'none' || s === 'rainbow' || s === 'halo' || s === 'aurora') {
    return s;
  }
  return null;
}

function readQueryParams(): {
  wx: WeatherOverride | null;
  power: PowerLevel | 'auto' | null;
  intensity: number | 'auto' | null;
  humidity: number | 'auto' | null;
  windDir: number | 'auto' | null;
  aerosol: AerosolRegime | 'auto' | null;
  optics: OpticsOverride | null;
  event: SpecialEventId[] | 'auto' | 'none' | null;
  holidayDisplay: HolidayDisplayMode | null;
  basinLevel: BasinFillLevel | null;
  night: number | undefined;
  demo: boolean | null;
  perf: PerformanceTierSetting | null;
  tilt: number | null;
} {
  if (typeof window === 'undefined') {
    return {
      wx: null,
      power: null,
      intensity: null,
      humidity: null,
      windDir: null,
      aerosol: null,
      optics: null,
      event: null,
      holidayDisplay: null,
      basinLevel: null,
      night: undefined,
      demo: null,
      perf: null,
      tilt: null,
    };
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
  const intensity = parseIntensityValue(sp.get('intensity'));
  const humidity = parseHumidityValue(sp.get('rh') ?? sp.get('humidity'));
  const windDir = parseWindDirValue(sp.get('windDir'));
  const aerosol = parseAerosolValue(sp.get('aerosol'));
  const optics = parseOpticsValue(sp.get('optics'));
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

  const rawBasin = (sp.get('wfxBasin') ?? sp.get('basin'))?.toLowerCase().trim();
  const basinLevel = isValidBasinFillLevel(rawBasin) ? rawBasin : null;

  const rawDemo = (sp.get('wfxDemo') ?? sp.get('wfx_demo'))?.toLowerCase().trim();
  const demo = rawDemo === '1' || rawDemo === 'true'
    ? true
    : rawDemo === '0' || rawDemo === 'false'
      ? false
      : null;

  const rawPerf = (sp.get('wfxPerf') ?? sp.get('perf'))?.toLowerCase().trim();
  const perf: PerformanceTierSetting | null =
    rawPerf === 'auto'
      ? 'auto'
      : TIER_ORDER.includes(rawPerf as PerformanceTier)
        ? (rawPerf as PerformanceTier)
        : null;

  const rawTilt = sp.get('wfxTilt') ?? sp.get('tilt');
  let tilt: number | null = null;
  if (rawTilt !== null && rawTilt.trim() !== '') {
    const parsedTilt = Number(rawTilt.trim());
    if (Number.isFinite(parsedTilt)) {
      tilt = Math.max(-180, Math.min(180, parsedTilt));
    }
  }

  return { wx, power, intensity, humidity, windDir, aerosol, optics, event, holidayDisplay, basinLevel, night, demo, perf, tilt };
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
  defaultBasinLevel = 'low',
  holidayCategories,
  holidayWintryBoost = false,
  disableRemoteWeather = false,
  hostLocation,
  enableViewerLocation = true,
  mergeRadiusMiles = 1.5,
  disableLocationLookup = false,
  demo = false,
  performanceTier,
  defaultPerformanceTier = 'auto',
  commercialLicenseKey,
}: AtmosphereProviderProps) {
  const modeKey = `${storagePrefix}-atmosphere-mode`;
  const wxPreviewKey = `${storagePrefix}-atmosphere-wx`;
  const powerPreviewKey = `${storagePrefix}-atmosphere-power`;
  const intensityPreviewKey = `${storagePrefix}-atmosphere-intensity`;
  const rhPreviewKey = `${storagePrefix}-atmosphere-rh`;
  const windDirPreviewKey = `${storagePrefix}-atmosphere-winddir`;
  const aerosolPreviewKey = `${storagePrefix}-atmosphere-aerosol`;
  const opticsPreviewKey = `${storagePrefix}-atmosphere-optics`;
  const eventPreviewKey = `${storagePrefix}-atmosphere-event`;
  const holidayDisplayKey = `${storagePrefix}-holiday-display`;
  const basinLevelKey = `${storagePrefix}-basin-level`;
  const basinMethodKey = `${storagePrefix}-basin-method`;
  const badgeDismissedKey = `${storagePrefix}-event-badge-dismissed`;
  const perfTierKey = `${storagePrefix}-perf-tier`;

  const [performanceGovernor] = useState(() => {
    let initialSetting: PerformanceTierSetting = performanceTier ?? defaultPerformanceTier ?? 'auto';
    const q = readQueryParams();
    if (q.perf) {
      initialSetting = q.perf;
    } else if (!performanceTier) {
      try {
        const saved = localStorage.getItem(perfTierKey);
        if (saved === 'auto' || TIER_ORDER.includes(saved as PerformanceTier)) {
          initialSetting = saved as PerformanceTierSetting;
        }
      } catch {
        /* ignore */
      }
    }
    return new AdaptivePerformanceGovernor(initialSetting);
  });
  const [perfSnap, setPerfSnap] = useState(() => performanceGovernor.getSnapshot());
  useEffect(() => {
    setFrostVariantCap(performanceGovernor.getProfile().frostVariants);
    return performanceGovernor.subscribe(() => {
      const next = performanceGovernor.getSnapshot();
      setFrostVariantCap(next.profile.frostVariants);
      setPerfSnap(next);
    });
  }, [performanceGovernor]);
  useEffect(() => {
    if (performanceTier !== undefined) {
      performanceGovernor.setSetting(performanceTier);
    }
  }, [performanceTier, performanceGovernor]);
  const setPerformanceSetting = useCallback(
    (next: PerformanceTierSetting) => {
      performanceGovernor.setSetting(next);
      try {
        localStorage.setItem(perfTierKey, next);
      } catch {
        /* ignore */
      }
    },
    [performanceGovernor, perfTierKey],
  );

  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState<WeatherSample>(
    () => readCachedLiveWeather(location.lat, location.lon) ?? { available: false },
  );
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
  const [queryDemo] = useState<boolean | null>(() => readQueryParams().demo);
  const demoMode = Boolean(queryDemo ?? demo);
  const [intensityOverride, setIntensityOverrideState] = useState<number | 'auto'>(() => {
    const q = readQueryParams();
    if (q.intensity != null) return q.intensity;
    try {
      const saved = parseIntensityValue(sessionStorage.getItem(intensityPreviewKey));
      if (saved != null) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [humidityOverride, setHumidityOverrideState] = useState<number | 'auto'>(() => {
    const q = readQueryParams();
    if (q.humidity != null) return q.humidity;
    try {
      const saved = parseHumidityValue(sessionStorage.getItem(rhPreviewKey));
      if (saved != null) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [windDirOverride, setWindDirOverrideState] = useState<number | 'auto'>(() => {
    const q = readQueryParams();
    if (q.windDir != null) return q.windDir;
    try {
      const saved = parseWindDirValue(sessionStorage.getItem(windDirPreviewKey));
      if (saved != null) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [aerosolOverride, setAerosolOverrideState] = useState<AerosolRegime | 'auto'>(() => {
    const q = readQueryParams();
    if (q.aerosol != null) return q.aerosol;
    try {
      const saved = parseAerosolValue(sessionStorage.getItem(aerosolPreviewKey));
      if (saved != null) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const [opticsOverride, setOpticsOverrideState] = useState<OpticsOverride>(() => {
    const q = readQueryParams();
    if (q.optics != null) return q.optics;
    try {
      const saved = parseOpticsValue(sessionStorage.getItem(opticsPreviewKey));
      if (saved != null) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const basinSinkRef = useRef<((evt: BasinDepositEvent) => void) | null>(null);
  const registerBasinSink = useCallback((sink: ((evt: BasinDepositEvent) => void) | null) => {
    basinSinkRef.current = sink;
  }, []);
  const emitBasinDeposit = useCallback((evt: BasinDepositEvent) => {
    basinSinkRef.current?.(evt);
  }, []);
  const [basinLevel, setBasinLevelState] = useState<BasinFillLevel>(() => {
    const q = readQueryParams();
    if (q.basinLevel) return q.basinLevel;
    try {
      const saved = localStorage.getItem(basinLevelKey);
      if (isValidBasinFillLevel(saved)) return saved;
    } catch {
      /* ignore */
    }
    return isValidBasinFillLevel(defaultBasinLevel) ? defaultBasinLevel : 'low';
  });
  const setBasinLevel = useCallback(
    (next: BasinFillLevel) => {
      const clean = isValidBasinFillLevel(next) ? next : 'low';
      setBasinLevelState(clean);
      try {
        localStorage.setItem(basinLevelKey, clean);
      } catch {
        /* ignore */
      }
    },
    [basinLevelKey],
  );
  const basinEngineRef = useRef<FooterBasinEngine | null>(null);
  const [basinHud, setBasinHud] = useState<BasinHudState | null>(null);
  const [basinClearingMethod, setBasinClearingMethodState] = useState<ClearingMethodId | 'auto'>(() => {
    try {
      const saved = localStorage.getItem(basinMethodKey);
      if (isValidClearingMethodId(saved)) return saved;
    } catch {
      /* ignore */
    }
    return 'auto';
  });
  const setBasinClearingMethod = useCallback(
    (next: ClearingMethodId | 'auto') => {
      const clean: ClearingMethodId | 'auto' = next === 'auto' ? 'auto' : isValidClearingMethodId(next) ? next : 'auto';
      setBasinClearingMethodState(clean);
      try {
        if (clean === 'auto') localStorage.removeItem(basinMethodKey);
        else localStorage.setItem(basinMethodKey, clean);
      } catch {
        /* ignore */
      }
      const eng = basinEngineRef.current;
      if (eng) {
        if (clean === 'auto') {
          eng.setPreferredClearingMethod(eng.getHudState().mode, 'auto');
        } else {
          const spec = getClearingMethodById(clean);
          if (spec) eng.setPreferredClearingMethod(spec.mode, spec.id);
        }
      }
    },
    [basinMethodKey],
  );
  const notifyBasinHud = useCallback((hud: BasinHudState | null) => {
    setBasinHud(hud);
  }, []);
  const registerBasinEngine = useCallback((engine: FooterBasinEngine | null) => {
    basinEngineRef.current = engine;
    if (engine) {
      setBasinHud(engine.getHudState());
    } else {
      setBasinHud(null);
    }
  }, []);
  const motionControllerRef = useRef<DeviceMotionController | null>(null);
  const [simulatedTiltDeg, setSimulatedTiltDegState] = useState<number | null>(() => readQueryParams().tilt);
  const [motionStatus, setMotionStatus] = useState<{ active: boolean; permission: MotionPermissionState }>(() => ({
    active: simulatedTiltDeg !== null ? true : DEFAULT_MOTION_STATE.active,
    permission: DEFAULT_MOTION_STATE.permission,
  }));
  useEffect(() => {
    const ctrl = new DeviceMotionController();
    motionControllerRef.current = ctrl;
    ctrl.start();
    const unsub = ctrl.subscribe((st) => {
      setMotionStatus((prev) =>
        prev.active === st.active && prev.permission === st.permission
          ? prev
          : { active: st.active, permission: st.permission },
      );
    });
    return () => {
      unsub();
      ctrl.stop();
      if (motionControllerRef.current === ctrl) {
        motionControllerRef.current = null;
      }
    };
  }, []);
  useEffect(() => {
    motionControllerRef.current?.setSimulatedTilt(simulatedTiltDeg);
  }, [simulatedTiltDeg]);
  const setSimulatedTiltDeg = useCallback((deg: number | null) => {
    if (deg === null || !Number.isFinite(deg)) {
      setSimulatedTiltDegState(null);
    } else {
      setSimulatedTiltDegState(Math.max(-180, Math.min(180, Math.round(deg))));
    }
  }, []);
  const getDeviceMotion = useCallback((): MotionPhysicsState => {
    return motionControllerRef.current?.getState() ?? DEFAULT_MOTION_STATE;
  }, []);
  const requestDeviceMotionPermission = useCallback(async (): Promise<MotionPermissionState> => {
    return (await motionControllerRef.current?.requestPermission()) ?? 'unsupported';
  }, []);
  const dispatchBasinClear = useCallback((methodId?: ClearingMethodId) => {
    if (motionControllerRef.current && motionControllerRef.current.getState().permission === 'prompt') {
      void motionControllerRef.current.requestPermission();
    }
    const eng = basinEngineRef.current;
    if (!eng) return;
    const reduce = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    if (reduce) {
      eng.clearInstantReducedMotion();
      return;
    }
    eng.triggerClear(methodId);
  }, []);
  const dispatchBasinFill = useCallback((kind: DemoFillKind) => {
    if (motionControllerRef.current && motionControllerRef.current.getState().permission === 'prompt') {
      void motionControllerRef.current.requestPermission();
    }
    basinEngineRef.current?.triggerDemoFill(kind);
  }, []);
  const [sloughSignal, setSloughSignal] = useState(0);
  const triggerSlough = useCallback(() => {
    setSloughSignal((c) => c + 1);
  }, []);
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
  const frostAssetsVersion = useSyncExternalStore(
    subscribeFrostAssets,
    getFrostAssetsVersion,
    () => 0,
  );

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

  const setIntensityOverride = useCallback(
    (next: number | 'auto') => {
      setMode('auto');
      const val =
        next === 'auto' ? 'auto' : Math.max(0.05, Math.min(1, Number(next.toFixed(3))));
      setIntensityOverrideState(val);
      try {
        if (val === 'auto') sessionStorage.removeItem(intensityPreviewKey);
        else sessionStorage.setItem(intensityPreviewKey, String(val));
      } catch {
        /* ignore */
      }
    },
    [setMode, intensityPreviewKey],
  );

  const setHumidityOverride = useCallback(
    (next: number | 'auto') => {
      setMode('auto');
      const val = next === 'auto' ? 'auto' : Math.max(20, Math.min(100, Math.round(next)));
      setHumidityOverrideState(val);
      try {
        if (val === 'auto') sessionStorage.removeItem(rhPreviewKey);
        else sessionStorage.setItem(rhPreviewKey, String(val));
      } catch {
        /* ignore */
      }
    },
    [setMode, rhPreviewKey],
  );

  const setWindDirOverride = useCallback(
    (next: number | 'auto') => {
      setMode('auto');
      const val = next === 'auto' ? 'auto' : ((Math.round(next) % 360) + 360) % 360;
      setWindDirOverrideState(val);
      try {
        if (val === 'auto') sessionStorage.removeItem(windDirPreviewKey);
        else sessionStorage.setItem(windDirPreviewKey, String(val));
      } catch {
        /* ignore */
      }
    },
    [setMode, windDirPreviewKey],
  );

  const setAerosolOverride = useCallback(
    (next: AerosolRegime | 'auto') => {
      setMode('auto');
      setAerosolOverrideState(next);
      try {
        if (next === 'auto') sessionStorage.removeItem(aerosolPreviewKey);
        else sessionStorage.setItem(aerosolPreviewKey, next);
      } catch {
        /* ignore */
      }
    },
    [setMode, aerosolPreviewKey],
  );

  const setOpticsOverride = useCallback(
    (next: OpticsOverride) => {
      setMode('auto');
      setOpticsOverrideState(next);
      try {
        if (next === 'auto') sessionStorage.removeItem(opticsPreviewKey);
        else sessionStorage.setItem(opticsPreviewKey, next);
      } catch {
        /* ignore */
      }
    },
    [setMode, opticsPreviewKey],
  );

  const resetOverrides = useCallback(() => {
    setMode('auto');
    setWxOverrideState('auto');
    setPowerOverrideState('auto');
    setIntensityOverrideState('auto');
    setHumidityOverrideState('auto');
    setWindDirOverrideState('auto');
    setAerosolOverrideState('auto');
    setOpticsOverrideState('auto');
    setEventOverridesState('auto');
    setHolidayDisplayOverride('auto');
    setBadgeDismissed(false);
    try {
      sessionStorage.removeItem(wxPreviewKey);
      sessionStorage.removeItem(powerPreviewKey);
      sessionStorage.removeItem(intensityPreviewKey);
      sessionStorage.removeItem(rhPreviewKey);
      sessionStorage.removeItem(windDirPreviewKey);
      sessionStorage.removeItem(aerosolPreviewKey);
      sessionStorage.removeItem(opticsPreviewKey);
      sessionStorage.removeItem(eventPreviewKey);
      sessionStorage.removeItem(holidayDisplayKey);
      sessionStorage.removeItem(badgeDismissedKey);
    } catch {
      /* ignore */
    }
  }, [setMode, wxPreviewKey, powerPreviewKey, intensityPreviewKey, rhPreviewKey, windDirPreviewKey, aerosolPreviewKey, opticsPreviewKey, eventPreviewKey, holidayDisplayKey, badgeDismissedKey]);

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
  const slot = useMemo(() => getTimeSlot(now, location.lat, location.lon), [now, location.lat, location.lon]);

  const holidayContext = useMemo<HolidayContext>(() => {
    if (!enabled) {
      return {
        active: [],
        upcoming: [],
        related: [],
        seasonLabel: '',
      };
    }
    return detectHolidayContext(
      now,
      eventOverrides,
      nightOverride,
      location.timeZone,
      holidayCategories ? { categories: holidayCategories } : undefined,
    );
  }, [enabled, now, eventOverrides, nightOverride, location.timeZone, holidayCategories]);

  const activeEvents = holidayContext.active;
  const upcomingEvents = holidayContext.upcoming;
  const relatedEvents = holidayContext.related;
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
    () => deriveLiveWeatherAndPower(weather, activeEvents, { holidayWintryBoost }),
    [weather, activeEvents, holidayWintryBoost],
  );

  const condition: WeatherCondition = useMemo(() => {
    if (!enabled) return 'clear';
    if (wxOverride !== 'auto') return wxOverride;
    return liveDerived.condition;
  }, [enabled, wxOverride, liveDerived.condition]);

  const intensity: number = useMemo(() => {
    if (!enabled) return 0;
    if (intensityOverride !== 'auto') return intensityOverride;
    if (powerOverride !== 'auto') return defaultIntensityForPower(powerOverride);
    if (wxOverride !== 'auto') return defaultIntensityForPower(2);
    return liveDerived.intensity;
  }, [enabled, intensityOverride, powerOverride, wxOverride, liveDerived.intensity]);

  const rarity: WeatherRarity = useMemo(() => classifyRarity(intensity), [intensity]);

  const power: PowerLevel = useMemo(() => {
    if (!enabled) return 1;
    if (intensityOverride !== 'auto') {
      return intensity >= 0.84 ? 4 : intensity >= 0.56 ? 3 : intensity >= 0.28 ? 2 : 1;
    }
    if (powerOverride !== 'auto') return powerOverride;
    if (wxOverride !== 'auto') return 2;
    return liveDerived.power;
  }, [enabled, intensityOverride, intensity, powerOverride, wxOverride, liveDerived.power]);

  const isDayForLabel = weather.available
    ? weather.isDay !== false
    : slot !== 'night' && slot !== 'pre-dawn' && slot !== 'dusk';
  const tierLabel = useMemo(
    () => (enabled ? getTierLabel(condition, power, isDayForLabel) : 'Off'),
    [enabled, condition, power, isDayForLabel],
  );

  const surface = useMemo(() => {
    if (!enabled) return { frostPower: 0 as const, glazePower: 0 as const, frostLevel: 0 };
    if (wxOverride === 'auto' && powerOverride === 'auto' && intensityOverride === 'auto') {
      return {
        frostPower: liveDerived.frostPower,
        glazePower: liveDerived.glazePower,
        frostLevel: liveDerived.frostLevel,
      };
    }
    return computeOverrideSurface(condition, power, intensity);
  }, [enabled, wxOverride, powerOverride, intensityOverride, liveDerived, condition, power, intensity]);

  const frost: FrostState = useMemo(() => {
    const baseWind = weather.windMph ?? 6;
    const simWind =
      condition === 'tornado'
        ? Math.max(baseWind, 55 + power * 18)
        : condition === 'hurricane'
          ? Math.max(baseWind, 68 + power * 19)
          : condition === 'blizzard'
            ? Math.max(baseWind, 38 + power * 8)
            : condition === 'sandstorm'
              ? Math.max(baseWind, 30 + power * 9)
              : condition === 'wildfire'
                ? Math.max(baseWind, 18 + power * 6)
                : condition === 'volcanic_ash'
                  ? Math.max(baseWind, 10 + power * 4)
                  : condition === 'wind'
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
      snowing: condition === 'snow' || condition === 'blizzard' || condition === 'sleet',
      windMph: simWind,
    };
  }, [enabled, surface.frostPower, surface.frostLevel, tierLabel, condition, power, weather.windMph]);

  const effectiveTempF = useMemo(() => {
    if (wxOverride === 'auto' && weather.available && typeof weather.tempF === 'number') {
      return weather.tempF;
    }
    if (condition === 'snow' || condition === 'blizzard' || condition === 'freezing_rain' || condition === 'sleet') {
      return (condition === 'blizzard' ? 22 : 31) - intensity * 26;
    }
    if (condition === 'frost' || condition === 'freezing_fog') {
      return 44 - intensity * 52;
    }
    if (condition === 'heat' || condition === 'wildfire' || condition === 'sandstorm') {
      return (condition === 'wildfire' ? 88 : 84) + intensity * 22;
    }
    if (condition === 'hurricane') {
      return 79 + intensity * 6;
    }
    return 57;
  }, [wxOverride, weather.available, weather.tempF, condition, intensity]);

  const humidityPct: number = useMemo(() => {
    if (humidityOverride !== 'auto') return humidityOverride;
    if (wxOverride === 'auto' && weather.available && typeof weather.humidity === 'number') {
      return Math.max(5, Math.min(100, Math.round(weather.humidity)));
    }
    switch (condition) {
      case 'fog':
        return 95;
      case 'freezing_fog':
      case 'hurricane':
        return 94;
      case 'freezing_rain':
      case 'rain':
      case 'tornado':
        return 90;
      case 'storm':
      case 'hail':
        return 89;
      case 'blizzard':
        return 86;
      case 'snow':
      case 'sleet':
        return 84;
      case 'frost':
        return 82;
      case 'heat':
        return 76;
      case 'haze':
        return 74;
      case 'cloudy':
        return 68;
      case 'volcanic_ash':
        return 58;
      case 'wildfire':
        return 22;
      case 'sandstorm':
        return 18;
      default:
        return 52;
    }
  }, [humidityOverride, wxOverride, weather.available, weather.humidity, condition]);

  const humidity: HumidityAtmosphere = useMemo(
    () => computeHumidityAtmosphere(effectiveTempF, humidityPct, frost.windMph),
    [effectiveTempF, humidityPct, frost.windMph],
  );

  const windDirectionDeg = useMemo(() => {
    if (windDirOverride !== 'auto') return windDirOverride;
    if (wxOverride === 'auto' && weather.available && typeof weather.windDirectionDeg === 'number') {
      return weather.windDirectionDeg;
    }
    return liveDerived.windDirectionDeg;
  }, [windDirOverride, wxOverride, weather.available, weather.windDirectionDeg, liveDerived.windDirectionDeg]);

  const aerosolRegime: AerosolRegime = useMemo(() => {
    if (aerosolOverride !== 'auto') return aerosolOverride;
    if (wxOverride === 'auto' && weather.available) return liveDerived.aerosolRegime;
    if (condition === 'wildfire') return 'wildfire_smoke';
    if (condition === 'sandstorm') return 'blowing_dust';
    if (condition === 'volcanic_ash') return 'volcanic_ash';
    if (condition === 'haze') return intensity >= 0.72 ? 'wildfire_smoke' : 'urban_haze';
    return 'none';
  }, [aerosolOverride, wxOverride, weather.available, liveDerived.aerosolRegime, condition, intensity]);

  const solar: SolarPosition = useMemo(
    () => computeSolarPosition(now, location.lat, location.lon),
    [now, location.lat, location.lon],
  );
  const lunar: LunarPosition = useMemo(
    () => computeLunarPosition(now, location.lat, location.lon),
    [now, location.lat, location.lon],
  );

  const pressureHpa =
    wxOverride === 'auto' && weather.available && typeof weather.surfacePressureHpa === 'number'
      ? weather.surfacePressureHpa
      : liveDerived.pressureHpa;

  const tempC = useMemo(() => fahrenheitToCelsius(effectiveTempF), [effectiveTempF]);

  const secondaryHazards: SecondaryHazard[] = useMemo(() => {
    const set = new Set<SecondaryHazard>(wxOverride === 'auto' && weather.available ? liveDerived.secondaryHazards : []);
    if (aerosolRegime === 'wildfire_smoke') set.add('wildfire_smoke');
    else if (aerosolRegime === 'blowing_dust') set.add('blowing_dust');
    else if (aerosolRegime === 'pollen') set.add('pollen_drift');
    if ((condition === 'snow' || condition === 'blizzard' || condition === 'sleet') && frost.windMph >= 22) {
      set.add('blowing_snow');
    }
    if (frost.windMph >= 18 && condition !== 'wind' && condition !== 'tornado' && condition !== 'hurricane') {
      set.add('high_wind');
    }
    if (condition === 'wildfire') set.add('ember_fall');
    if (condition === 'tornado') set.add('tornado_watch');
    if (condition === 'hurricane') set.add('cyclone_surge');
    if (tempC <= -8 && !solar.isDay && frost.windMph < 12) set.add('light_pillars');
    return [...set];
  }, [wxOverride, weather.available, liveDerived.secondaryHazards, aerosolRegime, condition, frost.windMph, tempC, solar.isDay]);

  const cloudCoverPct = useMemo(() => {
    if (wxOverride === 'auto' && weather.available && typeof weather.cloudCover === 'number') {
      return weather.cloudCover;
    }
    if (condition === 'blizzard' || condition === 'hurricane' || condition === 'tornado' || condition === 'volcanic_ash') {
      return 95;
    }
    if (condition === 'cloudy' || condition === 'fog' || condition === 'freezing_fog' || condition === 'storm' || condition === 'snow') {
      return 86;
    }
    if (condition === 'rain' || condition === 'freezing_rain' || condition === 'hail' || condition === 'sleet') {
      return 74;
    }
    if (condition === 'wildfire' || condition === 'sandstorm') {
      return 55;
    }
    return 18;
  }, [wxOverride, weather.available, weather.cloudCover, condition]);

  const shortwaveWm2 = useMemo(() => {
    if (wxOverride === 'auto' && weather.available && typeof weather.shortwaveWm2 === 'number') {
      return weather.shortwaveWm2;
    }
    if (!solar.isDay) return 0;
    return Math.round(Math.max(0, Math.sin((Math.max(0, solar.elevationDeg) * Math.PI) / 180) * 860 * (1 - (cloudCoverPct / 100) * 0.72)));
  }, [wxOverride, weather.available, weather.shortwaveWm2, solar.isDay, solar.elevationDeg, cloudCoverPct]);
  const air: AirProperties = useMemo(
    () => computeAirProperties(tempC, pressureHpa, humidityPct),
    [tempC, pressureHpa, humidityPct],
  );

  const wetBulbF = useMemo(
    () => Number(celsiusToFahrenheit(computeWetBulbC(tempC, humidityPct)).toFixed(1)),
    [tempC, humidityPct],
  );

  const radCooling = useMemo(
    () =>
      computeSurfaceRadiativeCooling({
        tempF: effectiveTempF,
        rhPct: humidityPct,
        cloudCoverPct,
        windMph: frost.windMph,
        shortwaveWm2,
        isDay: solar.isDay,
      }),
    [effectiveTempF, humidityPct, cloudCoverPct, frost.windMph, shortwaveWm2, solar.isDay],
  );

  const thermal: ThermalIndices = useMemo(
    () => computeThermalIndices(effectiveTempF, humidityPct, frost.windMph, shortwaveWm2),
    [effectiveTempF, humidityPct, frost.windMph, shortwaveWm2],
  );

  const visibilityKm = useMemo(() => {
    if (wxOverride === 'auto' && weather.available && typeof weather.visibilityM === 'number') {
      return Number(Math.max(0.05, weather.visibilityM / 1000).toFixed(2));
    }
    if (condition === 'blizzard') {
      return Number(Math.max(0.08, 0.9 - intensity * 0.75).toFixed(2));
    }
    if (condition === 'sandstorm' || condition === 'volcanic_ash' || condition === 'wildfire') {
      return Number(Math.max(0.12, 2.4 - intensity * 2.1).toFixed(2));
    }
    if (condition === 'fog' || condition === 'freezing_fog') {
      return Number(Math.max(0.12, 1.4 - intensity * 1.15).toFixed(2));
    }
    if (condition === 'snow' && intensity >= 0.72) {
      return Number(Math.max(0.18, 2.2 - intensity * 1.8).toFixed(2));
    }
    if (condition === 'haze' || aerosolRegime === 'wildfire_smoke' || aerosolRegime === 'blowing_dust') {
      return Number(Math.max(0.8, 10 - intensity * 8).toFixed(2));
    }
    return 16;
  }, [wxOverride, weather.available, weather.visibilityM, condition, intensity, aerosolRegime]);

  const skyPalette: PhysicalSkyPalette = useMemo(
    () =>
      computePhysicalSkyPalette({
        solarElevDeg: solar.elevationDeg,
        rhPct: humidityPct,
        cloudCoverPct,
        lunarIllumination: lunar.illumination,
        isSmoke: aerosolRegime === 'wildfire_smoke',
        isDust: aerosolRegime === 'blowing_dust',
      }),
    [solar.elevationDeg, humidityPct, cloudCoverPct, lunar.illumination, aerosolRegime],
  );

  const optics: OpticalPhenomena = useMemo(() => {
    const base = computeOpticalPhenomena({
      solarElevDeg: solar.elevationDeg,
      lunarElevDeg: lunar.elevationDeg,
      lunarIllumination: lunar.illumination,
      lat: location.lat,
      cloudCoverPct,
      tempC,
      isRaining: condition === 'rain' || condition === 'storm' || condition === 'hurricane',
      isFreezingFog: condition === 'freezing_fog',
      isFrost: condition === 'frost' || condition === 'snow' || condition === 'blizzard',
      kpIndex: weather.kpIndex,
      date: now,
    });
    if (opticsOverride === 'none') {
      return { rainbowStrength: 0, iceHaloStrength: 0, auroraStrength: 0, crepuscularStrength: 0, lightPillarStrength: 0, meteorShower: null };
    }
    if (opticsOverride === 'rainbow') {
      return { ...base, rainbowStrength: 0.9 };
    }
    if (opticsOverride === 'halo') {
      return { ...base, iceHaloStrength: 0.9 };
    }
    if (opticsOverride === 'aurora') {
      return { ...base, auroraStrength: 0.92 };
    }
    return base;
  }, [solar.elevationDeg, lunar.elevationDeg, lunar.illumination, location.lat, cloudCoverPct, tempC, condition, weather.kpIndex, now, opticsOverride]);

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
    root.setAttribute('data-wfx-rarity', enabled ? rarity : 'off');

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

    applyProceduralSurfaceAssets(root, surfMode, surfPower, isDark, spectralSeed, {
      hideStaticSnowTile: condition === 'snow' || condition === 'sleet',
    });

    if (enabled && surface.frostPower > 0) {
      const lv = Math.max(0.05, Math.min(1, surface.frostLevel));
      const curvedLv = Math.pow(lv, 1.25);
      const rimOp = lv < 0.14 ? 0 : Math.min(0.98, 0.06 + curvedLv * 0.92);
      const cornerOp = Math.min(0.96, 0.08 + curvedLv * 0.88);
      const borderOp = Math.min(0.78, 0.08 + curvedLv * 0.7);
      root.setAttribute('data-wfx-frost', 'on');
      root.style.setProperty('--wfx-frost-level', lv.toFixed(3));
      root.style.setProperty('--wfx-frost-rim-op', rimOp.toFixed(3));
      root.style.setProperty('--wfx-frost-corner-op', cornerOp.toFixed(3));
      root.style.setProperty('--wfx-frost-border-op', borderOp.toFixed(3));
    } else {
      root.removeAttribute('data-wfx-frost');
      root.style.removeProperty('--wfx-frost-level');
      root.style.removeProperty('--wfx-frost-rim-op');
      root.style.removeProperty('--wfx-frost-corner-op');
      root.style.removeProperty('--wfx-frost-border-op');
    }

    if (enabled && surface.glazePower > 0) {
      const glOp = Math.min(0.95, 0.16 + Math.pow(intensity, 1.15) * 0.79);
      root.setAttribute('data-wfx-glaze', 'on');
      root.style.setProperty('--wfx-glaze-op', glOp.toFixed(3));
    } else {
      root.removeAttribute('data-wfx-glaze');
      root.style.removeProperty('--wfx-glaze-op');
    }

    if (enabled && surface.frostPower === 0 && humidity.condensationIndex >= 0.14) {
      root.setAttribute('data-wfx-humidity', humidity.regime);
      root.style.setProperty('--wfx-humidity-op', (0.14 + humidity.condensationIndex * 0.44).toFixed(3));
    } else {
      root.removeAttribute('data-wfx-humidity');
      root.style.removeProperty('--wfx-humidity-op');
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
  }, [enabled, condition, power, intensity, rarity, surface.frostPower, surface.glazePower, surface.frostLevel, humidity.regime, humidity.condensationIndex, activeEvents, isDark, spectralSeed, holidayDisplay, frostAssetsVersion]);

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
      intensity,
      rarity,
      tierLabel,
      frostPower: surface.frostPower,
      glazePower: surface.glazePower,
      frost,
      humidityPct,
      humidity,
      humidityOverride,
      setHumidityOverride,
      effectiveTempF,
      wetBulbF,
      surfaceTempF: radCooling.surfaceTempF,
      radiativeCoolingF: radCooling.radiativeCoolingF,
      visibilityKm,
      windDirectionDeg,
      windDirOverride,
      setWindDirOverride,
      aerosolRegime,
      aerosolOverride,
      setAerosolOverride,
      opticsOverride,
      setOpticsOverride,
      secondaryHazards,
      solar,
      lunar,
      skyPalette,
      optics,
      thermal,
      air,
      specialEvent,
      activeEvents,
      holidayContext,
      upcomingEvents,
      relatedEvents,
      performanceSetting: perfSnap.setting,
      performanceTier: perfSnap.tier,
      performanceProfile: perfSnap.profile,
      hardwareCaps: perfSnap.caps,
      setPerformanceSetting,
      performanceGovernor,
      grad,
      enabled,
      mode,
      wxOverride,
      powerOverride,
      intensityOverride,
      eventOverride,
      eventOverrides,
      setMode,
      setWxOverride,
      setPowerOverride,
      setIntensityOverride,
      setEventOverride,
      setEventOverrides,
      toggleEventOverride,
      resetOverrides,
      spectralSeed,
      randomizeSpectralSeed,
      sloughSignal,
      triggerSlough,
      holidayDisplay,
      setHolidayDisplay,
      badgeDismissed,
      dismissBadge,
      registerBasinSink,
      emitBasinDeposit,
      basinLevel,
      setBasinLevel,
      basinHud,
      notifyBasinHud,
      registerBasinEngine,
      basinClearingMethod,
      setBasinClearingMethod,
      dispatchBasinClear,
      dispatchBasinFill,
      getDeviceMotion,
      deviceMotionActive: motionStatus.active,
      deviceMotionPermission: motionStatus.permission,
      requestDeviceMotionPermission,
      simulatedTiltDeg,
      setSimulatedTiltDeg,
      demoMode,
      commercialLicenseKey,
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
      intensity,
      rarity,
      tierLabel,
      surface.frostPower,
      surface.glazePower,
      frost,
      humidityPct,
      humidity,
      humidityOverride,
      setHumidityOverride,
      effectiveTempF,
      wetBulbF,
      radCooling.surfaceTempF,
      radCooling.radiativeCoolingF,
      visibilityKm,
      windDirectionDeg,
      windDirOverride,
      setWindDirOverride,
      aerosolRegime,
      aerosolOverride,
      setAerosolOverride,
      opticsOverride,
      setOpticsOverride,
      secondaryHazards,
      solar,
      lunar,
      skyPalette,
      optics,
      thermal,
      air,
      specialEvent,
      activeEvents,
      holidayContext,
      upcomingEvents,
      relatedEvents,
      perfSnap.setting,
      perfSnap.tier,
      perfSnap.profile,
      perfSnap.caps,
      setPerformanceSetting,
      performanceGovernor,
      grad,
      enabled,
      mode,
      wxOverride,
      powerOverride,
      intensityOverride,
      eventOverride,
      eventOverrides,
      setMode,
      setWxOverride,
      setPowerOverride,
      setIntensityOverride,
      setEventOverride,
      setEventOverrides,
      toggleEventOverride,
      resetOverrides,
      spectralSeed,
      randomizeSpectralSeed,
      sloughSignal,
      triggerSlough,
      holidayDisplay,
      setHolidayDisplay,
      badgeDismissed,
      dismissBadge,
      registerBasinSink,
      emitBasinDeposit,
      basinLevel,
      setBasinLevel,
      basinHud,
      notifyBasinHud,
      registerBasinEngine,
      basinClearingMethod,
      setBasinClearingMethod,
      dispatchBasinClear,
      dispatchBasinFill,
      getDeviceMotion,
      motionStatus.active,
      motionStatus.permission,
      requestDeviceMotionPermission,
      simulatedTiltDeg,
      setSimulatedTiltDeg,
      demoMode,
      commercialLicenseKey,
    ],
  );

  const resolvedHostConfig = useMemo<HostLocationConfig>(
    () =>
      hostLocation ?? {
        name: location.name ?? 'Local Weather',
        lat: location.lat,
        lon: location.lon,
        timeZone: location.timeZone,
      },
    [hostLocation, location.lat, location.lon, location.name, location.timeZone],
  );

  return (
    <LocationProvider
      hostLocation={resolvedHostConfig}
      enableViewerLocation={enableViewerLocation}
      proxyUrl={proxyUrl}
      storagePrefix={storagePrefix}
      mergeRadiusMiles={mergeRadiusMiles}
      disableRemoteLookup={disableLocationLookup ?? disableRemoteWeather}
    >
      <AtmosphereReactContext.Provider value={value}>
        {children}
      </AtmosphereReactContext.Provider>
    </LocationProvider>
  );
}

export function useOptionalAtmosphere(): AtmosphereContextValue | null {
  return useContext(AtmosphereReactContext);
}

export function useAtmosphere(): AtmosphereContextValue {
  const ctx = useContext(AtmosphereReactContext);
  if (!ctx) throw new Error('useAtmosphere must be used inside <AtmosphereProvider>');
  return ctx;
}
