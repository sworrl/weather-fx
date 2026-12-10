import { useEffect, useRef, useState } from 'react';
import { useAtmosphere } from './AtmosphereContext';
import { useIsDark } from './useIsDark';
import { shouldRunRafFrame } from '../core/performanceTuner';
import {
  getClearingMethodById,
  type ClearingMethodId,
} from '../core/clearingCatalog';
import {
  BASIN_FILL_LEVELS,
  FooterBasinEngine,
  getBasinFillPreset,
  type BasinBrandConfig,
  type BasinControlCutout,
  type BasinFillLevel,
  type BasinHudState,
  type DemoFillKind,
} from '../core/footerBasinEngine';
import { AttributionFooter } from './AttributionFooter';

export interface FooterBasinProps {
  /** Custom rig paint scheme, side lettering, and clearing button labels. */
  brand?: BasinBrandConfig | undefined;
  /** Compact inline bar reservation height in CSS pixels. Default: 156. */
  height?: number | undefined;
  /** Controlled fill height level ('low' | 'mid' | 'high') before auto-clear/plow. */
  fillLevel?: BasinFillLevel | undefined;
  /** Fallback default fill level when not using context or controlled prop. Default: 'low'. */
  defaultFillLevel?: BasinFillLevel | undefined;
  /** Optional callback when the user switches fill level. */
  onFillLevelChange?: ((next: BasinFillLevel) => void) | undefined;
  /** Show subtle horizontal dashed target line across the basin. Defaults to demo mode. */
  showLevelGuide?: boolean | undefined;
  /** Show interactive demo/admin basin bar even when dry, plus quick fill triggers. Default: false. */
  demo?: boolean | undefined;
  /** Show quick demo-fill buttons ('Pile Snow', 'Pool Rain', 'Freeze Ice', 'Drift Leaves'). Default: false. */
  showDemoFills?: boolean | undefined;
  /** Automatically clear basin when full or near full at scroll bottom. Defaults to true. */
  autoClear?: boolean | undefined;
  /** Optional inline bar under the footer basin. Defaults to false (controls live in Studio pill). */
  showBasinBar?: boolean | undefined;
  /** Extra CSS class name on the basin container. */
  className?: string | undefined;
}

const INITIAL_HUD: BasinHudState = {
  mode: 'dry',
  fillPct: 0,
  fillLevel: 'low',
  targetDepthPx: 150,
  depthLabel: 'Basin Dry',
  buttonLabel: 'Dispatch Mack Plow',
  clearing: false,
  stageLabel: '',
  hasContent: false,
  activeMethodId: 'snow_mack_granite_plow',
  activeMethodName: 'Mack Granite 6x4 Plow',
  activeMethodModel: 'Mack Granite 6x4 Municipal Plow',
  activeMethodCategory: 'vehicle',
};

const DEMO_FILLS: { id: DemoFillKind; label: string }[] = [
  { id: 'snow', label: 'Pile Snow' },
  { id: 'water', label: 'Pool Rain' },
  { id: 'ice', label: 'Freeze Ice' },
  { id: 'leaves', label: 'Drift Leaves' },
  { id: 'mist', label: 'Bank Mist' },
];

export function FooterBasin({
  brand,
  height = 156,
  fillLevel,
  defaultFillLevel,
  onFillLevelChange,
  showLevelGuide,
  demo,
  showDemoFills,
  autoClear,
  showBasinBar = false,
  className = '',
}: FooterBasinProps = {}) {
  const {
    enabled,
    condition,
    power,
    season,
    frost,
    weather,
    effectiveTempF,
    humidityPct,
    registerBasinSink,
    registerBasinEngine,
    notifyBasinHud,
    basinClearingMethod,
    basinLevel,
    setBasinLevel,
    getDeviceMotion,
    deviceMotionActive,
    deviceMotionPermission,
    requestDeviceMotionPermission,
    simulatedTiltDeg,
    performanceProfile,
    performanceGovernor,
    demoMode,
    commercialLicenseKey,
  } = useAtmosphere();
  const isDark = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<FooterBasinEngine | null>(null);
  const darkRef = useRef(isDark);
  const brandRef = useRef(brand);
  const getMotionRef = useRef(getDeviceMotion);
  const perfProfileRef = useRef(performanceProfile);
  const perfGovernorRef = useRef(performanceGovernor);
  const wakeRef = useRef<(() => void) | null>(null);
  const isDemo = Boolean(demo ?? showDemoFills ?? demoMode);
  const activeLevel: BasinFillLevel = fillLevel ?? basinLevel ?? defaultFillLevel ?? 'low';
  const preset = getBasinFillPreset(activeLevel);

  const [viewportH, setViewportH] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight || 900 : 900,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportH(window.innerHeight || 900);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const canvasHeightPx = Math.max(
    height,
    Math.min(preset.canvasHeightPx, Math.max(200, Math.round(viewportH * 0.84))),
  );
  const effectiveTargetPx = Math.max(60, Math.min(preset.maxDepthPx, canvasHeightPx - 48));

  const autoClearEnabled = enabled && (autoClear ?? true);
  const autoClearRef = useRef(autoClearEnabled);
  const [hud, setHud] = useState<BasinHudState>(INITIAL_HUD);

  useEffect(() => {
    darkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    getMotionRef.current = getDeviceMotion;
  }, [getDeviceMotion]);

  useEffect(() => {
    const prevDpr = perfProfileRef.current.dprCap;
    perfProfileRef.current = performanceProfile;
    perfGovernorRef.current = performanceGovernor;
    if (prevDpr !== performanceProfile.dprCap) {
      wakeRef.current?.();
    }
  }, [performanceProfile, performanceGovernor]);

  useEffect(() => {
    brandRef.current = brand;
    if (engineRef.current && brand) {
      engineRef.current.setBrand(brand);
    }
  }, [brand]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true }) ?? canvas.getContext('2d');
    if (!ctx) return;

    const engine = new FooterBasinEngine(brandRef.current);
    engine.setAutoClear({ enabled: autoClearRef.current });
    engineRef.current = engine;
    (globalThis as Record<string, unknown>)['__WFX_BASIN_ENGINE__'] = engine;
    registerBasinEngine(engine);
    engine.onHudChange((next) => {
      setHud(next);
      notifyBasinHud(next);
    });
    registerBasinSink((evt) => {
      engine.receiveDeposit(evt);
      wakeLoop();
    });

    let rafId = 0;
    let lastT = 0;
    let idleFrames = 0;
    let lastCutoutScanAt = 0;
    const wrappedEls = new Set<HTMLElement>();

    const clearWrappedElements = () => {
      for (const el of wrappedEls) {
        el.removeAttribute('data-wfx-basin-wrapped');
        el.removeAttribute('data-wfx-basin-pseudo');
        if (el.getAttribute('data-wfx-pos-rel') === '1') {
          el.removeAttribute('data-wfx-pos-rel');
        }
      }
      wrappedEls.clear();
    };

    const isControlAncestorVisible = (el: Element): boolean => {
      let cur: Element | null = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hasAttribute('hidden') || cur.getAttribute('aria-hidden') === 'true') {
          return false;
        }
        const cs = window.getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.12) {
          return false;
        }
        if (cur === document.body) break;
        cur = cur.parentElement;
      }
      return true;
    };

    const syncControlCutouts = (force = false) => {
      const now = performance.now();
      if (!force && now - lastCutoutScanAt < 360) return;
      lastCutoutScanAt = now;

      const hud = engine.getHudState();
      if (!hud.hasContent) {
        if (engine.getControlCutouts().length > 0) engine.setControlCutouts([]);
        if (wrappedEls.size > 0) clearWrappedElements();
        return;
      }

      const cRect = canvas.getBoundingClientRect();
      if (cRect.width <= 0 || cRect.height <= 0 || !document.body) {
        engine.setControlCutouts([]);
        clearWrappedElements();
        return;
      }

      const vw = document.documentElement.clientWidth || window.innerWidth || 1200;
      const wrapActive = hud.hasContent && hud.fillPct > 4 && (hud.mode === 'snow' || hud.mode === 'ice' || hud.mode === 'water');
      const nextCutouts: BasinControlCutout[] = [];
      const nextWrapped = new Set<HTMLElement>();

      const candidates = document.body.querySelectorAll(
        'button, a[href], input:not([type="hidden"]), select, [role="button"]',
      );
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i] as HTMLElement;
        if (
          el.closest(
            '.wfx-basin, .wfx-basin-pill, .wfx-studio, .wfx-pill-dock, .wfx-wp-wrap, #wfxHeaderWeatherSlot, [data-wfx-ignore]',
          )
        ) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 16 || r.height < 12 || r.width >= vw * 0.65) continue;
        if (r.bottom <= cRect.top + 2 || r.top >= cRect.bottom - 2 || r.right <= cRect.left + 2 || r.left >= cRect.right - 2) {
          continue;
        }
        if (!isControlAncestorVisible(el)) continue;

        const cs = window.getComputedStyle(el);
        const br = Math.min(r.height * 0.5, parseFloat(cs.borderTopLeftRadius || cs.borderRadius || '8') || 8);
        nextCutouts.push({
          id: el.id || `wfx-ctrl-${i}`,
          x: r.left - cRect.left,
          y: r.top - cRect.top,
          width: r.width,
          height: r.height,
          borderRadius: br,
        });

        const maxSubmergePx = (hud.fillPct / 100) * engine.getTargetDepthPx();
        const snowTopY = cRect.height - maxSubmergePx;
        if (wrapActive && r.bottom - cRect.top > snowTopY + 3) {
          nextWrapped.add(el);
          if (!el.hasAttribute('data-wfx-basin-wrapped')) {
            el.setAttribute('data-wfx-basin-wrapped', '1');
            if (cs.position === 'static') {
              el.setAttribute('data-wfx-pos-rel', '1');
            }
            if (!el.hasAttribute('data-wfx-frosted')) {
              const afterContent = window.getComputedStyle(el, '::after').content;
              if (!afterContent || afterContent === 'none') {
                el.setAttribute('data-wfx-basin-pseudo', '1');
              }
            }
          }
        }
      }

      for (const prev of wrappedEls) {
        if (!nextWrapped.has(prev)) {
          prev.removeAttribute('data-wfx-basin-wrapped');
          prev.removeAttribute('data-wfx-basin-pseudo');
          if (prev.getAttribute('data-wfx-pos-rel') === '1') {
            prev.removeAttribute('data-wfx-pos-rel');
          }
        }
      }
      wrappedEls.clear();
      for (const el of nextWrapped) wrappedEls.add(el);

      engine.setControlCutouts(nextCutouts);
    };

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, perfProfileRef.current.dprCap);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(120, Math.round(rect.width || document.documentElement.clientWidth || 1200));
      const h = Math.max(100, Math.round(rect.height || height));
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      engine.resize(w, h);
    };

    const step = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const gov = perfGovernorRef.current;
      const targetFps = Math.max(60, gov ? gov.getEffectiveTargetFps('basin') : perfProfileRef.current.basinFps || 60);
      const displayHz = gov ? gov.getDisplayHz() : targetFps;
      const rawDelta = lastT ? now - lastT : 16.67;
      if (!shouldRunRafFrame(now, lastT, targetFps, displayHz)) {
        rafId = requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(0.08, Math.max(0.002, rawDelta / 1000));
      lastT = now;
      engine.setDeviceMotion(getMotionRef.current());
      syncControlCutouts(false);
      engine.step(dt);
      engine.render(ctx, darkRef.current);

      if (engine.isIdle()) {
        idleFrames += 1;
        if (idleFrames >= 12) {
          rafId = 0;
          return;
        }
      } else {
        idleFrames = 0;
      }
      rafId = requestAnimationFrame(step);
    };

    const wakeLoop = () => {
      idleFrames = 0;
      if (!document.hidden && !rafId) {
        lastT = 0;
        rafId = requestAnimationFrame(step);
      }
    };
    wakeRef.current = wakeLoop;

    syncSize();
    syncControlCutouts(true);
    const onResize = () => {
      syncSize();
      syncControlCutouts(true);
      wakeLoop();
    };
    const onScroll = () => {
      syncControlCutouts(true);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        syncSize();
        wakeLoop();
      });
      ro.observe(canvas);
    }

    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('button, a, input, select, textarea, [data-wfx-ignore]'));
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x >= 0 && x <= rect.width && y >= 0 && y <= rect.height + 16) {
        engine.onPointerMove(x, y);
        wakeLoop();
      } else {
        engine.onPointerLeave();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (isInteractiveTarget(e.target)) return;
      const rect = canvas.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        engine.onPointerDown(e.clientX - rect.left, e.clientY - rect.top);
        wakeLoop();
      }
    };
    const onLeave = () => engine.onPointerLeave();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });
    const onMotionWake = () => wakeLoop();
    window.addEventListener('devicemotion', onMotionWake, { passive: true });
    window.addEventListener('deviceorientation', onMotionWake, { passive: true });

    const onVis = () => {
      if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!document.hidden && !rafId) {
        lastT = 0;
        rafId = requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    rafId = requestAnimationFrame(step);

    return () => {
      registerBasinSink(null);
      registerBasinEngine(null);
      notifyBasinHud(null);
      wakeRef.current = null;
      clearWrappedElements();
      if ((globalThis as Record<string, unknown>)['__WFX_BASIN_ENGINE__'] === engine) {
        delete (globalThis as Record<string, unknown>)['__WFX_BASIN_ENGINE__'];
      }
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
      if (rafId) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('devicemotion', onMotionWake);
      window.removeEventListener('deviceorientation', onMotionWake);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, height, registerBasinSink, registerBasinEngine, notifyBasinHud]);

  useEffect(() => {
    wakeRef.current?.();
  }, [deviceMotionActive, simulatedTiltDeg]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (basinClearingMethod === 'auto') {
      engine.setPreferredClearingMethod(engine.getHudState().mode, 'auto');
    } else {
      const spec = getClearingMethodById(basinClearingMethod as ClearingMethodId);
      if (spec) engine.setPreferredClearingMethod(spec.mode, spec.id);
    }
  }, [basinClearingMethod]);

  useEffect(() => {
    wakeRef.current?.();
  }, [deviceMotionActive, simulatedTiltDeg]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setShowLevelGuide(showLevelGuide ?? isDemo);
    engine.setFillLevel(activeLevel, effectiveTargetPx);
    wakeRef.current?.();
  }, [activeLevel, effectiveTargetPx, showLevelGuide, isDemo]);

  useEffect(() => {
    const wind = frost.windMph || weather.windMph || 6;
    engineRef.current?.setWeather(enabled, condition, power, season, wind, effectiveTempF, humidityPct);
    wakeRef.current?.();
  }, [enabled, condition, power, season, frost.windMph, weather.windMph, effectiveTempF, humidityPct]);

  useEffect(() => {
    autoClearRef.current = autoClearEnabled;
    const engine = engineRef.current;
    if (!engine) return;
    const isReduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    engine.setReducedMotion(isReduced());
    engine.setAutoClear({ enabled: autoClearEnabled });

    if (!autoClearEnabled) return;

    const checkScrollBottom = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight > 80;
      const atBottom = scrollable && window.scrollY + window.innerHeight >= doc.scrollHeight - 48;
      if (atBottom) {
        engine.notifyScrollAtBottom(isReduced());
      }
    };

    window.addEventListener('scroll', checkScrollBottom, { passive: true });
    window.addEventListener('resize', checkScrollBottom, { passive: true });
    return () => {
      window.removeEventListener('scroll', checkScrollBottom);
      window.removeEventListener('resize', checkScrollBottom);
    };
  }, [autoClearEnabled]);

  if (!enabled) return <AttributionFooter commercialLicenseKey={commercialLicenseKey} />;

  const ensureMotionGesture = () => {
    if (deviceMotionPermission === 'prompt') {
      void requestDeviceMotionPermission();
    }
  };

  const handleClear = () => {
    ensureMotionGesture();
    wakeRef.current?.();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduce) {
      engineRef.current?.clearInstantReducedMotion();
      return;
    }
    engineRef.current?.triggerClear();
  };

  const handleSelectLevel = (next: BasinFillLevel) => {
    ensureMotionGesture();
    if (onFillLevelChange) onFillLevelChange(next);
    else setBasinLevel(next);
  };

  const showDemoFillBtns = Boolean((showDemoFills ?? demo ?? demoMode) && isDemo);
  const showBar = Boolean(showBasinBar);
  const isPrecipCondition =
    condition === 'snow' ||
    condition === 'sleet' ||
    condition === 'rain' ||
    condition === 'freezing_rain' ||
    condition === 'storm' ||
    condition === 'hail';
  const basinVisible = isDemo || isPrecipCondition || hud.hasContent || hud.clearing;

  return (
    <div
      data-wfx-footer-basin
      data-wfx-basin-level={activeLevel}
      className={`wfx-basin ${className}`.trim()}
      style={{ height: basinVisible ? `${height}px` : '0px' }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="wfx-basin-canvas"
        style={{ height: basinVisible ? `${canvasHeightPx}px` : '0px' }}
      />

      {showBar && (
        <div className="wfx-basin-bar">
          <div className="wfx-basin-pill">
            <span className="wfx-basin-status">
              <span
                aria-hidden
                className={`wfx-basin-dot ${
                  hud.clearing ? 'wfx-basin-dot--clearing' : hud.hasContent ? 'wfx-basin-dot--active' : ''
                }`}
              />
              {hud.clearing && hud.stageLabel ? (
                <span className="wfx-basin-stage">{hud.stageLabel}</span>
              ) : (
                <span>{hud.depthLabel}</span>
              )}
            </span>

            <button
              type="button"
              data-wfx-ignore
              data-wfx-basin-clear
              disabled={hud.clearing}
              onClick={handleClear}
              className="wfx-basin-btn"
            >
              {hud.clearing ? 'Clearing...' : hud.buttonLabel}
            </button>

            <div className="wfx-basin-levels" role="group" aria-label="Basin fill height before auto-clear">
              <span className="wfx-basin-lvl-label">LVL</span>
              {BASIN_FILL_LEVELS.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  data-wfx-ignore
                  onClick={() => handleSelectLevel(lv.id)}
                  title={`Fill height before auto-plow/drain: ${lv.label} (${lv.maxDepthPx}px)`}
                  className={`wfx-basin-lvl-btn ${activeLevel === lv.id ? 'wfx-basin-lvl-btn--active' : ''}`}
                >
                  {lv.shortLabel}
                </button>
              ))}
            </div>

            {showDemoFillBtns && !hud.clearing && (
              <div className="wfx-basin-fills">
                {DEMO_FILLS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => {
                      ensureMotionGesture();
                      engineRef.current?.triggerDemoFill(d.id);
                    }}
                    className={`wfx-basin-fill-btn ${
                      hud.mode === d.id && hud.hasContent ? 'wfx-basin-fill-btn--active' : ''
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <AttributionFooter commercialLicenseKey={commercialLicenseKey} />
    </div>
  );
}
