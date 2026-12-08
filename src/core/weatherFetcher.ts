import type { TelemetrySample } from './weatherCatalog';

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
}

type RawWeatherPayload = {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    apparent_temperature?: number;
    cloud_cover?: number;
    precipitation?: number;
    rain?: number;
    showers?: number;
    snowfall?: number;
    is_day?: number;
  };
};

export interface WeatherSample extends TelemetrySample {
  fetchedAt?: number | undefined;
}

/**
 * Fetch live weather telemetry from optional server proxy or Open-Meteo directly.
 */
export async function fetchLiveWeather(opts: WeatherFetchOptions): Promise<WeatherSample | null> {
  const timeout = opts.timeoutMs ?? 8000;
  let payload: RawWeatherPayload | null = null;

  if (opts.proxyUrl) {
    try {
      const ctl = new AbortController();
      const timer = globalThis.setTimeout(() => ctl.abort(), timeout);
      const r = await fetch(opts.proxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'weather', lat: opts.lat, lon: opts.lon }),
        signal: ctl.signal,
      });
      globalThis.clearTimeout(timer);
      if (r.ok && (r.headers.get('Content-Type') || '').includes('application/json')) {
        const j = (await r.json()) as RawWeatherPayload;
        if (j.current) payload = j;
      }
    } catch {
      /* fall through to Open-Meteo */
    }
  }

  if (!payload) {
    try {
      const ctl = new AbortController();
      const timer = globalThis.setTimeout(() => ctl.abort(), timeout);
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${opts.lat}&longitude=${opts.lon}` +
        `&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,apparent_temperature,cloud_cover,precipitation,rain,showers,snowfall,is_day` +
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
  const c = payload.current;
  return {
    available: typeof c.temperature_2m === 'number',
    tempF: typeof c.temperature_2m === 'number' ? Math.round(c.temperature_2m) : undefined,
    feelsF: typeof c.apparent_temperature === 'number' ? Math.round(c.apparent_temperature) : undefined,
    windMph: typeof c.wind_speed_10m === 'number' ? Math.round(c.wind_speed_10m) : undefined,
    windGustsMph: typeof c.wind_gusts_10m === 'number' ? Math.round(c.wind_gusts_10m) : undefined,
    precipMm: typeof c.precipitation === 'number' ? c.precipitation : undefined,
    rainMm: typeof c.rain === 'number' ? c.rain : undefined,
    showersMm: typeof c.showers === 'number' ? c.showers : undefined,
    snowfallCm: typeof c.snowfall === 'number' ? c.snowfall : undefined,
    cloudCover: typeof c.cloud_cover === 'number' ? Math.round(c.cloud_cover) : undefined,
    humidity: typeof c.relative_humidity_2m === 'number' ? Math.round(c.relative_humidity_2m) : undefined,
    code: typeof c.weather_code === 'number' ? c.weather_code : undefined,
    isDay: c.is_day === 1,
    fetchedAt: Date.now(),
  };
}
