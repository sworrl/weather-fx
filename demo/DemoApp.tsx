import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtmosphereLayer,
  AtmosphereProvider,
  AtmosphereWebGL,
  BASIN_FILL_LEVELS,
  CurlWindField,
  EVENT_CATALOG,
  FooterBasin,
  HOLIDAY_DISPLAY_MODES,
  TIER_ORDER,
  WEATHER_CATALOG,
  WeatherFxBrandMark,
  WeatherPill,
  getClearingMethodsForMode,
  getSensorFrostStyle,
  sensorFreezeBadgeLabel,
  sensorFrostPower,
  useAtmosphere,
  useIsDark,
  type AtmosphereTelemetry,
  type ClearingMethodId,
  type HolidayCategory,
  type HolidayDisplayMode,
  type PerformanceTierSetting,
  type PowerLevel,
  type WeatherPillDisplayMode,
  type WeatherPillStyle,
} from '../src';

interface ThermalZone {
  id: string;
  name: string;
  baseTempF: number;
  note: string;
}

const THERMAL_ZONES: ThermalZone[] = [
  { id: 'probe-01', name: 'Thermal Probe 01', baseTempF: -12, note: 'P4 Deep freeze' },
  { id: 'probe-02', name: 'Thermal Probe 02', baseTempF: 8, note: 'P4 Heavy edge rime' },
  { id: 'probe-03', name: 'Thermal Probe 03', baseTempF: 22, note: 'P3 Crystal dendrites' },
  { id: 'probe-04a', name: 'Thermal Probe 04A', baseTempF: 34, note: 'Unique FFT seed A' },
  { id: 'probe-04b', name: 'Thermal Probe 04B', baseTempF: 34, note: 'Unique FFT seed B' },
  { id: 'probe-05', name: 'Thermal Probe 05', baseTempF: 68, note: 'Above frost threshold' },
];

function SpectralFieldCanvas({ spectralSeed, windAngleDeg }: { spectralSeed: number; windAngleDeg: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const field = new CurlWindField(spectralSeed, windAngleDeg);
    const { size, data } = field.getStreamfunctionGrid();
    const w = cv.width;
    const h = cv.height;
    ctx.clearRect(0, 0, w, h);

    // Draw 2D FFT streamfunction heatmap
    const cellW = w / size;
    const cellH = h / size;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = data[y * size + x] ?? 0.5;
        const r = Math.round(10 + v * 36);
        const g = Math.round(28 + v * 126);
        const b = Math.round(52 + v * 188);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x * cellW, y * cellH, cellW + 0.6, cellH + 0.6);
      }
    }

    // Overlay coarse curl velocity vectors
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 1.1;
    const cols = 11;
    const rows = 5;
    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const px = ((rx + 0.5) / cols) * w;
        const py = ((ry + 0.5) / rows) * h;
        const sample = field.sample(px * 4, py * 4, 0.8, 14, 2);
        const len = Math.min(14, Math.max(5, Math.hypot(sample.vx, sample.vy) * 0.16));
        const dx = Math.cos(sample.angleRad) * len;
        const dy = Math.sin(sample.angleRad) * len;
        ctx.beginPath();
        ctx.moveTo(px - dx * 0.4, py - dy * 0.4);
        ctx.lineTo(px + dx * 0.6, py + dy * 0.6);
        ctx.stroke();
      }
    }
  }, [spectralSeed, windAngleDeg]);

  return (
    <canvas
      ref={ref}
      width={310}
      height={128}
      style={{
        width: '100%',
        height: 128,
        borderRadius: 10,
        border: '1px solid var(--lab-border)',
        display: 'block',
      }}
    />
  );
}

function WorkbenchContent({ telemetry }: { telemetry: AtmosphereTelemetry }) {
  const {
    condition,
    power,
    tierLabel,
    activeEvents,
    wxOverride,
    powerOverride,
    intensity,
    rarity,
    intensityOverride,
    humidityPct,
    humidity,
    humidityOverride,
    wetBulbF,
    surfaceTempF,
    solar,
    lunar,
    aerosolRegime,
    aerosolOverride,
    setAerosolOverride,
    opticsOverride,
    setOpticsOverride,
    air,
    eventOverrides,
    holidayContext,
    upcomingEvents,
    performanceSetting,
    performanceTier,
    performanceProfile,
    hardwareCaps,
    setPerformanceSetting,
    spectralSeed,
    holidayDisplay,
    setWxOverride,
    setPowerOverride,
    setIntensityOverride,
    setHumidityOverride,
    basinLevel,
    setBasinLevel,
    basinHud,
    basinClearingMethod,
    setBasinClearingMethod,
    dispatchBasinClear,
    dispatchBasinFill,
    deviceMotionActive,
    setEventOverrides,
    setHolidayDisplay,
    toggleEventOverride,
    resetOverrides,
    randomizeSpectralSeed,
    triggerSlough,
  } = useAtmosphere();
  const isDark = useIsDark();
  const [sensorOffset, setSensorOffset] = useState(0);
  const [holidayCat, setHolidayCat] = useState<'all' | HolidayCategory>('all');
  const [pillDisplay, setPillDisplay] = useState<WeatherPillDisplayMode | 'off'>('both');
  const [pillStyle, setPillStyle] = useState<WeatherPillStyle>('embossed');

  const toggleTheme = () => {
    const root = document.documentElement;
    if (root.classList.contains('dark')) {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    }
  };

  const zones = useMemo(
    () =>
      THERMAL_ZONES.map((z) => ({
        ...z,
        tempF: z.baseTempF + sensorOffset,
      })),
    [sensorOffset],
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header data-wfx-header className="wfx-header lab-header">
        <div className="lab-brand">
          <WeatherFxBrandMark size="sm" showWordmark />
          <span className="lab-mono" style={{ fontSize: 12, color: 'var(--lab-muted)' }}>
            P{power} {tierLabel} &middot; {humidity.rhPct}% RH
            {activeEvents.length > 0 ? ` · ${activeEvents.map((e) => e.shortLabel).join(' + ')}` : ''}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <WeatherPill
            enabled={pillDisplay !== 'off'}
            displayMode={pillDisplay === 'off' ? 'both' : pillDisplay}
            pillStyle={pillStyle}
            autoMerge={false}
            showAtmosphereControls
          />
          <span className="lab-mono" style={{ fontSize: 11.5, color: 'var(--lab-accent)', paddingRight: 4 }}>
            FFT SEED #{spectralSeed} · {telemetry.windMph} MPH ({telemetry.gustFactor}x)
          </span>
          <button type="button" data-wfx-ignore onClick={randomizeSpectralSeed} className="lab-pill-btn">
            Re-Seed FFT
          </button>
          <button type="button" data-wfx-ignore onClick={toggleTheme} className="lab-pill-btn">
            {isDark ? 'Light UI' : 'Dark UI'}
          </button>
          <button type="button" data-wfx-ignore onClick={resetOverrides} className="lab-pill-btn lab-pill-btn--accent">
            Live Auto
          </button>
          <a
            href="https://github.com/sworrl/weather-fx"
            target="_blank"
            rel="noreferrer"
            className="lab-pill-btn"
          >
            Repo
          </a>
        </div>
      </header>

      <main className="lab-main">
        <div className="lab-grid">
          {/* Left Console: Weather, Power, Holidays, and 2D FFT Visualizer */}
          <aside data-wfx-surface className="wfx-surface lab-card">
            <p className="lab-section-label lab-mono">14 Atmospheric Conditions</p>
            <div className="lab-chip-grid" style={{ marginBottom: 14 }}>
              {WEATHER_CATALOG.map((w) => {
                const active = wxOverride === w.id || (wxOverride === 'auto' && condition === w.id);
                return (
                  <button
                    key={w.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setWxOverride(w.id)}
                    className={`lab-chip ${active ? 'lab-chip--on' : ''}`}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>

            <p className="lab-section-label lab-mono">
              Hardware Performance ({performanceProfile.shortLabel} &middot; {hardwareCaps.displayHz}Hz &middot; {hardwareCaps.cores}c)
            </p>
            <div style={{ display: 'flex', gap: 5, marginBottom: 14, flexWrap: 'wrap' }}>
              {(['auto', ...TIER_ORDER] as PerformanceTierSetting[]).map((t) => {
                const active = performanceSetting === t;
                const lbl =
                  t === 'auto'
                    ? `Auto (${performanceTier})`
                    : t === 'potato'
                      ? 'Pi / Min'
                      : t.charAt(0).toUpperCase() + t.slice(1);
                return (
                  <button
                    key={t}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setPerformanceSetting(t)}
                    className={`lab-chip ${active ? 'lab-chip--on' : ''}`}
                    style={{ fontSize: 11, padding: '4px 8px' }}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>

            <p className="lab-section-label lab-mono">Intensity Tier</p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
              {([1, 2, 3, 4] as PowerLevel[]).map((lv) => {
                const active = (powerOverride === 'auto' ? power : powerOverride) === lv;
                return (
                  <button
                    key={lv}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setPowerOverride(lv)}
                    className={`lab-chip ${active ? 'lab-chip--on' : ''}`}
                    style={{ flex: 1, padding: '6px 0' }}
                  >
                    P{lv}
                  </button>
                );
              })}
            </div>

            <p className="lab-section-label lab-mono">
              Intensity Range ({Math.round(intensity * 100)}% &middot; {rarity.toUpperCase()})
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(intensity * 100)}
                onChange={(e) => setIntensityOverride(Number(e.target.value) / 100)}
                style={{ flex: 1, accentColor: '#38bdf8' }}
              />
              <button
                type="button"
                data-wfx-ignore
                onClick={() => setIntensityOverride('auto')}
                className={`lab-chip ${intensityOverride === 'auto' ? 'lab-chip--on' : ''}`}
              >
                Auto
              </button>
              <button
                type="button"
                data-wfx-ignore
                onClick={() => triggerSlough()}
                className="lab-chip"
                title="Spike basal liquid water content to trigger Mohr-Coulomb snow/ice sloughing"
              >
                Thaw Slough
              </button>
            </div>

            <p className="lab-section-label lab-mono">
              Basin Height Before Clear{deviceMotionActive ? ' (Motion Active)' : ''}
            </p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
              {BASIN_FILL_LEVELS.map((lv) => {
                const active = basinLevel === lv.id;
                return (
                  <button
                    key={lv.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setBasinLevel(lv.id)}
                    className={`lab-chip ${active ? 'lab-chip--on' : ''}`}
                    style={{ flex: 1, padding: '6px 0' }}
                    title={`${lv.label} (${lv.maxDepthPx}px)`}
                  >
                    {lv.shortLabel}
                  </button>
                );
              })}
            </div>
            <p className="lab-section-label lab-mono">Top Weather Pill &amp; Dual Location</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 14 }}>
              {(['both', 'host', 'viewer', 'off'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-wfx-ignore
                  onClick={() => setPillDisplay(m)}
                  className={`lab-chip ${pillDisplay === m ? 'lab-chip--on' : ''}`}
                >
                  {m}
                </button>
              ))}
              {(['embossed', 'glass'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  data-wfx-ignore
                  onClick={() => setPillStyle(st)}
                  className={`lab-chip ${pillStyle === st ? 'lab-chip--event' : ''}`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
              {(
                [
                  { id: 'snow' as const, label: 'Pile Snow' },
                  { id: 'water' as const, label: 'Pool Rain' },
                  { id: 'ice' as const, label: 'Freeze Ice' },
                  { id: 'leaves' as const, label: 'Drift Leaves' },
                  { id: 'mist' as const, label: 'Bank Mist' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-wfx-ignore
                  onClick={() => dispatchBasinFill(f.id)}
                  className={`lab-chip ${basinHud?.mode === f.id && basinHud.hasContent ? 'lab-chip--on' : ''}`}
                >
                  {f.label}
                </button>
              ))}
              <button
                type="button"
                data-wfx-ignore
                disabled={Boolean(basinHud?.clearing)}
                onClick={() =>
                  dispatchBasinClear(
                    basinClearingMethod === 'auto' ? undefined : basinClearingMethod,
                  )
                }
                className="lab-chip lab-chip--on"
              >
                {basinHud?.clearing ? 'Clearing...' : (basinHud?.buttonLabel ?? 'Dispatch Clear')}
              </button>
            </div>
            {(() => {
              const modeKey = basinHud?.mode ?? 'snow';
              const list = getClearingMethodsForMode(modeKey);
              return (
                <select
                  aria-label="Basin clearing method"
                  data-wfx-ignore
                  value={
                    basinClearingMethod !== 'auto' && list.some((m) => m.id === basinClearingMethod)
                      ? basinClearingMethod
                      : 'auto'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    setBasinClearingMethod(val === 'auto' ? 'auto' : (val as ClearingMethodId));
                  }}
                  style={{
                    width: '100%',
                    marginBottom: 14,
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: '1px solid var(--lab-border)',
                    background: 'var(--lab-surface)',
                    color: 'inherit',
                    fontSize: 12,
                  }}
                >
                  <option value="auto">Auto (Rotate All 10 Methods)</option>
                  {list.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} [{m.category}]
                    </option>
                  ))}
                </select>
              );
            })()}

            <p className="lab-section-label lab-mono">
              Humidity ({humidityPct}% RH &middot; {humidity.regimeLabel})
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <input
                type="range"
                min={20}
                max={100}
                value={humidityPct}
                onChange={(e) => setHumidityOverride(Number(e.target.value))}
                style={{ flex: 1, accentColor: '#38bdf8' }}
              />
              <button
                type="button"
                data-wfx-ignore
                onClick={() => setHumidityOverride('auto')}
                className={`lab-chip ${humidityOverride === 'auto' ? 'lab-chip--on' : ''}`}
              >
                Auto
              </button>
              <button
                type="button"
                data-wfx-ignore
                onClick={() => {
                  setWxOverride('clear');
                  setHumidityOverride(95);
                }}
                className={`lab-chip ${humidityOverride === 95 ? 'lab-chip--on' : ''}`}
              >
                Fog-Bank 95%
              </button>
            </div>

            <p className="lab-section-label lab-mono">Aerosols &amp; Sky Optics</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 14 }}>
              {(
                [
                  { id: 'auto' as const, label: 'Auto' },
                  { id: 'wildfire_smoke' as const, label: 'Smoke' },
                  { id: 'blowing_dust' as const, label: 'Dust' },
                  { id: 'pollen' as const, label: 'Pollen' },
                ] as const
              ).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  data-wfx-ignore
                  onClick={() => setAerosolOverride(a.id)}
                  className={`lab-chip ${aerosolOverride === a.id ? 'lab-chip--on' : ''}`}
                >
                  {a.label}
                </button>
              ))}
              {(
                [
                  { id: 'rainbow' as const, label: 'Rainbow' },
                  { id: 'halo' as const, label: '22° Halo' },
                  { id: 'aurora' as const, label: 'Aurora' },
                ] as const
              ).map((op) => (
                <button
                  key={op.id}
                  type="button"
                  data-wfx-ignore
                  onClick={() => setOpticsOverride(opticsOverride === op.id ? 'auto' : op.id)}
                  className={`lab-chip ${opticsOverride === op.id ? 'lab-chip--on' : ''}`}
                >
                  {op.label}
                </button>
              ))}
            </div>

            <p className="lab-section-label lab-mono">Stackable Events (60 Holidays)</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'us_federal', label: 'U.S.' },
                  { id: 'cultural_seasonal', label: 'Cultural' },
                  { id: 'world_religious', label: 'World' },
                  { id: 'international', label: 'Intl' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-wfx-ignore
                  onClick={() => setHolidayCat(tab.id)}
                  className={`lab-chip ${holidayCat === tab.id ? 'lab-chip--on' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="lab-chip-grid" style={{ marginBottom: 16, maxHeight: 132, overflowY: 'auto' }}>
              {EVENT_CATALOG.filter((ev) => holidayCat === 'all' || ev.category === holidayCat).map((ev) => {
                const active =
                  eventOverrides !== 'none' &&
                  (Array.isArray(eventOverrides)
                    ? eventOverrides.includes(ev.id)
                    : activeEvents.some((a) => a.id === ev.id));
                return (
                  <button
                    key={ev.id}
                    type="button"
                    data-wfx-ignore
                    onClick={() => toggleEventOverride(ev.id)}
                    className={`lab-chip ${active ? 'lab-chip--event' : ''}`}
                  >
                    {ev.label}
                  </button>
                );
              })}
              <button
                type="button"
                data-wfx-ignore
                onClick={() => setEventOverrides('none')}
                className="lab-chip"
              >
                None
              </button>
            </div>

            <p className="lab-section-label lab-mono">Holiday Display Mode</p>
            <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
              {HOLIDAY_DISPLAY_MODES.map((m: HolidayDisplayMode) => {
                const active = holidayDisplay === m;
                return (
                  <button
                    key={m}
                    type="button"
                    data-wfx-ignore
                    onClick={() => setHolidayDisplay(m)}
                    className={`lab-chip ${active ? 'lab-chip--event' : ''}`}
                    style={{ flex: 1, padding: '6px 4px', textTransform: 'capitalize' }}
                  >
                    {m}
                  </button>
                );
              })}
            </div>

            <p className="lab-section-label lab-mono">Live 2D FFT Curl Streamfunction (64x64)</p>
            <SpectralFieldCanvas spectralSeed={spectralSeed} windAngleDeg={telemetry.windAngleDeg} />
            <p style={{ margin: '8px 0 0', fontSize: 11, color: 'var(--lab-muted)', lineHeight: 1.45 }}>
              Inverse 2D FFT drives spatial frost anisotropy, curl eddies, 6 snow crystal habits, and per-card cornice ridges.
            </p>
          </aside>

          {/* Right Stress-Test Collider Arena */}
          <section>
            <div data-wfx-surface className="wfx-surface lab-card lab-card--wide-rad">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                <div>
                  <p className="lab-section-label lab-mono">Non-Uniform Surface Physics Workbench</p>
                  <h1 style={{ margin: 0, fontSize: 'clamp(22px, 3.2vw, 32px)', fontWeight: 800 }}>
                    FFT Weather &amp; DOM Adhesion Lab
                  </h1>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setWxOverride('snow');
                      setPowerOverride(3);
                    }}
                    className="lab-pill-btn lab-pill-btn--accent"
                  >
                    Snow (P3)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWxOverride('freezing_rain');
                      setPowerOverride(3);
                    }}
                    className="lab-pill-btn"
                  >
                    Ice + Icicles
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWxOverride('storm');
                      setPowerOverride(3);
                    }}
                    className="lab-pill-btn"
                  >
                    Storm (P3)
                  </button>
                </div>
              </div>

              <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--lab-muted)', lineHeight: 1.55 }}>
                Drag your pointer across any card ledge to carve snow, flick hanging icicles to snap tumbling ice shards,
                scatter autumn leaves, or wipe WebGL frost and water droplets off glass.
              </p>

              <div className="lab-kpi-strip lab-mono">
                <div className="lab-kpi">
                  <div style={{ fontSize: 10, color: 'var(--lab-muted)' }}>RENDER FPS</div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>
                    {telemetry.fps}{' '}
                    <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.72 }}>
                      / {telemetry.displayHz}Hz
                    </span>
                  </div>
                  <div style={{ fontSize: 10, opacity: 0.72 }}>
                    {telemetry.perfLabel} &middot; {telemetry.frameWorkMs}ms
                  </div>
                </div>
                <div className="lab-kpi">
                  <div style={{ fontSize: 10, color: 'var(--lab-muted)' }}>COLLIDERS</div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{telemetry.colliderCount}</div>
                </div>
                <div className="lab-kpi">
                  <div style={{ fontSize: 10, color: 'var(--lab-muted)' }}>PARTICLES</div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{telemetry.particleCount}</div>
                </div>
                <div className="lab-kpi">
                  <div style={{ fontSize: 10, color: 'var(--lab-muted)' }}>SLOUGH / RHO</div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>
                    {telemetry.sloughEvents} &middot; {telemetry.snowDensityKgM3} kg/m&sup3;
                  </div>
                </div>
              </div>
              <div
                className="lab-mono"
                style={{
                  marginTop: 8,
                  fontSize: 11,
                  color: 'var(--lab-accent)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 14,
                }}
              >
                <span>Habit: {telemetry.dominantHabit}</span>
                <span>Frost Pt: {telemetry.frostPointF}&deg;F</span>
                <span>Wet-Bulb: {wetBulbF}&deg;F &middot; Sfc {surfaceTempF}&deg;F</span>
                <span>Dew Pt: {humidity.dewPointF}&deg;F (Spread {humidity.dewDepressionF}&deg;F)</span>
                <span>Air: {air.pressureHpa} hPa &middot; {air.densityKgM3} kg/m&sup3;</span>
                <span>Sun: {solar.elevationDeg}&deg; ({solar.twilightPhase}) &middot; Moon {Math.round(lunar.illumination * 100)}%</span>
                <span>
                  Holidays: {holidayContext.active.length} active
                  {upcomingEvents.length > 0 ? ` / ${upcomingEvents.length} soon` : ''}
                </span>
                {aerosolRegime !== 'none' && <span>Aerosol: {aerosolRegime}</span>}
                {telemetry.activeOptics.length > 0 && <span>Optics: {telemetry.activeOptics.join(', ')}</span>}
                <span>Drop D0: {telemetry.medianDropMm} mm</span>
              </div>
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: '1px solid var(--lab-border)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <WeatherFxBrandMark size="sm" />
                  <WeatherFxBrandMark size="md" />
                  <WeatherFxBrandMark size="lg" px={56} />
                </div>
                <span className="lab-mono" style={{ fontSize: 10.5, color: 'var(--lab-muted)' }}>
                  Bespoke Icon Set (sm / md / lg) &middot; GNU AGPL-3.0
                </span>
              </div>
            </div>

            {/* Asymmetric Curved Compass + Barometer Card + Cascading Pill Row */}
            <div className="lab-arena-row">
              <div data-wfx-circle className="lab-compass lab-mono">
                <div style={{ fontSize: 10, opacity: 0.72 }}>VECTOR</div>
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    transform: `rotate(${telemetry.windAngleDeg}deg)`,
                    margin: '2px 0',
                  }}
                >
                  &rarr;
                </div>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{telemetry.windAngleDeg}&deg;</div>
                <div style={{ fontSize: 10, color: '#7dd3fc' }}>FFT #{spectralSeed}</div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <div
                    data-wfx-pill
                    className="wfx-pill lab-mono"
                    style={{
                      padding: '8px 16px',
                      borderRadius: 9999,
                      border: '1px solid var(--lab-border)',
                      background: 'var(--lab-surface)',
                      fontSize: 11.5,
                      fontWeight: 700,
                    }}
                  >
                    CURVED UNDERSIDE MENISCUS
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWxOverride('wind');
                      setPowerOverride(3);
                    }}
                    className="lab-pill-btn"
                  >
                    Cascade Gusts
                  </button>
                </div>

                <div data-wfx-surface className="wfx-surface lab-card lab-card--sharp">
                  <p className="lab-section-label lab-mono">Asymmetric Catch Deck (4px Radius)</p>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--lab-muted)', lineHeight: 1.5 }}>
                    Every card samples independent 2D FFT corner textures, varied corner sizes, and 1D Kolmogorov drift envelopes.
                    Melt drops and shattered icicles falling from buttons above bounce off this lower ledge.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Multi-Zone Thermal Sensor Matrix (Proves identical-temp non-uniform frost) */}
        <section id="sensor-section" style={{ marginTop: 34 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <div>
              <p className="lab-section-label lab-mono" style={{ marginBottom: 4 }}>Independent Per-Element Seeds</p>
              <h2 style={{ margin: 0, fontSize: 19 }}>Thermal Zone Matrix (Non-Uniform FFT Frost)</h2>
            </div>
            <label className="lab-mono" style={{ fontSize: 12, color: 'var(--lab-muted)', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              Offset ({sensorOffset >= 0 ? `+${sensorOffset}` : sensorOffset}&deg;F)
              <input
                type="range"
                min={-15}
                max={35}
                value={sensorOffset}
                onChange={(e) => setSensorOffset(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="lab-sensor-grid">
            {zones.map((zone) => {
              const p = sensorFrostPower(zone.tempF);
              const badge = sensorFreezeBadgeLabel(zone.tempF);
              const styleVars = getSensorFrostStyle(zone.tempF, isDark, zone.id, spectralSeed);
              return (
                <div
                  key={zone.id}
                  data-wfx-surface
                  data-wfx-temp-frost={p > 0 ? p : undefined}
                  className="wfx-surface wfx-temp-frost lab-card"
                  style={styleVars}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>{zone.name}</span>
                    {badge && (
                      <span
                        className="lab-mono"
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 9999,
                          background: 'rgba(56, 189, 248, 0.16)',
                          color: isDark ? '#bae6fd' : '#0369a1',
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </div>
                  <div className="lab-mono" style={{ fontSize: 28, fontWeight: 800 }}>
                    {zone.tempF}&deg;F
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--lab-muted)', marginTop: 4 }}>{zone.note}</div>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer style={{ marginTop: 'auto', borderTop: '1px solid var(--lab-border)' }}>
        <FooterBasin
          demo
          brand={{
            fleetLabel: 'LAB RIG #04',
            primaryColor: '#1e293b',
            accentColor: '#38bdf8',
          }}
        />
      </footer>
    </div>
  );
}

export function DemoApp() {
  const [telemetry, setTelemetry] = useState<AtmosphereTelemetry>({
    fps: 60,
    windMph: 8,
    windAngleDeg: 18,
    gustFactor: 1.0,
    colliderCount: 0,
    particleCount: 0,
    spectralSeed: 2026,
    intensity: 0.72,
    rarity: 'strong',
    dominantHabit: 'Sector Plates',
    snowDensityKgM3: 108,
    frostPointF: 20,
    sloughEvents: 0,
    medianDropMm: 1.2,
    humidityPct: 84,
    dewPointF: 24,
    dewDepressionF: 4,
    kohlerGrowthFactor: 1.38,
    condensationIndex: 0.45,
    humidityRegimeLabel: 'Marine Layer Dew',
    wetBulbF: 25.4,
    surfaceTempF: 23.1,
    pressureHpa: 1013.2,
    airDensityKgM3: 1.292,
    visibilityKm: 16,
    solarElevationDeg: 18,
    lunarIllumination: 0.45,
    aerosolRegime: 'none',
    secondaryHazards: [],
    activeOptics: [],
    heatIndexF: 27,
    windChillF: 20,
    perfTier: 'balanced',
    perfLabel: 'Balanced',
    displayHz: 60,
    frameWorkMs: 1.0,
    dynamicScale: 1,
  });

  return (
    <AtmosphereProvider
      location={{ lat: 47.6062, lon: -122.3321, name: 'Weather Lab', timeZone: 'America/Los_Angeles' }}
      defaultWx="snow"
      defaultPower={3}
      demo
    >
      <AtmosphereWebGL />
      <AtmosphereLayer locationLabel="Weather Lab" onTelemetry={setTelemetry} />
      <WorkbenchContent telemetry={telemetry} />
    </AtmosphereProvider>
  );
}
