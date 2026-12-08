import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WEATHER_CATALOG,
  isValidWeatherCondition,
  getTierLabel,
  computeOverrideSurface,
  deriveLiveWeatherAndPower,
  detectSpecialEvents,
  parseSpecialEventParam,
  sensorFrostPower,
  sensorFreezeBadgeLabel,
  colliderTopYAt,
  colliderBottomYAt,
  type ActiveCollider,
} from '../dist/core.js';

describe('weatherCatalog', () => {
  it('defines all 14 weather conditions and derives live and manual states', () => {
    assert.equal(WEATHER_CATALOG.length, 14);
    for (const meta of WEATHER_CATALOG) {
      assert.ok(isValidWeatherCondition(meta.id));
    }

    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 72, isDay: true }, null).condition, 'clear');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 26, humidity: 82, isDay: false }, null).condition, 'frost');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 3, tempF: 55, cloudCover: 90 }, null).condition, 'cloudy');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 45, tempF: 50 }, null).condition, 'fog');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 48, tempF: 28 }, null).condition, 'freezing_fog');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 63, tempF: 48, rainMm: 3.5 }, null).condition, 'rain');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 66, tempF: 29, precipMm: 1.5 }, null).condition, 'freezing_rain');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 77, tempF: 33, precipMm: 1.2 }, null).condition, 'sleet');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 73, tempF: 26, snowfallCm: 1.8 }, null).condition, 'snow');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 95, tempF: 68 }, null).condition, 'storm');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 96, tempF: 62 }, null).condition, 'hail');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 1, tempF: 58, windGustsMph: 42 }, null).condition, 'wind');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 94, feelsF: 98, isDay: true }, null).condition, 'heat');

    assert.equal(getTierLabel('haze', 3), 'Smoke Haze');
    assert.deepEqual(computeOverrideSurface('haze', 2), { frostPower: 0, glazePower: 0, frostLevel: 0 });
  });
});

describe('specialEvents', () => {
  it('stacks overlapping Hanukkah and Christmas on Dec 25, 2027', () => {
    const events = detectSpecialEvents(new Date('2027-12-25T14:00:00-05:00'), 'auto', undefined, 'America/New_York');
    const ids = events.map((e) => e.id);
    assert.ok(ids.includes('hanukkah'));
    assert.ok(ids.includes('christmas'));
  });

  it('parses comma-separated event overrides cleanly', () => {
    assert.deepEqual(parseSpecialEventParam('hanukkah,christmas'), ['hanukkah', 'christmas']);
    assert.equal(parseSpecialEventParam('none'), 'none');
    assert.equal(parseSpecialEventParam('auto'), 'auto');
  });
});

describe('frostGenerator sensor thresholds', () => {
  it('maps freezer to warm room temperatures accurately', () => {
    assert.equal(sensorFrostPower(-4), 4);
    assert.equal(sensorFrostPower(18), 3);
    assert.equal(sensorFrostPower(34), 2);
    assert.equal(sensorFrostPower(44), 1);
    assert.equal(sensorFrostPower(68), 0);

    assert.equal(sensorFreezeBadgeLabel(-4), 'Deep Freeze');
    assert.equal(sensorFreezeBadgeLabel(18), 'Hard Freeze');
    assert.equal(sensorFreezeBadgeLabel(34), 'Cooler Frost');
    assert.equal(sensorFreezeBadgeLabel(44), 'Chill Mist');
    assert.equal(sensorFreezeBadgeLabel(68), null);
  });
});

describe('surfacePhysics collider geometry', () => {
  it('computes circular crest top and underside attach coordinates accurately', () => {
    const circleCol: ActiveCollider = {
      el: {} as Element,
      kind: 'circle',
      fixed: false,
      borderRadius: 64,
      borderBottomRadius: 64,
      ringOutset: 4,
      left: 100,
      top: 50,
      width: 128,
      height: 128,
      right: 228,
      bottom: 178,
      radius: 64,
      cx: 164,
      cy: 114,
      state: {
        binWidth: 4,
        snowBins: new Float32Array(32),
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 128,
      },
    };

    const topCenter = colliderTopYAt(circleCol, 64);
    const topOuter = colliderTopYAt(circleCol, 2);
    assert.equal(topCenter, 50);
    assert.equal(topOuter, null);

    const botCenter = colliderBottomYAt(circleCol, 64);
    const botShoulder = colliderBottomYAt(circleCol, 6);
    assert.ok(botCenter !== null && Math.abs(botCenter - 177.2) < 0.01);
    assert.equal(botShoulder, null);
  });
});
