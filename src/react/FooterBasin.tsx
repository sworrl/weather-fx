import { useEffect, useRef, useState } from 'react';
import { useAtmosphere } from './AtmosphereContext';
import { useIsDark } from './useIsDark';
import {
  FooterBasinEngine,
  type BasinBrandConfig,
  type BasinHudState,
  type DemoFillKind,
} from '../core/footerBasinEngine';
import { AttributionFooter } from './AttributionFooter';

export interface FooterBasinProps {
  /** Custom rig paint scheme, side lettering, and clearing button labels. */
  brand?: BasinBrandConfig | undefined;
  /** Basin height in CSS pixels. Default: 156. */
  height?: number | undefined;
  /** Show interactive demo/admin basin bar even when dry, plus quick fill triggers. Default: false. */
  demo?: boolean | undefined;
  /** Show quick demo-fill buttons ('Pile Snow', 'Pool Rain', 'Freeze Ice', 'Drift Leaves'). Default: false. */
  showDemoFills?: boolean | undefined;
  /** Automatically clear basin when full or near full at scroll bottom. Defaults to !demo. */
  autoClear?: boolean | undefined;
  /** Extra CSS class name on the basin container. */
  className?: string | undefined;
}

const INITIAL_HUD: BasinHudState = {
  mode: 'dry',
  fillPct: 0,
  depthLabel: 'Basin Dry',
  buttonLabel: 'Dispatch Snowplow',
  clearing: false,
  stageLabel: '',
  hasContent: false,
};

const DEMO_FILLS: { id: DemoFillKind; label: string }[] = [
  { id: 'snow', label: 'Pile Snow' },
  { id: 'water', label: 'Pool Rain' },
  { id: 'ice', label: 'Freeze Ice' },
  { id: 'leaves', label: 'Drift Leaves' },
];

export function FooterBasin({
  brand,
  height = 156,
  demo,
  showDemoFills,
  autoClear,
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
    demoMode,
    commercialLicenseKey,
  } = useAtmosphere();
  const isDark = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<FooterBasinEngine | null>(null);
  const darkRef = useRef(isDark);
  const brandRef = useRef(brand);
  const isDemo = Boolean(demo ?? showDemoFills ?? demoMode);
  const autoClearEnabled = enabled && (autoClear ?? !isDemo);
  const autoClearRef = useRef(autoClearEnabled);
  const [hud, setHud] = useState<BasinHudState>(INITIAL_HUD);

  useEffect(() => {
    darkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    brandRef.current = brand;
    if (engineRef.current && brand) {
      engineRef.current.setBrand(brand);
    }
  }, [brand]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const engine = new FooterBasinEngine(brandRef.current);
    engine.setAutoClear({ enabled: autoClearRef.current });
    engineRef.current = engine;
    engine.onHudChange((next) => setHud(next));
    registerBasinSink((evt) => engine.receiveDeposit(evt));

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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
    syncSize();
    window.addEventListener('resize', syncSize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncSize());
      ro.observe(canvas);
    }

    const toLocal = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onMove = (e: PointerEvent) => {
      const { x, y } = toLocal(e);
      if (x >= 0 && y >= 0 && y <= canvas.getBoundingClientRect().height + 16) {
        engine.onPointerMove(x, y);
      }
    };
    const onDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        engine.onPointerDown(e.clientX - rect.left, e.clientY - rect.top);
      }
    };
    const onLeave = () => engine.onPointerLeave();
    canvas.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerdown', onDown, { passive: true });
    canvas.addEventListener('pointerleave', onLeave, { passive: true });

    let rafId = 0;
    let lastT = 0;
    const step = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.08, Math.max(0.004, (now - (lastT || now)) / 1000));
      lastT = now;
      engine.step(dt);
      engine.render(ctx, darkRef.current);
      rafId = requestAnimationFrame(step);
    };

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
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
      if (rafId) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncSize);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, height, registerBasinSink]);

  useEffect(() => {
    const wind = frost.windMph || weather.windMph || 6;
    engineRef.current?.setWeather(enabled, condition, power, season, wind, effectiveTempF, humidityPct);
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

  const handleClear = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduce) {
      engineRef.current?.clearInstantReducedMotion();
      return;
    }
    engineRef.current?.triggerClear();
  };

  const showDemoFillBtns = Boolean((showDemoFills ?? demo ?? demoMode) && isDemo);
  const showBar = isDemo;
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
      className={`wfx-basin ${className}`.trim()}
      style={{ height: basinVisible ? `${height}px` : '0px' }}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="wfx-basin-canvas" />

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

            {showDemoFillBtns && !hud.clearing && (
              <div className="wfx-basin-fills">
                {DEMO_FILLS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => engineRef.current?.triggerDemoFill(d.id)}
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
