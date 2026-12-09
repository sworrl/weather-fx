// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Dual-location engine for Weather-FX:
 *  - Hosting location resolution (explicit coords, proxy endpoint, or place query)
 *  - Viewer location pipeline (session override, host LAN check, multi-source GeoIP
 *    consensus with timezone drift detection, GPS w/ coarse fallback & reverse
 *    geocoding, and ZIP/City manual override).
 */

export type LocationSource =
  | 'lan'
  | 'gps'
  | 'manual'
  | 'consensus'
  | 'ip'
  | 'configured'
  | 'geocoded';

export type LocationConfidence = 'high' | 'medium' | 'low';

export type GeoPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface GeoCandidate {
  source: string;
  lat: number;
  lon: number;
  city?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
  postal?: string | undefined;
  timezone?: string | undefined;
  org?: string | undefined;
  priority?: number | undefined;
}

export interface ResolvedLocation {
  name: string;
  shortName?: string | undefined;
  city: string;
  region: string;
  country: string;
  postal?: string | undefined;
  abbr: string;
  lat: number;
  lon: number;
  timeZone?: string | undefined;
  isPrecise: boolean;
  isVpn: boolean;
  org: string;
  source: LocationSource;
  confidence: LocationConfidence;
  accuracyM?: number | undefined;
  uncertain?: boolean | undefined;
}

export interface HostLocationConfig {
  name?: string | undefined;
  shortName?: string | undefined;
  city?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
  postal?: string | undefined;
  lat?: number | undefined;
  lon?: number | undefined;
  timeZone?: string | undefined;
  query?: string | undefined;
  autoDetect?: boolean | undefined;
}

export function validCoords(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  if (Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6) return false;
  return true;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371.0;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function haversineMiles(a: GeoPoint, b: GeoPoint): number {
  return haversineKm(a, b) * 0.621371;
}

const VPN_HOSTING_HINTS = [
  'digitalocean',
  'amazon',
  'aws',
  'microsoft',
  'azure',
  'google cloud',
  'gcp',
  'oracle cloud',
  'linode',
  'vultr',
  'ovh',
  'hetzner',
  'm247',
  'datapacket',
  'privax',
  'nordvpn',
  'expressvpn',
  'mullvad',
  'protonvpn',
  'ipvanish',
  'surfshark',
  'purevpn',
  'cyberghost',
  'tunnelbear',
  'private internet access',
  'pia',
  'windscribe',
  'hidemyass',
  'vpn.',
  'proxy',
  'datacenter',
  'data center',
  'cloudflare',
  'fastly',
  'akamai',
  'leaseweb',
  'choopa',
  'colocation',
];

export function looksLikeVpn(org: string): boolean {
  const s = org.toLowerCase();
  return VPN_HOSTING_HINTS.some((hint) => s.includes(hint));
}

const CITY_ABBR: Record<string, string> = {
  Austin: 'AUS',
  Albuquerque: 'ABQ',
  Pittsburgh: 'PIT',
  Dravosburg: 'DRA',
  Philadelphia: 'PHL',
  Cleveland: 'CLE',
  Columbus: 'CMH',
  Cincinnati: 'CVG',
  Wheeling: 'WHE',
  Morgantown: 'MGW',
  Steubenville: 'STB',
  Charleston: 'CRW',
  'New York': 'NYC',
  Brooklyn: 'BKN',
  'Los Angeles': 'LAX',
  'San Francisco': 'SFO',
  Chicago: 'CHI',
  Boston: 'BOS',
  Denver: 'DEN',
  Seattle: 'SEA',
  Phoenix: 'PHX',
  Houston: 'HOU',
  Dallas: 'DFW',
  'San Antonio': 'SAT',
  Miami: 'MIA',
  Atlanta: 'ATL',
  London: 'LON',
  Tokyo: 'TYO',
  Paris: 'PAR',
  Berlin: 'BER',
};

const US_STATE_ABBR: Record<string, string> = {
  Alabama: 'AL',
  Alaska: 'AK',
  Arizona: 'AZ',
  Arkansas: 'AR',
  California: 'CA',
  Colorado: 'CO',
  Connecticut: 'CT',
  Delaware: 'DE',
  Florida: 'FL',
  Georgia: 'GA',
  Hawaii: 'HI',
  Idaho: 'ID',
  Illinois: 'IL',
  Indiana: 'IN',
  Iowa: 'IA',
  Kansas: 'KS',
  Kentucky: 'KY',
  Louisiana: 'LA',
  Maine: 'ME',
  Maryland: 'MD',
  Massachusetts: 'MA',
  Michigan: 'MI',
  Minnesota: 'MN',
  Mississippi: 'MS',
  Missouri: 'MO',
  Montana: 'MT',
  Nebraska: 'NE',
  Nevada: 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  Ohio: 'OH',
  Oklahoma: 'OK',
  Oregon: 'OR',
  Pennsylvania: 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  Tennessee: 'TN',
  Texas: 'TX',
  Utah: 'UT',
  Vermont: 'VT',
  Virginia: 'VA',
  Washington: 'WA',
  'West Virginia': 'WV',
  Wisconsin: 'WI',
  Wyoming: 'WY',
  'District of Columbia': 'DC',
  'American Samoa': 'AS',
  Guam: 'GU',
  'Northern Mariana Islands': 'MP',
  'Puerto Rico': 'PR',
  'U.S. Virgin Islands': 'VI',
};

export function formatCityRegion(city: string, region: string, country: string): string {
  const cUp = country.toUpperCase();
  const regionShort = cUp === 'US' ? (US_STATE_ABBR[region] ?? region) : region;
  if (city && regionShort) return `${city}, ${regionShort}`;
  if (city) return city;
  if (regionShort) return regionShort;
  return 'Your area';
}

export function abbreviateCity(city: string, country: string): string {
  if (!city) return country || 'YOU';
  if (CITY_ABBR[city]) return CITY_ABBR[city]!;
  const cleaned = city.replace(/^(St|Mt|Ft)\.\s+/i, '');
  const words = cleaned.trim().split(/\s+/);
  if (words.length > 1) {
    return words
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
  }
  return cleaned.slice(0, 3).toUpperCase();
}

export function timezoneMismatch(ipTz: string | undefined): boolean {
  if (!ipTz) return false;
  try {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!localTz) return false;
    return (
      localTz !== ipTz &&
      localTz.split('/')[0] === 'America' &&
      ipTz.split('/')[0] === 'America'
    );
  } catch {
    return false;
  }
}

export function resolveGeoConsensus(rawCandidates: readonly GeoCandidate[]): ResolvedLocation | null {
  const valid = rawCandidates
    .filter((c) => validCoords(c.lat, c.lon))
    .sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10));

  if (valid.length === 0) return null;

  const buildResult = (
    primary: GeoCandidate,
    lat: number,
    lon: number,
    source: LocationSource,
    baseConfidence: LocationConfidence,
    uncertain: boolean,
  ): ResolvedLocation => {
    const city = primary.city ?? '';
    const region = primary.region ?? '';
    const country = (primary.country || 'US').toUpperCase();
    const org = primary.org ?? '';
    const tzDrift = timezoneMismatch(primary.timezone);
    const finalUncertain = uncertain || tzDrift;
    let confidence = baseConfidence;
    if (tzDrift && confidence === 'high') confidence = 'low';
    else if (tzDrift && confidence === 'medium') confidence = 'low';

    return {
      name: formatCityRegion(city, region, country),
      city,
      region,
      country,
      postal: primary.postal,
      abbr: abbreviateCity(city, country),
      lat,
      lon,
      timeZone: primary.timezone,
      isPrecise: false,
      isVpn: looksLikeVpn(org),
      org,
      source,
      confidence,
      uncertain: finalUncertain,
    };
  };

  if (valid.length === 1) {
    return buildResult(valid[0]!, valid[0]!.lat, valid[0]!.lon, 'ip', 'medium', false);
  }

  // Pairwise consensus within 120 km
  const CLOSE_KM = 120;
  let bestCluster: GeoCandidate[] = [];
  for (let i = 0; i < valid.length; i++) {
    const a = valid[i]!;
    const cluster = [a];
    for (let j = 0; j < valid.length; j++) {
      if (i === j) continue;
      if (haversineKm(a, valid[j]!) <= CLOSE_KM) {
        cluster.push(valid[j]!);
      }
    }
    if (cluster.length > bestCluster.length) {
      bestCluster = cluster;
    }
  }

  if (bestCluster.length >= 2) {
    const sorted = bestCluster.slice().sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10));
    const lead = sorted.find((c) => Boolean(c.city)) ?? sorted[0]!;
    const avgLat = sorted.reduce((s, c) => s + c.lat, 0) / sorted.length;
    const avgLon = sorted.reduce((s, c) => s + c.lon, 0) / sorted.length;
    const allAgreed = sorted.length === valid.length;
    return buildResult(
      lead,
      avgLat,
      avgLon,
      'consensus',
      allAgreed ? 'high' : 'medium',
      false,
    );
  }

  // Providers disagree widely: prefer highest-priority candidate with uncertain = true
  const fallback = valid[0]!;
  return buildResult(fallback, fallback.lat, fallback.lon, 'ip', 'low', true);
}

export function shouldMergeHostAndViewer(
  host: ResolvedLocation | null,
  viewer: ResolvedLocation | null,
  mergeRadiusMiles = 1.5,
): boolean {
  if (!host || !viewer) return false;
  if (viewer.source === 'lan') return true;
  if (host.postal && viewer.postal && host.postal.slice(0, 5) === viewer.postal.slice(0, 5)) {
    return true;
  }
  if (
    host.city &&
    viewer.city &&
    host.city.trim().toLowerCase() === viewer.city.trim().toLowerCase() &&
    host.region.trim().toLowerCase() === viewer.region.trim().toLowerCase() &&
    haversineMiles(host, viewer) <= 12
  ) {
    return true;
  }
  return haversineMiles(host, viewer) <= mergeRadiusMiles;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<T | null> {
  try {
    const ctl = new AbortController();
    const timer = globalThis.setTimeout(() => ctl.abort(), timeoutMs);
    const r = await fetch(url, { ...init, signal: ctl.signal });
    globalThis.clearTimeout(timer);
    if (!r.ok) return null;
    const ct = r.headers.get('Content-Type') || '';
    if (!ct.includes('application/json') && !ct.includes('text/javascript')) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export async function detectHostLan(proxyUrl?: string, timeoutMs = 4000): Promise<boolean> {
  if (!proxyUrl) return false;
  const j = await fetchJsonWithTimeout<{ onLan?: boolean }>(
    proxyUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'network_status' }),
    },
    timeoutMs,
  );
  return j?.onLan === true;
}

export async function detectViewerIpLocation(
  opts: { proxyUrl?: string | undefined; timeoutMs?: number | undefined } = {},
): Promise<ResolvedLocation | null> {
  const timeoutMs = opts.timeoutMs ?? 6000;

  if (opts.proxyUrl) {
    const j = await fetchJsonWithTimeout<{
      loc?: string;
      city?: string;
      region?: string;
      country?: string;
      postal?: string;
      org?: string;
      source?: string;
      timezone?: string;
      confidence?: LocationConfidence;
      accuracy_m?: number;
      uncertain?: boolean;
    }>(
      opts.proxyUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ipinfo' }),
      },
      timeoutMs,
    );
    if (j?.loc) {
      const [latS, lonS] = String(j.loc).split(',');
      const lat = parseFloat(latS ?? '');
      const lon = parseFloat(lonS ?? '');
      if (validCoords(lat, lon)) {
        const city = j.city ?? '';
        const region = j.region ?? '';
        const country = (j.country || 'US').toUpperCase();
        const org = j.org ?? '';
        const src: LocationSource = j.source === 'lan' ? 'lan' : 'consensus';
        const tzDrift = timezoneMismatch(j.timezone);
        let confidence: LocationConfidence = j.confidence ?? 'medium';
        if (tzDrift && confidence === 'high') confidence = 'low';
        return {
          name: formatCityRegion(city, region, country),
          city,
          region,
          country,
          postal: j.postal,
          abbr: abbreviateCity(city, country),
          lat,
          lon,
          timeZone: j.timezone,
          isPrecise: src === 'lan',
          isVpn: src !== 'lan' && looksLikeVpn(org),
          org,
          source: src,
          confidence,
          accuracyM: typeof j.accuracy_m === 'number' ? j.accuracy_m : undefined,
          uncertain: Boolean(j.uncertain) || tzDrift,
        };
      }
    }
  }

  // Client-side multi-source consensus (ipwho.is + ipinfo.io) when no proxy or proxy failed
  const [whoRes, infoRes] = await Promise.all([
    fetchJsonWithTimeout<{
      success?: boolean;
      latitude?: number;
      longitude?: number;
      city?: string;
      region?: string;
      country_code?: string;
      postal?: string;
      timezone?: { id?: string };
      connection?: { isp?: string; org?: string };
    }>('https://ipwho.is/', undefined, timeoutMs),
    fetchJsonWithTimeout<{
      loc?: string;
      city?: string;
      region?: string;
      country?: string;
      postal?: string;
      timezone?: string;
      org?: string;
    }>('https://ipinfo.io/json', undefined, timeoutMs),
  ]);

  const candidates: GeoCandidate[] = [];
  if (whoRes && whoRes.success !== false && whoRes.latitude != null && whoRes.longitude != null) {
    candidates.push({
      source: 'ipwho.is',
      lat: whoRes.latitude,
      lon: whoRes.longitude,
      city: whoRes.city,
      region: whoRes.region,
      country: whoRes.country_code,
      postal: whoRes.postal,
      timezone: whoRes.timezone?.id,
      org: whoRes.connection?.org || whoRes.connection?.isp,
      priority: 2,
    });
  }
  if (infoRes?.loc) {
    const [latS, lonS] = infoRes.loc.split(',');
    const lat = parseFloat(latS ?? '');
    const lon = parseFloat(lonS ?? '');
    if (validCoords(lat, lon)) {
      candidates.push({
        source: 'ipinfo.io',
        lat,
        lon,
        city: infoRes.city,
        region: infoRes.region,
        country: infoRes.country,
        postal: infoRes.postal,
        timezone: infoRes.timezone,
        org: infoRes.org,
        priority: 1,
      });
    }
  }

  return resolveGeoConsensus(candidates);
}

export async function reverseGeocodeCoords(
  lat: number,
  lon: number,
  opts: { proxyUrl?: string | undefined; timeoutMs?: number | undefined } = {},
): Promise<{
  city: string;
  region: string;
  country: string;
  postal?: string | undefined;
  name: string;
} | null> {
  const timeoutMs = opts.timeoutMs ?? 6000;

  if (opts.proxyUrl) {
    const j = await fetchJsonWithTimeout<{
      ok?: boolean;
      city?: string;
      region?: string;
      country?: string;
      postal?: string;
      name?: string;
    }>(
      opts.proxyUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reverse_geocode', lat, lon }),
      },
      timeoutMs,
    );
    if (j?.ok) {
      const city = j.city ?? '';
      const region = j.region ?? '';
      const country = j.country || 'US';
      return {
        city,
        region,
        country,
        postal: j.postal,
        name: j.name || formatCityRegion(city, region, country),
      };
    }
  }

  const bdc = await fetchJsonWithTimeout<{
    city?: string;
    locality?: string;
    principalSubdivision?: string;
    countryCode?: string;
    postcode?: string;
  }>(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
    undefined,
    timeoutMs,
  );
  if (!bdc) return null;
  const city = bdc.city || bdc.locality || '';
  const region = bdc.principalSubdivision || '';
  const country = (bdc.countryCode || 'US').toUpperCase();
  if (!city && !region) return null;
  return {
    city,
    region,
    country,
    postal: bdc.postcode,
    name: formatCityRegion(city, region, country),
  };
}

export async function geocodePlaceQuery(
  query: string,
  opts: { proxyUrl?: string | undefined; timeoutMs?: number | undefined } = {},
): Promise<ResolvedLocation | null> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;
  const timeoutMs = opts.timeoutMs ?? 6000;

  if (opts.proxyUrl) {
    const j = await fetchJsonWithTimeout<{
      ok?: boolean;
      lat?: number;
      lon?: number;
      city?: string;
      region?: string;
      country?: string;
      postal?: string;
      name?: string;
    }>(
      opts.proxyUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'geocode_place', query: trimmed }),
      },
      timeoutMs,
    );
    if (j?.ok && j.lat != null && j.lon != null && validCoords(j.lat, j.lon)) {
      const city = j.city ?? '';
      const region = j.region ?? '';
      const country = (j.country || 'US').toUpperCase();
      return {
        name: j.name || formatCityRegion(city, region, country),
        city,
        region,
        country,
        postal: j.postal,
        abbr: abbreviateCity(city, country),
        lat: j.lat,
        lon: j.lon,
        isPrecise: true,
        isVpn: false,
        org: '',
        source: 'manual',
        confidence: 'high',
        accuracyM: 2000,
        uncertain: false,
      };
    }
  }

  // US 5-digit ZIP lookup via zippopotam.us
  const zipMatch = /^(\d{5})(?:-\d{4})?$/.exec(trimmed);
  if (zipMatch) {
    const z = await fetchJsonWithTimeout<{
      'post code'?: string;
      'country abbreviation'?: string;
      places?: {
        'place name'?: string;
        state?: string;
        'state abbreviation'?: string;
        latitude?: string;
        longitude?: string;
      }[];
    }>(`https://api.zippopotam.us/us/${zipMatch[1]}`, undefined, timeoutMs);
    const place = z?.places?.[0];
    if (place?.latitude && place?.longitude) {
      const lat = parseFloat(place.latitude);
      const lon = parseFloat(place.longitude);
      if (validCoords(lat, lon)) {
        const city = place['place name'] ?? '';
        const region = place['state abbreviation'] || place.state || '';
        const country = (z?.['country abbreviation'] || 'US').toUpperCase();
        return {
          name: formatCityRegion(city, region, country),
          city,
          region,
          country,
          postal: zipMatch[1],
          abbr: abbreviateCity(city, country),
          lat,
          lon,
          isPrecise: true,
          isVpn: false,
          org: '',
          source: 'manual',
          confidence: 'high',
          accuracyM: 2000,
          uncertain: false,
        };
      }
    }
  }

  // Open-Meteo forward geocoding fallback (works globally, CORS-friendly, no key)
  const searchName = trimmed.split(',')[0]!.trim();
  const om = await fetchJsonWithTimeout<{
    results?: {
      name?: string;
      latitude?: number;
      longitude?: number;
      admin1?: string;
      country_code?: string;
      timezone?: string;
      postcodes?: string[];
    }[];
  }>(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(searchName)}&count=5&language=en&format=json`,
    undefined,
    timeoutMs,
  );
  const hits = om?.results ?? [];
  if (hits.length === 0) return null;

  // Prefer hit matching state/region hint if user supplied "Austin, TX"
  const regionHint = trimmed.includes(',') ? trimmed.split(',').slice(1).join(',').trim().toLowerCase() : '';
  const hit =
    (regionHint
      ? hits.find((h) => {
          const a = (h.admin1 ?? '').toLowerCase();
          const abbr = (US_STATE_ABBR[h.admin1 ?? ''] ?? '').toLowerCase();
          return a.includes(regionHint) || abbr === regionHint;
        })
      : undefined) ?? hits[0]!;

  if (hit.latitude == null || hit.longitude == null || !validCoords(hit.latitude, hit.longitude)) {
    return null;
  }
  const city = hit.name ?? '';
  const region = hit.admin1 ?? '';
  const country = (hit.country_code || 'US').toUpperCase();
  return {
    name: formatCityRegion(city, region, country),
    city,
    region,
    country,
    postal: hit.postcodes?.[0],
    abbr: abbreviateCity(city, country),
    lat: hit.latitude,
    lon: hit.longitude,
    timeZone: hit.timezone,
    isPrecise: true,
    isVpn: false,
    org: '',
    source: 'manual',
    confidence: 'high',
    accuracyM: 2500,
    uncertain: false,
  };
}

export async function resolveHostLocation(
  config: HostLocationConfig | undefined,
  opts: { proxyUrl?: string | undefined; timeoutMs?: number | undefined } = {},
): Promise<ResolvedLocation | null> {
  if (config && config.lat != null && config.lon != null && validCoords(config.lat, config.lon)) {
    const city = config.city || (config.name ? config.name.split(',')[0]!.trim() : '');
    const region =
      config.region ||
      (config.name && config.name.includes(',') ? config.name.split(',')[1]!.trim() : '');
    const country = (config.country || 'US').toUpperCase();
    return {
      name: config.name || formatCityRegion(city, region, country),
      shortName: config.shortName,
      city,
      region,
      country,
      postal: config.postal,
      abbr: config.shortName || abbreviateCity(city, country),
      lat: config.lat,
      lon: config.lon,
      timeZone: config.timeZone,
      isPrecise: true,
      isVpn: false,
      org: '',
      source: 'configured',
      confidence: 'high',
    };
  }

  if (opts.proxyUrl) {
    const j = await fetchJsonWithTimeout<{
      ok?: boolean;
      name?: string;
      shortName?: string;
      city?: string;
      region?: string;
      country?: string;
      postal?: string;
      lat?: number;
      lon?: number;
      timeZone?: string;
    }>(
      opts.proxyUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'host_location' }),
      },
      opts.timeoutMs ?? 5000,
    );
    if (j?.lat != null && j?.lon != null && validCoords(j.lat, j.lon)) {
      const city = j.city ?? '';
      const region = j.region ?? '';
      const country = (j.country || 'US').toUpperCase();
      return {
        name: j.name || formatCityRegion(city, region, country),
        shortName: j.shortName,
        city,
        region,
        country,
        postal: j.postal,
        abbr: j.shortName || abbreviateCity(city, country),
        lat: j.lat,
        lon: j.lon,
        timeZone: j.timeZone,
        isPrecise: true,
        isVpn: false,
        org: '',
        source: 'configured',
        confidence: 'high',
      };
    }
  }

  if (config?.query) {
    const found = await geocodePlaceQuery(config.query, opts);
    if (found) {
      return {
        ...found,
        name: config.name || found.name,
        shortName: config.shortName,
        abbr: config.shortName || found.abbr,
        source: 'geocoded',
      };
    }
  }

  return null;
}
