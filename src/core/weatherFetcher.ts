import type { TelemetrySample, WeatherAlertSummary } from './weatherCatalog';

export interface WeatherLocationConfig {
  lat: number;
  lon: number;
  name?: string | undefined;
  timeZone?: string | undefined;
}

export interface WeatherFetchOptions extends WeatherLocationConfig {
  /** Optional server-side proxy URL receiving POST { action: 'weather', lat, lon }. */
  proxyUrl?: string | undefined;
  timeoutMs?: number | undefined;
  /** Disable fail-soft Air Quality & Pollen lookup. Default: false. */
  disableAirQuality?: boolean | undefined;
  /** Disable fail-soft NOAA SWPC geomagnetic Kp-index aurora lookup. Default: false. */
  disableSpaceWeather?: boolean | undefined;
  /** Disable fail-soft US NWS severe weather alerts lookup. Default: false. */
  disableAlerts?: boolean | undefined;
}

type RawWeatherPayload = {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    wind_direction_10m?: number;
    surface_pressure?: number;
    pressure_msl?: number;
    visibility?: number;
    shortwave_radiation?: number;
    uv_index?: number;
    vapour_pressure_deficit?: number;
    apparent_temperature?: number;
    cloud_cover?: number;
    precipitation?: number;
    rain?: number;
    showers?: number;
    snowfall?: number;
    is_day?: number;
  };
  hourly?: {
    cape?: (number | null)[];
    freezing_level_height?: (number | null)[];
  };
};

type RawAirQualityPayload = {
  current?: {
    pm2_5?: number;
    pm10?: number;
    dust?: number;
    us_aqi?: number;
    alder_pollen?: number;
    birch_pollen?: number;
    grass_pollen?: number;
    ragweed_pollen?: number;
  };
};

export interface WeatherSample extends TelemetrySample {
  fetchedAt?: number | undefined;
}

let cachedKpIndex: { value: number; fetchedAt: number } | null = null;

const WEATHER_CACHE_DEFAULT_MAX_AGE_MS = 3 * 3600_000;
const PROXY_MEMO_TTL_MS = 60_000;

interface CachedEntry<T> {
  savedAt: number;
  value: T;
}

const proxyInFlight = new Map<string, Promise<(RawWeatherPayload & RawForecastPayload) | null>>();
const proxyMemo = new Map<string, { savedAt: number; value: RawWeatherPayload & RawForecastPayload }>();

function cacheKey(kind: 'fc' | 'lw', lat: number, lon: number): string {
  return `wfx-cache:${kind}:${lat.toFixed(3)},${lon.toFixed(3)}`;
}

function readCache<T>(kind: 'fc' | 'lw', lat: number, lon: number, maxAgeMs: number): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(cacheKey(kind, lat, lon));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry<T>;
    if (!parsed || typeof parsed.savedAt !== 'number' || parsed.value == null) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

function writeCache<T>(kind: 'fc' | 'lw', lat: number, lon: number, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const entry: CachedEntry<T> = { savedAt: Date.now(), value };
    localStorage.setItem(cacheKey(kind, lat, lon), JSON.stringify(entry));
  } catch {
    /* ignore storage quota/access errors */
  }
}

export function readCachedLiveWeather(
  lat: number,
  lon: number,
  maxAgeMs = WEATHER_CACHE_DEFAULT_MAX_AGE_MS,
): WeatherSample | null {
  const v = readCache<WeatherSample>('lw', lat, lon, maxAgeMs);
  return v && typeof v === 'object' && 'available' in v ? v : null;
}

export function readCachedForecast(
  lat: number,
  lon: number,
  maxAgeMs = WEATHER_CACHE_DEFAULT_MAX_AGE_MS,
): ForecastBundle | null {
  const v = readCache<ForecastBundle>('fc', lat, lon, maxAgeMs);
  return v && v.current && Array.isArray(v.daily) ? v : null;
}

function withGrace<T>(promise: Promise<T>, graceMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, graceMs);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

async function fetchProxyWeatherRaw(
  proxyUrl: string,
  lat: number,
  lon: number,
  timeoutMs: number,
): Promise<(RawWeatherPayload & RawForecastPayload) | null> {
  const key = `${proxyUrl}|${lat.toFixed(3)},${lon.toFixed(3)}`;
  const now = Date.now();
  const memo = proxyMemo.get(key);
  if (memo && now - memo.savedAt < PROXY_MEMO_TTL_MS) {
    return memo.value;
  }
  const existing = proxyInFlight.get(key);
  if (existing) return existing;

  const flight = (async () => {
    try {
      const ctl = new AbortController();
      const timer = globalThis.setTimeout(() => ctl.abort(), timeoutMs);
      const r = await fetch(proxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'weather', lat, lon }),
        signal: ctl.signal,
      });
      globalThis.clearTimeout(timer);
      if (r.ok && (r.headers.get('Content-Type') || '').includes('application/json')) {
        const j = (await r.json()) as RawWeatherPayload & RawForecastPayload;
        if (j?.current) {
          proxyMemo.set(key, { savedAt: Date.now(), value: j });
          return j;
        }
      }
    } catch {
      /* fall through to Open-Meteo */
    } finally {
      proxyInFlight.delete(key);
    }
    return null;
  })();

  proxyInFlight.set(key, flight);
  return flight;
}

async function fetchNoaaKpIndex(timeoutMs: number): Promise<number | undefined> {
  const now = Date.now();
  if (cachedKpIndex && now - cachedKpIndex.fetchedAt < 15 * 60_000) {
    return cachedKpIndex.value;
  }
  try {
    const ctl = new AbortController();
    const timer = globalThis.setTimeout(() => ctl.abort(), Math.min(timeoutMs, 3500));
    const res = await fetch('https://services.swpc.noaa.gov/json/planetary_k_index_1m.json', {
      signal: ctl.signal,
    });
    globalThis.clearTimeout(timer);
    if (!res.ok) return undefined;
    const rows = (await res.json()) as { kp_index?: number; estimated_kp?: number }[];
    if (!Array.isArray(rows) || rows.length === 0) return undefined;
    const latest = rows[rows.length - 1];
    const kp = typeof latest?.kp_index === 'number' ? latest.kp_index : latest?.estimated_kp;
    if (typeof kp === 'number' && Number.isFinite(kp)) {
      cachedKpIndex = { value: Number(kp.toFixed(2)), fetchedAt: now };
      return cachedKpIndex.value;
    }
  } catch {
    /* fail-soft: space weather is optional */
  }
  return undefined;
}

type RawNwsAlertsPayload = {
  features?: {
    properties?: {
      event?: string;
      severity?: string;
      headline?: string;
      expires?: string;
    };
  }[];
};

function normalizeAlertSeverity(raw?: string): WeatherAlertSummary['severity'] {
  if (raw === 'Extreme' || raw === 'Severe' || raw === 'Moderate' || raw === 'Minor') return raw;
  return 'Unknown';
}

async function fetchNwsAlerts(lat: number, lon: number, timeoutMs: number): Promise<WeatherAlertSummary[] | undefined> {
  // NWS /alerts/active covers US states, territories & adjacent waters
  if (lat < 17 || lat > 72 || lon < -180 || lon > -64) return undefined;
  try {
    const ctl = new AbortController();
    const timer = globalThis.setTimeout(() => ctl.abort(), Math.min(timeoutMs, 3500));
    const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(3)},${lon.toFixed(3)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/geo+json' },
      signal: ctl.signal,
    });
    globalThis.clearTimeout(timer);
    if (!res.ok) return undefined;
    const j = (await res.json()) as RawNwsAlertsPayload;
    if (!Array.isArray(j.features) || j.features.length === 0) return undefined;
    const seen = new Set<string>();
    const out: WeatherAlertSummary[] = [];
    for (const f of j.features) {
      const p = f.properties;
      if (!p?.event) continue;
      if (seen.has(p.event)) continue;
      seen.add(p.event);
      out.push({
        event: p.event,
        severity: normalizeAlertSeverity(p.severity),
        headline: p.headline,
        expires: p.expires,
      });
      if (out.length >= 4) break;
    }
    return out.length > 0 ? out : undefined;
  } catch {
    /* fail-soft: alerts are optional */
  }
  return undefined;
}

/**
 * Fetch live weather telemetry (and fail-soft Air Quality / Pollen) from optional
 * server proxy or Open-Meteo directly.
 */
export async function fetchLiveWeather(opts: WeatherFetchOptions): Promise<WeatherSample | null> {
  const timeout = opts.timeoutMs ?? 8000;
  let payload: RawWeatherPayload | null = null;

  const aqPromise: Promise<RawAirQualityPayload | null> = !opts.disableAirQuality
    ? (async () => {
        try {
          const ctl = new AbortController();
          const timer = globalThis.setTimeout(() => ctl.abort(), Math.min(timeout, 5000));
          const aqUrl =
            `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${opts.lat}&longitude=${opts.lon}` +
            `&current=pm2_5,pm10,dust,us_aqi,alder_pollen,birch_pollen,grass_pollen,ragweed_pollen`;
          const r = await fetch(aqUrl, { signal: ctl.signal });
          globalThis.clearTimeout(timer);
          if (r.ok) {
            const j = (await r.json()) as RawAirQualityPayload;
            if (j.current) return j;
          }
        } catch {
          /* fail-soft: air quality is optional */
        }
        return null;
      })()
    : Promise.resolve(null);

  const kpPromise: Promise<number | undefined> = !opts.disableSpaceWeather
    ? fetchNoaaKpIndex(timeout)
    : Promise.resolve(undefined);
  const alertsPromise: Promise<WeatherAlertSummary[] | undefined> = !opts.disableAlerts
    ? fetchNwsAlerts(opts.lat, opts.lon, timeout)
    : Promise.resolve(undefined);

  if (opts.proxyUrl) {
    const j = await fetchProxyWeatherRaw(opts.proxyUrl, opts.lat, opts.lon, timeout);
    if (j?.current) payload = j;
  }

  if (!payload) {
    try {
      const ctl = new AbortController();
      const timer = globalThis.setTimeout(() => ctl.abort(), timeout);
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${opts.lat}&longitude=${opts.lon}` +
        `&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,surface_pressure,pressure_msl,visibility,shortwave_radiation,uv_index,vapour_pressure_deficit,apparent_temperature,cloud_cover,precipitation,rain,showers,snowfall,is_day` +
        `&hourly=cape,freezing_level_height&forecast_hours=1` +
        `&temperature_unit=fahrenheit&wind_speed_unit=mph`;
      const r = await fetch(url, { signal: ctl.signal });
      globalThis.clearTimeout(timer);
      if (r.ok) {
        const j = (await r.json()) as RawWeatherPayload;
        if (j.current) payload = j;
      }
    } catch {
      return null;
    }
  }

  if (!payload?.current) return null;
  const [aqPayload, kpIndex, alerts] = await Promise.all([
    withGrace(aqPromise, 700, null),
    withGrace(kpPromise, 700, undefined),
    withGrace(alertsPromise, 700, undefined),
  ]);
  const c = payload.current;
  const h = payload.hourly;
  const aq = aqPayload?.current;

  const cape0 = h?.cape?.[0];
  const fl0 = h?.freezing_level_height?.[0];
  const pollenSum =
    (typeof aq?.alder_pollen === 'number' ? aq.alder_pollen : 0) +
    (typeof aq?.birch_pollen === 'number' ? aq.birch_pollen : 0) +
    (typeof aq?.grass_pollen === 'number' ? aq.grass_pollen : 0) +
    (typeof aq?.ragweed_pollen === 'number' ? aq.ragweed_pollen : 0);

  const sample: WeatherSample = {
    available: typeof c.temperature_2m === 'number',
    tempF: typeof c.temperature_2m === 'number' ? Math.round(c.temperature_2m) : undefined,
    feelsF: typeof c.apparent_temperature === 'number' ? Math.round(c.apparent_temperature) : undefined,
    windMph: typeof c.wind_speed_10m === 'number' ? Math.round(c.wind_speed_10m) : undefined,
    windGustsMph: typeof c.wind_gusts_10m === 'number' ? Math.round(c.wind_gusts_10m) : undefined,
    windDirectionDeg: typeof c.wind_direction_10m === 'number' ? Math.round(c.wind_direction_10m) : undefined,
    surfacePressureHpa: typeof c.surface_pressure === 'number' ? c.surface_pressure : undefined,
    pressureMslHpa: typeof c.pressure_msl === 'number' ? c.pressure_msl : undefined,
    visibilityM: typeof c.visibility === 'number' ? c.visibility : undefined,
    shortwaveWm2: typeof c.shortwave_radiation === 'number' ? c.shortwave_radiation : undefined,
    uvIndex: typeof c.uv_index === 'number' ? c.uv_index : undefined,
    vpdHpa: typeof c.vapour_pressure_deficit === 'number' ? c.vapour_pressure_deficit * 10 : undefined,
    capeJKg: typeof cape0 === 'number' ? cape0 : undefined,
    freezingLevelM: typeof fl0 === 'number' ? fl0 : undefined,
    pm25UgM3: typeof aq?.pm2_5 === 'number' ? aq.pm2_5 : undefined,
    pm10UgM3: typeof aq?.pm10 === 'number' ? aq.pm10 : undefined,
    dustUgM3: typeof aq?.dust === 'number' ? aq.dust : undefined,
    usAqi: typeof aq?.us_aqi === 'number' ? aq.us_aqi : undefined,
    pollenGrainsM3: pollenSum > 0 ? Math.round(pollenSum) : undefined,
    precipMm: typeof c.precipitation === 'number' ? c.precipitation : undefined,
    rainMm: typeof c.rain === 'number' ? c.rain : undefined,
    showersMm: typeof c.showers === 'number' ? c.showers : undefined,
    snowfallCm: typeof c.snowfall === 'number' ? c.snowfall : undefined,
    cloudCover: typeof c.cloud_cover === 'number' ? Math.round(c.cloud_cover) : undefined,
    humidity: typeof c.relative_humidity_2m === 'number' ? Math.round(c.relative_humidity_2m) : undefined,
    code: typeof c.weather_code === 'number' ? c.weather_code : undefined,
    isDay: c.is_day === 1,
    kpIndex,
    alerts,
    fetchedAt: Date.now(),
  };
  writeCache('lw', opts.lat, opts.lon, sample);
  return sample;
}

export type WmoIconKind =
  | 'clear_day'
  | 'clear_night'
  | 'mostly_clear_day'
  | 'mostly_clear_night'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'shower'
  | 'rain'
  | 'freezing_rain'
  | 'light_snow'
  | 'heavy_snow'
  | 'thunderstorm';

export interface WmoDescriptor {
  kind: WmoIconKind;
  gifFile: string;
  label: string;
}

const WMO_MAP: Record<number, { kind: WmoIconKind; gifFile: string; label: string }> = {
  0: { kind: 'clear_day', gifFile: 'Sunny.gif', label: 'Clear' },
  1: { kind: 'mostly_clear_day', gifFile: 'Mostly-Clear.gif', label: 'Mainly Clear' },
  2: { kind: 'partly_cloudy', gifFile: 'Partly-Cloudy.gif', label: 'Partly Cloudy' },
  3: { kind: 'cloudy', gifFile: 'Cloudy.gif', label: 'Cloudy' },
  45: { kind: 'fog', gifFile: 'Cloudy.gif', label: 'Fog' },
  48: { kind: 'fog', gifFile: 'Cloudy.gif', label: 'Rime Fog' },
  51: { kind: 'shower', gifFile: 'Shower.gif', label: 'Light Drizzle' },
  53: { kind: 'shower', gifFile: 'Shower.gif', label: 'Drizzle' },
  55: { kind: 'rain', gifFile: 'Rain.gif', label: 'Dense Drizzle' },
  56: { kind: 'freezing_rain', gifFile: 'Freezing-Rain.gif', label: 'Freezing Drizzle' },
  57: { kind: 'freezing_rain', gifFile: 'Freezing-Rain.gif', label: 'Heavy Freezing Drizzle' },
  61: { kind: 'shower', gifFile: 'Shower.gif', label: 'Slight Rain' },
  63: { kind: 'rain', gifFile: 'Rain.gif', label: 'Rain' },
  65: { kind: 'rain', gifFile: 'Rain.gif', label: 'Heavy Rain' },
  66: { kind: 'freezing_rain', gifFile: 'Freezing-Rain.gif', label: 'Freezing Rain' },
  67: { kind: 'freezing_rain', gifFile: 'Freezing-Rain.gif', label: 'Heavy Freezing Rain' },
  71: { kind: 'light_snow', gifFile: 'Light-Snow.gif', label: 'Light Snow' },
  73: { kind: 'light_snow', gifFile: 'Light-Snow.gif', label: 'Snow' },
  75: { kind: 'heavy_snow', gifFile: 'Heavy-Snow.gif', label: 'Heavy Snow' },
  77: { kind: 'light_snow', gifFile: 'Light-Snow.gif', label: 'Snow Grains' },
  80: { kind: 'shower', gifFile: 'Shower.gif', label: 'Rain Showers' },
  81: { kind: 'rain', gifFile: 'Rain.gif', label: 'Rain Showers' },
  82: { kind: 'rain', gifFile: 'Rain.gif', label: 'Violent Showers' },
  85: { kind: 'light_snow', gifFile: 'Light-Snow.gif', label: 'Snow Showers' },
  86: { kind: 'heavy_snow', gifFile: 'Heavy-Snow.gif', label: 'Heavy Snow Showers' },
  95: { kind: 'thunderstorm', gifFile: 'Thunderstorm.gif', label: 'Thunderstorm' },
  96: { kind: 'thunderstorm', gifFile: 'Thunderstorm.gif', label: 'Thunderstorm w/ Hail' },
  99: { kind: 'thunderstorm', gifFile: 'Thunderstorm.gif', label: 'Severe Thunderstorm' },
};

export function describeWmoCode(code: number, isDay?: boolean): WmoDescriptor {
  const base = WMO_MAP[code] ?? { kind: 'clear_day' as const, gifFile: 'Sunny.gif', label: 'Fair' };
  if (isDay === false) {
    if (code === 0) return { kind: 'clear_night', gifFile: 'Clear.gif', label: base.label };
    if (code === 1) return { kind: 'mostly_clear_night', gifFile: 'Mostly-Clear.gif', label: base.label };
  }
  return base;
}

export interface ForecastCurrent {
  tempF: number;
  code: number;
  humidity?: number | undefined;
  wind?: number | undefined;
  feels?: number | undefined;
  uv?: number | undefined;
  precipMm?: number | undefined;
  isDay?: boolean | undefined;
}

export interface ForecastDay {
  date: string;
  day: string;
  dateShort: string;
  codeMax: number;
  max: number;
  min: number;
}

export interface ForecastBundle {
  current: ForecastCurrent;
  daily: ForecastDay[];
  fetchedAt: number;
}

type RawForecastPayload = {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    apparent_temperature?: number;
    uv_index?: number;
    precipitation?: number;
    is_day?: number;
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
  };
};

/**
 * Fetch 7-day forecast + current conditions for the WeatherPill/WeatherStar screens.
 * Tries optional server proxy first and falls back directly to Open-Meteo.
 */
export async function fetchForecastWeather(opts: {
  lat: number;
  lon: number;
  proxyUrl?: string | undefined;
  timeoutMs?: number | undefined;
}): Promise<ForecastBundle | null> {
  const timeout = opts.timeoutMs ?? 8000;
  let j: RawForecastPayload | null = null;

  if (opts.proxyUrl) {
    const d = await fetchProxyWeatherRaw(opts.proxyUrl, opts.lat, opts.lon, timeout);
    if (d?.current && d.daily) j = d;
  }

  if (!j) {
    try {
      const ctl = new AbortController();
      const timer = globalThis.setTimeout(() => ctl.abort(), timeout);
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${opts.lat}&longitude=${opts.lon}` +
        `&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m,apparent_temperature,uv_index,precipitation,is_day` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
        `&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=8`;
      const r = await fetch(url, { signal: ctl.signal });
      globalThis.clearTimeout(timer);
      if (r.ok) {
        const d = (await r.json()) as RawForecastPayload;
        if (d.current && d.daily) j = d;
      }
    } catch {
      return null;
    }
  }

  if (!j?.current || !j.daily?.time || !j.daily.weather_code || !j.daily.temperature_2m_max || !j.daily.temperature_2m_min) {
    return null;
  }

  let code = typeof j.current.weather_code === 'number' ? j.current.weather_code : 0;
  const precipMm = j.current.precipitation;
  if (precipMm && precipMm > 0.05 && (code <= 3 || code === 45 || code === 48)) {
    code = 63;
  }

  const bundle: ForecastBundle = {
    current: {
      tempF: Math.round(j.current.temperature_2m ?? 60),
      code,
      humidity: j.current.relative_humidity_2m,
      wind: typeof j.current.wind_speed_10m === 'number' ? Math.round(j.current.wind_speed_10m) : undefined,
      feels: typeof j.current.apparent_temperature === 'number' ? Math.round(j.current.apparent_temperature) : undefined,
      uv: j.current.uv_index,
      precipMm,
      isDay: j.current.is_day === 1,
    },
    daily: j.daily.time.slice(1, 8).map((d, i) => ({
      date: d,
      day: new Date(d + 'T00:00:00')
        .toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
        .toUpperCase(),
      dateShort: new Date(d + 'T00:00:00').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
      codeMax: j.daily!.weather_code![i + 1] ?? 0,
      max: Math.round(j.daily!.temperature_2m_max![i + 1] ?? 60),
      min: Math.round(j.daily!.temperature_2m_min![i + 1] ?? 45),
    })),
    fetchedAt: Date.now(),
  };
  writeCache('fc', opts.lat, opts.lon, bundle);
  return bundle;
}
