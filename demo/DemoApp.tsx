import { useMemo, useState } from 'react';
import {
  AtmosphereLayer,
  AtmosphereProvider,
  AtmosphereWebGL,
  FooterBasin,
  WEATHER_CATALOG,
  EVENT_CATALOG,
  getSensorFrostStyle,
  sensorFreezeBadgeLabel,
  sensorFrostPower,
  useAtmosphere,
  useIsDark,
  type PowerLevel,
} from '../src';

interface SensorRoom {
  id: string;
  name: string;
  baseTempF: number;
  note: string;
}

const DEFAULT_ROOMS: SensorRoom[] = [
  { id: 'blast', name: 'Blast Freezer #1', baseTempF: -4, note: 'Deep freeze storage' },
  { id: 'ice', name: 'Ice Cream Vault', baseTempF: 18, note: 'Hard freeze holding' },
  { id: 'cooler', name: 'Produce Cooler', baseTempF: 34, note: 'High-humidity chill' },
  { id: 'dock', name: 'Loading Bay #3', baseTempF: 44, note: 'Chilled staging air' },
  { id: 'dry', name: 'Dry Pantry', baseTempF: 68, note: 'Ambient storage' },
];

function DemoContent() {
  const {
    condition,
    power,
    tierLabel,
    activeEvents,
    wxOverride,
    powerOverride,
    eventOverrides,
    setWxOverride,
    setPowerOverride,
    setEventOverrides,
    toggleEventOverride,
    resetOverrides,
  } = useAtmosphere();
  const isDark = useIsDark();
  const [sensorTempOffset, setSensorTempOffset] = useState(0);

  const toggleTheme = () => {
    const root = document.documentElement;
    if (root.classList.contains('dark')) {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
      document.body.style.background = '#f1f5f9';
      document.body.style.color = '#0f172a';
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
      document.body.style.background = '#0b1310';
      document.body.style.color = '#f8fafc';
    }
  };

  const rooms = useMemo(
    () =>
      DEFAULT_ROOMS.map((room) => ({
        ...room,
        tempF: room.baseTempF + sensorTempOffset,
      })),
    [sensorTempOffset],
  );

  const bgSurface = isDark ? 'rgba(19, 31, 26, 0.85)' : 'rgba(255, 255, 255, 0.88)';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)';
  const mutedText = isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(15, 23, 42, 0.68)';

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <header
        data-wfx-header
        className="wfx-header"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 24px',
          borderBottom: `1px solid ${cardBorder}`,
          background: isDark ? 'rgba(11, 19, 16, 0.86)' : 'rgba(248, 250, 252, 0.88)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <strong style={{ letterSpacing: '0.06em', fontSize: 15 }}>WEATHER-FX</strong>
          <span style={{ fontSize: 12, color: mutedText }}>
            P{power} {tierLabel}
            {activeEvents.length > 0 ? ` · ${activeEvents.map((e) => e.shortLabel).join(' + ')}` : ''}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <a
            href="https://github.com/sworrl/weather-fx"
            target="_blank"
            rel="noreferrer"
            style={{
              padding: '7px 14px',
              borderRadius: 9999,
              border: `1px solid ${cardBorder}`,
              background: isDark ? 'rgba(255,255,255,0.06)' : '#ffffff',
              color: isDark ? '#f8fafc' : '#0f172a',
              fontWeight: 600,
              fontSize: 12,
              textDecoration: 'none',
            }}
          >
            GitHub
          </a>
          <button
            type="button"
            onClick={toggleTheme}
            style={{
              padding: '7px 14px',
              borderRadius: 9999,
              border: `1px solid ${cardBorder}`,
              background: isDark ? '#1e293b' : '#ffffff',
              color: isDark ? '#f8fafc' : '#0f172a',
              fontWeight: 600,
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            {isDark ? 'Switch Light' : 'Switch Dark'}
          </button>
          <button
            type="button"
            onClick={() => resetOverrides()}
            style={{
              padding: '7px 14px',
              borderRadius: 9999,
              border: 0,
              background: '#d4a746',
              color: '#111916',
              fontWeight: 700,
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            Reset Auto
          </button>
        </div>
      </header>

      <main style={{ flex: 1, maxWidth: 1120, width: '100%', margin: '0 auto', padding: '44px 20px 64px' }}>
        {/* Hero Section with Circular Crest, Curved Pills, & Interactive Buttons */}
        <section style={{ textAlign: 'center', marginBottom: 48 }}>
          <div
            data-wfx-circle
            style={{
              width: 128,
              height: 128,
              margin: '0 auto 22px',
              borderRadius: '9999px',
              border: '4px solid #d4a746',
              background: 'radial-gradient(circle at 35% 30%, #245740, #0f241b)',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 16px 38px rgba(0,0,0,0.42)',
              color: '#fef3c7',
              fontWeight: 800,
              letterSpacing: '0.08em',
              fontSize: 14,
            }}
          >
            ATMOSPHERE
          </div>

          <div
            data-wfx-pill
            className="wfx-pill"
            style={{
              display: 'inline-block',
              padding: '7px 18px',
              borderRadius: 9999,
              border: `1px solid ${cardBorder}`,
              background: bgSurface,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              marginBottom: 16,
            }}
          >
            Scroll-Locked Surface Physics + WebGL Optics
          </div>

          <h1 style={{ fontSize: 'clamp(28px, 5vw, 48px)', margin: '0 0 12px', fontWeight: 800 }}>
            Real-Time Weather & Seasonal Engine
          </h1>
          <p style={{ maxWidth: 680, margin: '0 auto 24px', color: mutedText, lineHeight: 1.6 }}>
            Move your cursor across cards, crest, pills, and buttons to sweep snow drifts, release droplets,
            scatter settled autumn leaves, or wipe condensation off glass.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
            <button
              type="button"
              onClick={() => {
                setWxOverride('snow');
                setPowerOverride(3);
              }}
              style={{
                padding: '11px 20px',
                borderRadius: 9999,
                border: 0,
                background: '#1e4a37',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Preview Heavy Snow (P3)
            </button>
            <button
              type="button"
              onClick={() => {
                setWxOverride('freezing_rain');
                setPowerOverride(3);
              }}
              style={{
                padding: '11px 20px',
                borderRadius: 9999,
                border: `1px solid ${cardBorder}`,
                background: bgSurface,
                color: isDark ? '#e0f2fe' : '#0f172a',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Preview Freezing Rain + Icicles
            </button>
            <button
              type="button"
              onClick={() => {
                setWxOverride('wind');
                setPowerOverride(3);
              }}
              style={{
                padding: '11px 20px',
                borderRadius: 9999,
                border: 0,
                background: '#d4a746',
                color: '#111916',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Preview Autumn/Spring Gusts
            </button>
          </div>
        </section>

        {/* Controls Panel */}
        <section
          data-wfx-surface
          className="wfx-surface"
          style={{
            padding: 20,
            borderRadius: 16,
            border: `1px solid ${cardBorder}`,
            background: bgSurface,
            marginBottom: 32,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, justifyContent: 'space-between' }}>
            <div style={{ flex: '1 1 360px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em', color: mutedText, marginBottom: 8 }}>
                14 Weather Conditions ({condition.replace('_', ' ')})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {WEATHER_CATALOG.map((w) => {
                  const active = wxOverride === w.id || (wxOverride === 'auto' && condition === w.id);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      data-wfx-ignore
                      onClick={() => setWxOverride(w.id)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 9999,
                        border: `1px solid ${active ? '#38bdf8' : cardBorder}`,
                        background: active ? 'rgba(56,189,248,0.22)' : 'transparent',
                        color: isDark ? '#f8fafc' : '#0f172a',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {w.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ flex: '1 1 260px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.12em', color: mutedText, marginBottom: 8 }}>
                Power Tier (P1 - P4) & Stacked Holidays
              </div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                {([1, 2, 3, 4] as PowerLevel[]).map((lv) => {
                  const active = (powerOverride === 'auto' ? power : powerOverride) === lv;
                  return (
                    <button
                      key={lv}
                      type="button"
                      data-wfx-ignore
                      onClick={() => setPowerOverride(lv)}
                      style={{
                        flex: 1,
                        padding: '6px 0',
                        borderRadius: 8,
                        border: `1px solid ${active ? '#38bdf8' : cardBorder}`,
                        background: active ? 'rgba(56,189,248,0.22)' : 'transparent',
                        color: isDark ? '#f8fafc' : '#0f172a',
                        fontWeight: 700,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      P{lv}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {EVENT_CATALOG.map((ev) => {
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
                      style={{
                        padding: '4px 9px',
                        borderRadius: 9999,
                        border: `1px solid ${active ? ev.accent : cardBorder}`,
                        background: active ? (isDark ? 'rgba(251, 191, 36, 0.22)' : 'rgba(251, 191, 36, 0.28)') : 'transparent',
                        color: isDark ? '#f8fafc' : '#0f172a',
                        fontSize: 10.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {ev.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-wfx-ignore
                  onClick={() => setEventOverrides('none')}
                  style={{
                    padding: '4px 9px',
                    borderRadius: 9999,
                    border: `1px solid ${cardBorder}`,
                    background: 'transparent',
                    color: mutedText,
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Clear Events
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Temperature-Reactive Sensor Tiles */}
        <section id="sensor-section" style={{ marginBottom: 48 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Temperature-Reactive Sensor Overlays</h2>
            <label style={{ fontSize: 12, color: mutedText, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              Temp Offset ({sensorTempOffset >= 0 ? `+${sensorTempOffset}` : sensorTempOffset}°F)
              <input
                type="range"
                min={-15}
                max={35}
                value={sensorTempOffset}
                onChange={(e) => setSensorTempOffset(Number(e.target.value))}
              />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
            {rooms.map((room) => {
              const p = sensorFrostPower(room.tempF);
              const badge = sensorFreezeBadgeLabel(room.tempF);
              const styleVars = getSensorFrostStyle(room.tempF, isDark);
              return (
                <div
                  key={room.id}
                  data-wfx-surface
                  data-wfx-temp-frost={p > 0 ? p : undefined}
                  className="wfx-surface wfx-temp-frost"
                  style={{
                    ...styleVars,
                    padding: 16,
                    borderRadius: 14,
                    border: `1px solid ${cardBorder}`,
                    background: bgSurface,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700 }}>{room.name}</span>
                    {badge && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 800,
                          padding: '2px 6px',
                          borderRadius: 9999,
                          background: 'rgba(125,211,252,0.18)',
                          color: isDark ? '#bae6fd' : '#0369a1',
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800 }}>{room.tempF}°F</div>
                  <div style={{ fontSize: 11, color: mutedText, marginTop: 4 }}>{room.note}</div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Lower Scroll Section */}
        <section
          data-wfx-surface
          className="wfx-surface"
          style={{
            padding: 28,
            borderRadius: 18,
            border: `1px solid ${cardBorder}`,
            background: bgSurface,
            marginBottom: 120,
          }}
        >
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Scroll-Locked Basin & Colliders</h2>
          <p style={{ color: mutedText, marginBottom: 0, lineHeight: 1.6 }}>
            Scroll down to inspect the footer precipitation basin. Accumulated snowdrifts, standing rainwater,
            fracture ice sheets, and fallen leaves settle along the bottom curb with triggerable multi-stage
            mechanical clearing animations.
          </p>
        </section>
      </main>

      <footer style={{ borderTop: `1px solid ${cardBorder}`, paddingTop: 28 }}>
        <FooterBasin
          brand={{
            fleetLabel: 'WEATHER-FX #01',
            primaryColor: '#1e4a37',
            accentColor: '#d4a746',
          }}
        />
      </footer>
    </div>
  );
}

export function DemoApp() {
  return (
    <AtmosphereProvider
      location={{ lat: 40.4406, lon: -79.9959, name: 'Pittsburgh, PA', timeZone: 'America/New_York' }}
      defaultWx="snow"
      defaultPower={3}
    >
      <AtmosphereWebGL />
      <AtmosphereLayer locationLabel="Pittsburgh, PA" />
      <DemoContent />
    </AtmosphereProvider>
  );
}
