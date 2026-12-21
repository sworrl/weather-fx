// SPDX-License-Identifier: AGPL-3.0-only

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  abbreviateCity,
  detectHostLan,
  detectViewerIpLocation,
  geocodePlaceQuery,
  haversineMiles,
  resolveHostLocation,
  reverseGeocodeCoords,
  shouldMergeHostAndViewer,
  validCoords,
  type GeoPermissionState,
  type HostLocationConfig,
  type ResolvedLocation,
} from '../core/locationEngine';

const OVERRIDE_TTL_MS = 6 * 3600 * 1000;
const LAST_VIEWER_TTL_MS = 24 * 3600 * 1000;
const LAST_LAN_TTL_MS = 24 * 3600 * 1000;

export interface LocationContextValue {
  host: ResolvedLocation | null;
  viewer: ResolvedLocation | null;
  distanceMiles: number | null;
  isNearHost: boolean;
  onHostLan: boolean;
  loadingHost: boolean;
  loadingViewer: boolean;
  locatingPrecise: boolean;
  preciseDenied: boolean;
  preciseError: string | null;
  permissionState: GeoPermissionState;
  proxyUrl?: string | undefined;
  requestPrecise: () => void;
  setManualLocation: (query: string) => Promise<{ ok: boolean; error?: string }>;
  clearViewerOverride: () => void;
  refreshLocations: () => void;
}

export interface LocationProviderProps {
  children: ReactNode;
  /** Hosting site location (explicit coords, city query, or proxy `host_location` lookup). */
  hostLocation?: HostLocationConfig | undefined;
  /** Detect viewer location via LAN / multi-source GeoIP consensus / GPS / manual override. Default: true. */
  enableViewerLocation?: boolean | undefined;
  /** Optional server-side backend proxy URL (e.g. '/backend/api.php'). Works client-only without one. */
  proxyUrl?: string | undefined;
  /** Storage key prefix. Default: 'wfx'. */
  storagePrefix?: string | undefined;
  /** Distance threshold in miles to merge Host and Viewer pills. Default: 1.5. */
  mergeRadiusMiles?: number | undefined;
  /** Disable remote GeoIP/geocode requests (useful in headless unit tests). Default: false. */
  disableRemoteLookup?: boolean | undefined;
}

const LocationReactContext = createContext<LocationContextValue | null>(null);

function loadSavedOverride(key: string): ResolvedLocation | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; location?: ResolvedLocation };
    if (!parsed.savedAt || !parsed.location) return null;
    if (Date.now() - parsed.savedAt > OVERRIDE_TTL_MS) {
      sessionStorage.removeItem(key);
      return null;
    }
    if (!validCoords(parsed.location.lat, parsed.location.lon)) return null;
    return parsed.location;
  } catch {
    return null;
  }
}

function saveOverride(key: string, loc: ResolvedLocation): void {
  try {
    sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), location: loc }));
  } catch {
    /* ignore */
  }
}

function clearSavedOverride(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function loadLastViewer(key: string): ResolvedLocation | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; location?: ResolvedLocation };
    if (!parsed.savedAt || !parsed.location) return null;
    if (Date.now() - parsed.savedAt > LAST_VIEWER_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    if (parsed.location.source === 'gps' || parsed.location.source === 'manual') return null;
    if (!validCoords(parsed.location.lat, parsed.location.lon)) return null;
    return parsed.location;
  } catch {
    return null;
  }
}

function saveLastViewer(key: string, loc: ResolvedLocation): void {
  if (loc.source === 'gps' || loc.source === 'manual') return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), location: loc }));
  } catch {
    /* ignore */
  }
}

function loadLastLan(key: string): boolean | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; onLan?: boolean };
    if (!parsed.savedAt || typeof parsed.onLan !== 'boolean') return null;
    if (Date.now() - parsed.savedAt > LAST_LAN_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.onLan;
  } catch {
    return null;
  }
}

function saveLastLan(key: string, onLan: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), onLan }));
  } catch {
    /* ignore */
  }
}

function getCurrentPositionOnce(opts: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, opts);
  });
}

function InnerLocationProvider({
  children,
  hostLocation,
  enableViewerLocation = true,
  proxyUrl,
  storagePrefix = 'wfx',
  mergeRadiusMiles = 1.5,
  disableRemoteLookup = false,
}: LocationProviderProps) {
  const overrideKey = `${storagePrefix}-loc-override`;
  const lastViewerKey = `${storagePrefix}-viewer-last`;
  const lanKey = `${storagePrefix}-onlan-last`;
  const [host, setHost] = useState<ResolvedLocation | null>(() => {
    if (hostLocation && hostLocation.lat != null && hostLocation.lon != null && validCoords(hostLocation.lat, hostLocation.lon)) {
      const city = hostLocation.city || (hostLocation.name ? hostLocation.name.split(',')[0]!.trim() : '');
      const region =
        hostLocation.region ||
        (hostLocation.name && hostLocation.name.includes(',') ? hostLocation.name.split(',')[1]!.trim() : '');
      const country = (hostLocation.country || 'US').toUpperCase();
      return {
        name: hostLocation.name || `${city}${region ? `, ${region}` : ''}`,
        shortName: hostLocation.shortName,
        city,
        region,
        country,
        postal: hostLocation.postal,
        abbr: hostLocation.shortName || abbreviateCity(city, country),
        lat: hostLocation.lat,
        lon: hostLocation.lon,
        timeZone: hostLocation.timeZone,
        isPrecise: true,
        isVpn: false,
        org: '',
        source: 'configured',
        confidence: 'high',
      };
    }
    return null;
  });
  const [viewer, setViewer] = useState<ResolvedLocation | null>(() =>
    enableViewerLocation ? (loadSavedOverride(overrideKey) ?? loadLastViewer(lastViewerKey)) : null,
  );
  const [loadingHostState, setLoadingHost] = useState<boolean>(
    () => Boolean(hostLocation?.query || hostLocation?.autoDetect),
  );
  const [loadingViewerState, setLoadingViewer] = useState<boolean>(
    () => !(loadSavedOverride(overrideKey) || loadLastViewer(lastViewerKey)),
  );
  const loadingHost = !disableRemoteLookup && loadingHostState;
  const loadingViewer = !disableRemoteLookup && enableViewerLocation && loadingViewerState;
  const [onHostLan, setOnHostLan] = useState<boolean>(() => loadLastLan(lanKey) ?? false);
  const [preciseDenied, setPreciseDenied] = useState(false);
  const [locatingPrecise, setLocatingPrecise] = useState(false);
  const [preciseError, setPreciseError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<GeoPermissionState>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported',
  );
  const activeGpsFlight = useRef(false);

  const runGpsFlow = useCallback(
    async (userInitiated: boolean) => {
      if (activeGpsFlight.current || !enableViewerLocation) return;
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setPermissionState('unsupported');
        setPreciseDenied(true);
        if (userInitiated) {
          setPreciseError('Your browser does not support location access. Enter a ZIP or city instead.');
        }
        return;
      }

      activeGpsFlight.current = true;
      setLocatingPrecise(true);
      setPreciseError(null);

      try {
        let pos: GeolocationPosition;
        try {
          pos = await getCurrentPositionOnce({
            enableHighAccuracy: true,
            timeout: 10_000,
            maximumAge: 60_000,
          });
        } catch (err) {
          const geoErr = err as GeolocationPositionError | undefined;
          if (geoErr?.code === 1) throw err;
          pos = await getCurrentPositionOnce({
            enableHighAccuracy: false,
            timeout: 8_000,
            maximumAge: 300_000,
          });
        }

        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        if (!validCoords(lat, lon)) throw new Error('Invalid coordinates');

        setPreciseDenied(false);
        setPermissionState('granted');

        const provisional: ResolvedLocation = {
          name: 'Pinpointing town...',
          city: '',
          region: '',
          country: 'US',
          abbr: 'GPS',
          lat,
          lon,
          isPrecise: true,
          isVpn: false,
          org: '',
          source: 'gps',
          confidence: 'high',
          accuracyM: Math.round(pos.coords.accuracy || 50),
          uncertain: false,
        };
        setViewer((prev) => ({
          ...provisional,
          name: prev?.source === 'gps' ? prev.name : provisional.name,
        }));
        setLoadingViewer(false);

        const resolved = !disableRemoteLookup ? await reverseGeocodeCoords(lat, lon, { proxyUrl }) : null;
        const finalLoc: ResolvedLocation = resolved
          ? {
              ...provisional,
              name: resolved.name,
              city: resolved.city,
              region: resolved.region,
              country: resolved.country,
              postal: resolved.postal,
              abbr: abbreviateCity(resolved.city, resolved.country),
            }
          : {
              ...provisional,
              name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
              abbr: 'GPS',
            };
        setViewer(finalLoc);
        saveOverride(overrideKey, finalLoc);
      } catch (err) {
        const geoErr = err as GeolocationPositionError | undefined;
        if (geoErr?.code === 1) {
          setPreciseDenied(true);
          setPermissionState('denied');
          if (userInitiated) {
            setPreciseError('Location permission blocked in browser settings. Enter a ZIP or city instead.');
          }
        } else if (userInitiated) {
          setPreciseError('Could not get a GPS fix right now. Try again or enter a ZIP or city.');
        }
      } finally {
        activeGpsFlight.current = false;
        setLocatingPrecise(false);
        setLoadingViewer(false);
      }
    },
    [disableRemoteLookup, enableViewerLocation, overrideKey, proxyUrl],
  );

  const refreshLocations = useCallback(() => {
    if (disableRemoteLookup) return;
    if (hostLocation) {
      setLoadingHost(true);
      void resolveHostLocation(hostLocation, { proxyUrl }).then((h) => {
        if (h) setHost(h);
        setLoadingHost(false);
      });
    }
    if (enableViewerLocation) {
      if (proxyUrl) {
        void detectHostLan(proxyUrl).then((onLan) => {
          saveLastLan(lanKey, onLan);
          setOnHostLan(onLan);
        });
      }
      const saved = loadSavedOverride(overrideKey);
      if (!saved) {
        void detectViewerIpLocation({ proxyUrl }).then((v) => {
          if (v) saveLastViewer(lastViewerKey, v);
          setViewer((cur) => (cur && (cur.source === 'gps' || cur.source === 'manual') ? cur : (v ?? cur)));
          setLoadingViewer(false);
        });
      }
    }
  }, [disableRemoteLookup, enableViewerLocation, hostLocation, lanKey, lastViewerKey, overrideKey, proxyUrl]);

  useEffect(() => {
    let mounted = true;
    if (disableRemoteLookup) {
      return () => {
        mounted = false;
      };
    }

    if (hostLocation) {
      void resolveHostLocation(hostLocation, { proxyUrl }).then((h) => {
        if (!mounted) return;
        if (h) setHost(h);
        setLoadingHost(false);
      });
    }

    if (enableViewerLocation) {
      if (proxyUrl) {
        void detectHostLan(proxyUrl).then((onLan) => {
          saveLastLan(lanKey, onLan);
          if (mounted) setOnHostLan(onLan);
        });
      }
      const saved = loadSavedOverride(overrideKey);
      if (!saved) {
        void detectViewerIpLocation({ proxyUrl }).then((v) => {
          if (v) saveLastViewer(lastViewerKey, v);
          if (!mounted) return;
          setViewer((cur) => (cur && (cur.source === 'gps' || cur.source === 'manual') ? cur : (v ?? cur)));
          setLoadingViewer(false);
        });
      }

      if (typeof navigator !== 'undefined' && 'permissions' in navigator && navigator.permissions?.query) {
        void navigator.permissions
          .query({ name: 'geolocation' })
          .then((perm) => {
            if (!mounted) return;
            const syncState = () => {
              if (!mounted) return;
              const st = perm.state as GeoPermissionState;
              setPermissionState(st);
              if (st === 'denied') setPreciseDenied(true);
              else if (st === 'granted') {
                setPreciseDenied(false);
                if (!loadSavedOverride(overrideKey)) void runGpsFlow(false);
              } else {
                setPreciseDenied(false);
              }
            };
            syncState();
            perm.onchange = syncState;
          })
          .catch(() => {
            /* Safari may not support permissions.query */
          });
      }
    }

    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) refreshLocations();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      mounted = false;
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [disableRemoteLookup, enableViewerLocation, hostLocation, lanKey, lastViewerKey, overrideKey, proxyUrl, refreshLocations, runGpsFlow]);

  const requestPrecise = useCallback(() => {
    void runGpsFlow(true);
  }, [runGpsFlow]);

  const setManualLocation = useCallback(
    async (query: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = query.trim();
      if (trimmed.length < 2) {
        return { ok: false, error: 'Enter a ZIP code or City, ST.' };
      }
      const loc = await geocodePlaceQuery(trimmed, { proxyUrl });
      if (!loc) {
        return { ok: false, error: 'Location not found. Try a 5-digit ZIP or City, ST.' };
      }
      setViewer(loc);
      setPreciseError(null);
      saveOverride(overrideKey, loc);
      return { ok: true };
    },
    [overrideKey, proxyUrl],
  );

  const clearViewerOverride = useCallback(() => {
    clearSavedOverride(overrideKey);
    setPreciseError(null);
    if (!enableViewerLocation || disableRemoteLookup) {
      setViewer(null);
      return;
    }
    setLoadingViewer(true);
    void detectViewerIpLocation({ proxyUrl }).then((v) => {
      if (v) saveLastViewer(lastViewerKey, v);
      setViewer(v);
      setLoadingViewer(false);
    });
  }, [disableRemoteLookup, enableViewerLocation, lastViewerKey, overrideKey, proxyUrl]);

  const distanceMiles = useMemo(() => {
    if (!host || !viewer) return null;
    return haversineMiles(host, viewer);
  }, [host, viewer]);

  const isNearHost = useMemo(
    () => shouldMergeHostAndViewer(host, viewer, mergeRadiusMiles),
    [host, viewer, mergeRadiusMiles],
  );

  const value = useMemo<LocationContextValue>(
    () => ({
      host,
      viewer,
      distanceMiles,
      isNearHost,
      onHostLan,
      loadingHost,
      loadingViewer,
      locatingPrecise,
      preciseDenied,
      preciseError,
      permissionState,
      proxyUrl,
      requestPrecise,
      setManualLocation,
      clearViewerOverride,
      refreshLocations,
    }),
    [
      host,
      viewer,
      distanceMiles,
      isNearHost,
      onHostLan,
      loadingHost,
      loadingViewer,
      locatingPrecise,
      preciseDenied,
      preciseError,
      permissionState,
      proxyUrl,
      requestPrecise,
      setManualLocation,
      clearViewerOverride,
      refreshLocations,
    ],
  );

  return <LocationReactContext.Provider value={value}>{children}</LocationReactContext.Provider>;
}

/**
 * Dual-location context provider for both the hosting site and the viewer.
 * If an outer LocationProvider is already mounted, reuses it safely.
 */
export function LocationProvider(props: LocationProviderProps) {
  const existing = useContext(LocationReactContext);
  if (existing) {
    return <>{props.children}</>;
  }
  return <InnerLocationProvider {...props} />;
}

export function useOptionalWeatherLocation(): LocationContextValue | null {
  return useContext(LocationReactContext);
}

export function useWeatherLocation(): LocationContextValue {
  const ctx = useContext(LocationReactContext);
  if (!ctx) {
    throw new Error('useWeatherLocation must be used inside <LocationProvider> or <AtmosphereProvider>');
  }
  return ctx;
}
