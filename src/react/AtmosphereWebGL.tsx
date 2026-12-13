import { useEffect, useRef, useState } from 'react';
import { useAtmosphere } from './AtmosphereContext';
import { useIsDark } from './useIsDark';
import { resolveMotionPhysics } from '../core/deviceMotion';
import { shouldRunRafFrame } from '../core/performanceTuner';
import {
  createWebGpuAtmosphereRenderer,
  type WebGpuAtmosphereRenderer,
  type WebGpuUniformFrame,
} from '../core/webgpuAtmosphere';
import type { AerosolRegime, WeatherCondition } from '../core/weatherCatalog';

type ShaderKind = 'drops' | 'mist' | 'solar' | 'frostglass' | 'humid' | 'vortex' | 'none';

function resolveShaderKind(
  condition: WeatherCondition,
  frostLevel: number,
  isDay: boolean,
  condensationIndex: number,
  aerosolRegime: AerosolRegime,
  hasOptics: boolean,
  forceSolarOptics: boolean,
): ShaderKind {
  if (forceSolarOptics) return 'solar';
  switch (condition) {
    case 'tornado':
    case 'hurricane':
    case 'sandstorm':
    case 'wildfire':
    case 'volcanic_ash':
    case 'blizzard':
      return 'vortex';
    case 'rain':
    case 'freezing_rain':
    case 'storm':
    case 'hail':
      return 'drops';
    case 'fog':
    case 'freezing_fog':
    case 'haze':
    case 'cloudy':
      if (aerosolRegime === 'wildfire_smoke' || aerosolRegime === 'blowing_dust') {
        return 'mist';
      }
      if ((condition === 'cloudy' || condition === 'haze') && condensationIndex >= 0.42 && frostLevel === 0) {
        return 'humid';
      }
      return 'mist';
    case 'frost':
    case 'snow':
      if (frostLevel >= 0.45) return 'frostglass';
      return hasOptics ? 'solar' : 'none';
    case 'heat':
      return condensationIndex >= 0.35 ? 'humid' : 'solar';
    case 'clear':
    case 'wind':
      if (aerosolRegime === 'wildfire_smoke' || aerosolRegime === 'blowing_dust') return 'mist';
      if (frostLevel === 0 && condensationIndex >= 0.18) return 'humid';
      return (condition === 'clear' && isDay) || hasOptics ? 'solar' : 'none';
    default:
      return hasOptics ? 'solar' : 'none';
  }
}

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const DROPS_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_power;
uniform float u_icy;
uniform float u_storm;
uniform float u_dark;
uniform vec2 u_wind_vec;
uniform vec2 u_sun_pos;
uniform float u_rainbow;
uniform vec2 u_mouse;
uniform float u_mouse_power;
uniform float u_quality;
uniform vec2 u_gravity;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 dropLayer(vec2 uv, float scale, float speed, float t, float windSkew) {
  vec2 skewed = vec2(uv.x - uv.y * windSkew * 0.25, uv.y);
  vec2 st = skewed * vec2(scale, scale * 0.42);
  float colShift = hash21(vec2(floor(st.x), 7.0));
  st.y += t * speed + colShift * 5.0;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;

  vec2 n = hash22(id);
  float activeCell = step(n.x, mix(0.28, 0.74, u_power));

  // Furmidge stick-slip motion: drops pause while coalescing, then surge downward
  float rawPhase = fract(t * (0.22 + n.y * 0.42) + n.x * 6.28);
  float stickSlip = smoothstep(0.0, 0.35, rawPhase) * 0.22 + smoothstep(0.35, 1.0, rawPhase) * 0.78;
  float wiggle = sin(st.y * 1.4 + sin(st.y * 0.5) * 2.0 + n.y * 6.28) * 0.12;
  vec2 dropPos = vec2((n.x - 0.5) * 0.48 + wiggle, (stickSlip - 0.5) * 0.64);

  vec2 d = gv - dropPos;
  d.x *= 1.35;
  float r = mix(0.11, 0.20, n.y);
  float dist = length(d);
  float mask = smoothstep(r, r * 0.40, dist) * activeCell;

  // Coalescing trail beads left behind sliding drop
  float trailX = abs(gv.x - dropPos.x);
  float trailMask = smoothstep(r * 0.50, 0.0, trailX) *
    smoothstep(dropPos.y - 0.05, dropPos.y + 0.38, gv.y) *
    smoothstep(0.56, 0.05, gv.y - dropPos.y);
  float trailBeads = smoothstep(0.28, 0.86, sin(gv.y * 30.0 + n.y * 12.0));
  float trail = trailMask * (0.28 + 0.44 * trailBeads) * activeCell;

  vec2 normal = dist < r ? (d / max(0.001, r)) * activeCell : vec2(0.0);
  return vec3(normal * mask, max(mask, trail * 0.65));
}

vec3 spectrumColor(float t) {
  vec3 c = clamp(abs(mod(t * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return c * c * (3.0 - 2.0 * c);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.y;
  vec2 screenUv = gl_FragCoord.xy / u_res.xy;
  float t = u_time;
  float windSkew = clamp(u_wind_vec.x * 0.65, -0.55, 0.55);
  vec2 gLen = length(u_gravity) > 0.01 ? normalize(u_gravity) : vec2(0.0, 1.0);
  vec2 gRight = vec2(gLen.y, gLen.x);
  vec2 gUp = vec2(-gLen.x, gLen.y);
  vec2 aspCenter = vec2(0.5 * (u_res.x / max(1.0, u_res.y)), 0.5);
  vec2 dUv = uv - aspCenter;
  vec2 uvGrav = vec2(dot(dUv, gRight), dot(dUv, gUp)) + aspCenter;

  vec2 st0 = uvGrav * mix(20.0, 28.0, u_power);
  vec2 id0 = floor(st0);
  vec2 gv0 = fract(st0) - 0.5;
  vec2 r0 = hash22(id0);
  float bActive = step(r0.x, mix(0.28, 0.62, u_power));
  float bDist = length(gv0 - (r0 - 0.5) * 0.52);
  float bRad = mix(0.06, 0.13, r0.y);
  float bead = smoothstep(bRad, bRad * 0.32, bDist) * bActive;
  vec2 bNorm = bDist < bRad ? ((gv0 - (r0 - 0.5) * 0.52) / max(0.001, bRad)) * bActive : vec2(0.0);

  vec3 l1 = dropLayer(uvGrav, 7.5, mix(0.32, 0.72, u_power), t, windSkew);
  vec3 l2 = dropLayer(uvGrav + vec2(0.37, 0.11), 12.5, mix(0.22, 0.55, u_power), t * 1.15, windSkew);

  vec2 norm = l1.xy + l2.xy * 0.75 + bNorm * 0.42;
  float wipeDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
  float wipeMask = mix(1.0, smoothstep(0.06, 0.20, wipeDist), clamp(u_mouse_power, 0.0, 1.0) * 0.88);
  float alphaMask = clamp((l1.z * 0.72 + l2.z * 0.52 + bead * 0.36) * wipeMask, 0.0, 1.0);

  float spec = pow(clamp(dot(normalize(vec3(-norm.x, -norm.y, 0.65)), normalize(vec3(-0.55, 0.75, 0.6))), 0.0, 1.0), 8.0) * alphaMask;
  float rim = smoothstep(0.35, 0.9, length(norm)) * alphaMask;

  vec3 icyCol = mix(vec3(0.76, 0.92, 1.0), vec3(0.88, 0.96, 1.0), u_icy);
  vec3 shadeCol = mix(vec3(0.08, 0.22, 0.34), vec3(0.03, 0.08, 0.14), u_dark);

  float anvil = u_storm * smoothstep(0.55, 1.0, screenUv.y) * (0.14 + 0.16 * u_power);
  vec3 anvilCol = vec3(0.04, 0.07, 0.11) * anvil;
  float edgeCond = smoothstep(0.38, 1.0, length((screenUv - 0.5) * vec2(1.15, 1.35))) * wipeMask * 0.08 * (0.25 + u_power);
  vec3 dropCol = mix(shadeCol, icyCol, clamp(spec * 1.35 + rim * 0.45, 0.0, 1.0));
  float dropA = clamp(alphaMask * (0.06 + 0.24 * u_power) + spec * (0.12 + 0.24 * u_power) + edgeCond, 0.0, 0.52);

  // Primary 42-deg rainbow arc during rain + sunbreaks
  vec3 rainbowCol = vec3(0.0);
  float rainbowA = 0.0;
  if (u_rainbow > 0.04) {
    vec2 antiSun = vec2(1.0 - u_sun_pos.x, max(0.05, 0.32 - (u_sun_pos.y - 0.5) * 0.35));
    vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
    float rDist = length((screenUv - antiSun) * asp);
    float band1 = exp(-pow((rDist - 0.58) / 0.052, 2.0));
    float band2 = exp(-pow((rDist - 0.71) / 0.038, 2.0)) * 0.42;
    float specT1 = clamp((rDist - 0.52) / 0.12, 0.0, 1.0);
    float specT2 = clamp(1.0 - (rDist - 0.67) / 0.08, 0.0, 1.0);
    float arcVis = smoothstep(0.10, 0.32, screenUv.y) * u_rainbow;
    rainbowCol = spectrumColor(specT1) * band1 + spectrumColor(specT2) * band2;
    rainbowA = clamp((band1 + band2) * arcVis * 0.20, 0.0, 0.22);
  }

  vec3 premul = dropCol * dropA + anvilCol + rainbowCol * rainbowA;
  float outA = clamp(dropA + anvil * (1.0 - dropA) + rainbowA * (1.0 - dropA), 0.0, 0.58);

  gl_FragColor = vec4(premul, outA);
}
`;

const FROSTGLASS_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_power;
uniform float u_dark;
uniform vec2 u_mouse;
uniform float u_mouse_power;
uniform float u_quality;
uniform vec2 u_gravity;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  float maxOct = mix(2.0, 4.0, clamp(u_quality, 0.0, 1.0));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= maxOct) break;
    v += a * noise(p);
    p *= 2.15;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 centered = (uv - 0.5) * 2.0;
  float rimDist = max(abs(centered.x) * 0.92, abs(centered.y));
  float n = fbm(uv * aspect * 7.5 + vec2(u_time * 0.015, -u_time * 0.01));
  float fine = fbm(uv * aspect * 22.0);
  float crystal = smoothstep(0.45, 0.85, n * 0.65 + fine * 0.35);

  float rimBand = smoothstep(0.68 - u_power * 0.18, 1.04, rimDist + (n - 0.5) * 0.28);
  float meltDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
  float meltMask = mix(1.0, smoothstep(0.08, 0.24, meltDist), clamp(u_mouse_power, 0.0, 1.0) * 0.92);

  float glint = smoothstep(0.76, 0.96, fine) * rimBand;
  vec3 col = mix(vec3(0.76, 0.91, 1.0), vec3(0.95, 0.98, 1.0), glint + (1.0 - u_dark) * 0.25);
  float alpha = clamp((rimBand * crystal * (0.03 + u_power * 0.22) + glint * (0.03 + u_power * 0.09)) * meltMask, 0.0, 0.34);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

const MIST_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_power;
uniform float u_kind;
uniform float u_dark;
uniform float u_humidity;
uniform vec2 u_wind_vec;
uniform float u_aerosol_kind;
uniform float u_vis_alpha;
uniform vec2 u_mouse;
uniform float u_mouse_power;
uniform float u_quality;
uniform vec2 u_gravity;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm3(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<3;i++){ v+=a*noise(p); p*=2.02; a*=0.5; } return v; }
float fbm4(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.02; a*=0.5; } return v; }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 p = vec2(uv.x * (u_res.x / max(1.0, u_res.y)), uv.y);
  float t = u_time * 0.036;
  vec2 advect = u_wind_vec * t * 1.15;

  // Coherent unidirectional wind advection avoids standing-wave boiling between noise octaves
  vec2 q = vec2(fbm3(p * 1.35 - advect * 0.45 + vec2(t * 0.35, 0.0)), fbm3(p * 1.35 - advect * 0.45 + vec2(3.1, -t * 0.22)));
  float n = fbm4(p * 1.85 + q * 0.85 - advect * 0.78 + vec2(t * 0.14, t * 0.09));
  float fine = fbm3(p * 2.85 - advect * 1.05);
  float mist = smoothstep(0.24 - u_power * 0.08, 0.85, n * 0.74 + fine * 0.26);

  vec3 fogCol = u_dark > 0.5 ? vec3(0.76, 0.84, 0.91) : vec3(0.92, 0.96, 0.98);
  vec3 rimeCol = vec3(0.84, 0.94, 1.0);
  vec3 hazeCol = vec3(0.89, 0.68, 0.36);
  vec3 smokeCol = vec3(0.74, 0.36, 0.16);
  vec3 dustCol = vec3(0.82, 0.64, 0.38);
  vec3 cloudCol = u_dark > 0.5 ? vec3(0.18, 0.24, 0.31) : vec3(0.45, 0.53, 0.60);

  vec3 col = fogCol;
  float mask = mist;
  float baseAlpha = 0.0;
  vec2 gM = length(u_gravity) > 0.01 ? normalize(u_gravity) : vec2(0.0, 1.0);
  float upProj = clamp(dot(uv - 0.5, vec2(-gM.x, gM.y)) + 0.5, 0.0, 1.0);
  float crossProj = dot(uv - 0.5, vec2(gM.y, gM.x));

  if (u_aerosol_kind > 1.5 && u_aerosol_kind < 2.5) {
    // Wildfire smoke: deep warm-reddish Mie scattering + upper inversion band
    float band = mix(0.65, 1.0, smoothstep(0.12, 0.88, upProj));
    col = smokeCol;
    baseAlpha = mask * band * max(0.08 + u_power * 0.22, u_vis_alpha * 0.55);
  } else if (u_aerosol_kind >= 2.5) {
    // Blowing dust / haboob saltation denser near ground
    float groundBias = mix(1.0, 0.42, smoothstep(0.0, 0.82, upProj));
    col = dustCol;
    baseAlpha = mask * groundBias * max(0.08 + u_power * 0.22, u_vis_alpha * 0.55);
  } else if (u_kind < 0.5) {
    // Stratification: calm conditions pool radiation fog near tilted ground; windy advection rolls across frame
    float windSpeed = length(u_wind_vec);
    float calmWeight = clamp(1.0 - windSpeed * 0.7, 0.0, 1.0);
    float radGroundPool = smoothstep(0.66, 0.04, upProj);
    float advectSheet = mix(0.42, 1.0, smoothstep(0.74, 0.08, upProj) * 0.55 + abs(crossProj) * 0.85);
    float edgeWeight = mix(advectSheet, radGroundPool, calmWeight * 0.65);
    col = fogCol;
    baseAlpha = mask * edgeWeight * max(0.05 + u_power * 0.28, u_vis_alpha * 0.62);

    // Subtle Beysens coastal lens beads along viewport margins during humid fog-bank states
    vec2 centered = (uv - 0.5) * vec2(1.12, 1.32);
    float rimZone = smoothstep(0.44, 0.96, length(centered));
    vec2 st = p * 28.0;
    vec2 gid = floor(st);
    vec2 gv = fract(st) - 0.5;
    vec2 rn = hash22(gid);
    float bActive = step(rn.x, u_humidity * 0.62);
    float bDist = length(gv - (rn - 0.5) * 0.5);
    float bRad = mix(0.08, 0.22, rn.y);
    float bead = smoothstep(bRad, bRad * 0.35, bDist) * bActive * rimZone;
    float wipeDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
    float wipeMask = mix(1.0, smoothstep(0.06, 0.22, wipeDist), clamp(u_mouse_power, 0.0, 1.0) * 0.92);
    baseAlpha = clamp(baseAlpha + bead * 0.14 * u_humidity * wipeMask, 0.0, 0.52);
    col = mix(col, vec3(0.86, 0.95, 1.0), bead * 0.35 * u_humidity);
  } else if (u_kind < 1.5) {
    float glint = smoothstep(0.84, 0.97, fine) * mist;
    col = mix(rimeCol, vec3(1.0), glint);
    baseAlpha = mask * (0.05 + u_power * 0.26) + glint * (0.04 + u_power * 0.12);
  } else if (u_kind < 2.5) {
    col = hazeCol;
    baseAlpha = mask * (0.04 + u_power * 0.22);
  } else {
    float topBand = smoothstep(0.32, 1.0, upProj);
    col = cloudCol;
    baseAlpha = mask * topBand * (0.06 + u_power * 0.25);
  }

  float dither = (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  float outA = clamp(baseAlpha + dither, 0.0, 0.52);
  gl_FragColor = vec4(col * outA, outA);
}
`;

const HUMID_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_humidity;
uniform float u_mie;
uniform float u_dark;
uniform vec2 u_mouse;
uniform float u_mouse_power;
uniform float u_quality;
uniform vec2 u_gravity;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  float maxOct = mix(2.0, 4.0, clamp(u_quality, 0.0, 1.0));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= maxOct) break;
    v += a * noise(p);
    p *= 2.08;
    a *= 0.5;
  }
  return v;
}

vec3 cellBeads(vec2 uvAsp, float scale, float thresh) {
  vec2 st = uvAsp * scale;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec2 rn = hash22(id);
  float active = step(rn.x, thresh);
  vec2 offset = (rn - 0.5) * 0.48;
  vec2 d = gv - offset;
  float r = mix(0.08, 0.24, rn.y);
  float dist = length(d);
  float mask = smoothstep(r, r * 0.34, dist) * active;
  vec2 norm = dist < r ? (d / max(0.001, r)) * active : vec2(0.0);
  return vec3(norm * mask, mask);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 aspect = uv * vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 centered = (uv - 0.5) * vec2(1.08, 1.24);
  float rimDist = length(centered);

  float n = fbm(aspect * 3.1 + vec2(u_time * 0.02, -u_time * 0.012));
  float breathZone = smoothstep(0.42 - u_humidity * 0.16, 1.04, rimDist + (n - 0.5) * 0.24);

  vec3 coarse = cellBeads(aspect, 18.0, 0.24 + u_humidity * 0.52);
  vec3 fine = cellBeads(aspect + vec2(0.41, 0.19), 34.0, 0.35 + u_humidity * 0.55);

  float wipeDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
  float wipeMask = mix(1.0, smoothstep(0.06, 0.23, wipeDist), clamp(u_mouse_power, 0.0, 1.0) * 0.92);

  vec2 norm = coarse.xy + fine.xy * 0.65;
  float dropMask = clamp((coarse.z * 0.72 + fine.z * 0.45) * breathZone * wipeMask, 0.0, 1.0);
  float spec = pow(clamp(dot(normalize(vec3(-norm.x, -norm.y, 0.72)), normalize(vec3(-0.5, 0.76, 0.62))), 0.0, 1.0), 7.0) * dropMask;

  float mieVeil = n * (0.04 + u_mie * 0.14) * mix(0.45, 1.0, breathZone) * wipeMask;
  float filmAlpha = breathZone * (0.03 + u_humidity * 0.14) * wipeMask;
  float alpha = clamp(filmAlpha + dropMask * (0.06 + u_humidity * 0.20) + spec * 0.22 + mieVeil, 0.0, 0.42);

  vec3 vaporCol = u_dark > 0.5 ? vec3(0.68, 0.83, 0.93) : vec3(0.88, 0.95, 0.99);
  vec3 dropCol = mix(vaporCol, vec3(0.95, 0.99, 1.0), clamp(spec * 1.4, 0.0, 1.0));
  gl_FragColor = vec4(dropCol * alpha, alpha);
}
`;

const SOLAR_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_power;
uniform float u_heat;
uniform vec2 u_sun_pos;
uniform float u_sun_elev;
uniform float u_shimmer;
uniform float u_rainbow;
uniform float u_halo;
uniform float u_aurora;
uniform float u_light_pillar;
uniform float u_quality;
uniform vec2 u_gravity;
uniform float u_mie_g;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float solarFbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  float maxOct = mix(2.0, 4.0, clamp(u_quality, 0.0, 1.0));
  for (int i = 0; i < 4; i++) {
    if (float(i) >= maxOct) break;
    v += a * noise(p);
    p = p * 2.07 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec3 spectrumColor(float t) {
  vec3 c = clamp(abs(mod(t * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return c * c * (3.0 - 2.0 * c);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  // Anchor solar core along the upper sky rim behind fixed headers so light pours down cleanly
  vec2 src = vec2(
    clamp(u_sun_pos.x, 0.12, 0.88),
    mix(0.94, 1.03, clamp(0.65 - u_sun_elev / 120.0, 0.0, 1.0))
  );
  vec2 d = (uv - src) * asp;
  float dist = length(d);
  vec2 rayDir = d / max(0.0005, dist);

  float dayMask = smoothstep(-4.0, 8.0, u_sun_elev);
  float lowSunWarmth = clamp(1.0 - u_sun_elev / 28.0, 0.0, 1.0);

  // Henyey-Greenstein Mie forward scattering aureole + atmospheric horizon dome
  float gMie = clamp(u_mie_g, 0.1, 0.92);
  float cosMu = clamp(1.0 - dist * 1.15, -1.0, 1.0);
  float hgDenom = max(0.06, 1.0 + gMie * gMie - 2.0 * gMie * cosMu);
  float hgPhase = ((1.0 - gMie * gMie) / (hgDenom * sqrt(hgDenom))) * 0.085;
  float coreGlow = exp(-dist * 5.2);
  float mieBloom = mix(exp(-dist * 1.48), hgPhase, 0.45);
  float upperWash = smoothstep(0.28, 1.02, uv.y) * exp(-abs(uv.x - src.x) * 1.85);

  // Organic asymmetric downward crepuscular shafts aligned with true gravity vector
  vec2 downG = length(u_gravity) > 0.01 ? normalize(vec2(u_gravity.x * 0.45, -max(0.35, abs(u_gravity.y)))) : vec2(0.0, -1.0);
  float downMask = smoothstep(-0.18, 0.42, dot(rayDir, downG));
  float shaftMacro = solarFbm(vec2(rayDir.x * 3.8 + u_time * 0.015, rayDir.x * 1.4 - u_time * 0.009));
  float shaftFine = solarFbm(vec2(rayDir.x * 9.5 - u_time * 0.022, dist * 0.55 + u_time * 0.012));
  float shafts = pow(clamp(shaftMacro * 0.65 + shaftFine * 0.35, 0.0, 1.0), 2.15)
    * exp(-dist * 1.65)
    * downMask
    * mix(0.45, 1.0, clamp(u_quality, 0.0, 1.0));

  // Soft anamorphic optical streak along upper sky rim (enabled on high/ultra)
  float anamorphic = smoothstep(0.55, 0.92, u_quality)
    * exp(-abs(d.y) * 28.0)
    * exp(-abs(d.x) * 3.6)
    * 0.18;

  // Gentle rising thermal convection plumes without high-frequency stripe strobing
  float shimmerWeight = max(u_heat, u_shimmer);
  float mirage = shimmerWeight * (0.5 + 0.5 * sin(uv.y * 16.0 - u_time * 1.15 + noise(uv * 5.0 - vec2(0.0, u_time * 0.28)) * 2.1))
    * smoothstep(0.42, 0.0, uv.y) * 0.065 * max(0.35, u_power);

  vec3 coreCol = vec3(1.0, 0.96, 0.84);
  vec3 warmCol = mix(vec3(1.0, 0.88, 0.62), vec3(1.0, 0.54, 0.24), max(u_heat * 0.65, lowSunWarmth * 0.58));
  float solarEnergy = (coreGlow * 0.42 + mieBloom * 0.34 + upperWash * 0.16 + shafts * 0.34 + anamorphic) * dayMask;
  float a = clamp(solarEnergy * (0.045 + u_power * 0.11) + mirage * 0.9, 0.0, 0.28);
  vec3 col = mix(warmCol, coreCol, clamp(coreGlow * 0.85, 0.0, 1.0));
  vec3 premul = col * a;

  // 42-deg primary + 51-deg secondary rainbow arcs
  if (u_rainbow > 0.04) {
    vec2 antiSun = vec2(1.0 - src.x, max(0.10, 0.34 - (src.y - 0.5) * 0.25));
    float rDist = length((uv - antiSun) * asp);
    float band1 = exp(-pow((rDist - 0.56) / 0.05, 2.0));
    float band2 = exp(-pow((rDist - 0.70) / 0.038, 2.0)) * 0.42;
    float specT1 = clamp((rDist - 0.50) / 0.12, 0.0, 1.0);
    float specT2 = clamp(1.0 - (rDist - 0.66) / 0.08, 0.0, 1.0);
    vec3 rCol = spectrumColor(specT1) * band1 + spectrumColor(specT2) * band2;
    float rA = clamp((band1 + band2) * smoothstep(0.08, 0.32, uv.y) * u_rainbow * 0.26, 0.0, 0.26);
    premul += rCol * rA;
    a = clamp(a + rA, 0.0, 0.36);
  }

  // 22-deg ice crystal halo + lateral sundogs (parhelia)
  if (u_halo > 0.04) {
    float ring22 = exp(-pow((dist - 0.34) / 0.026, 2.0));
    float parheliaL = exp(-pow(length((uv - (src + vec2(-0.34 / asp.x, 0.0))) * asp) / 0.055, 2.0));
    float parheliaR = exp(-pow(length((uv - (src + vec2(0.34 / asp.x, 0.0))) * asp) / 0.055, 2.0));
    float haloT = clamp((dist - 0.31) / 0.06, 0.0, 1.0);
    vec3 haloCol = mix(vec3(1.0, 0.85, 0.68), vec3(0.84, 0.94, 1.0), haloT);
    float hA = clamp((ring22 * 0.22 + (parheliaL + parheliaR) * 0.26) * u_halo, 0.0, 0.28);
    premul += haloCol * hA;
    a = clamp(a + hA, 0.0, 0.36);
  }

  // Sub-zero vertical light pillars above ground/horizon reflections
  if (u_light_pillar > 0.04) {
    float p1 = exp(-abs(uv.x - 0.24) * 32.0) * smoothstep(0.05, 0.65, uv.y);
    float p2 = exp(-abs(uv.x - 0.52) * 26.0) * smoothstep(0.02, 0.72, uv.y);
    float p3 = exp(-abs(uv.x - 0.79) * 30.0) * smoothstep(0.08, 0.68, uv.y);
    float pil = clamp((p1 * 0.7 + p2 + p3 * 0.8) * u_light_pillar * 0.28, 0.0, 0.28);
    premul += vec3(0.78, 0.92, 1.0) * pil;
    a = clamp(a + pil, 0.0, 0.40);
  }

  // Geomagnetic aurora curtains across upper night sky
  if (u_aurora > 0.04) {
    float wave = sin(uv.x * 6.2 + u_time * 0.28 + noise(vec2(uv.x * 3.2, u_time * 0.15)) * 3.0);
    float curtain = smoothstep(0.46, 0.96, uv.y + wave * 0.08) *
      smoothstep(1.02, 0.72, uv.y) *
      (0.55 + 0.45 * noise(vec2(uv.x * 9.0 - u_time * 0.22, uv.y * 2.4)));
    float bandShift = clamp((uv.y - 0.52) * 2.2, 0.0, 1.0);
    vec3 aurCol = mix(vec3(0.18, 0.92, 0.56), vec3(0.58, 0.36, 0.95), bandShift);
    float auA = clamp(curtain * u_aurora * 0.34, 0.0, 0.34);
    premul += aurCol * auA;
    a = clamp(a + auA, 0.0, 0.40);
  }

  gl_FragColor = vec4(premul, a);
}
`;

const VORTEX_FRAG = `
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform float u_power;
uniform float u_kind;
uniform vec2 u_wind_vec;
uniform float u_quality;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm3(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<3;i++){ v+=a*noise(p); p*=2.02; a*=0.5; } return v; }
float fbm4(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.04; a*=0.5; } return v; }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 asp = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 p = uv * asp;
  float t = u_time * 0.18;
  vec3 col = vec3(0.18, 0.26, 0.22);
  float outA = 0.0;

  if (u_kind < 0.5) {
    float cx = 0.5 + sin(u_time * 0.22) * 0.16 + noise(vec2(uv.y * 2.4 - u_time * 0.65, 1.3)) * 0.08 * (1.0 - uv.y);
    float fw = mix(0.025, 0.18, pow(uv.y, 1.65)) * (0.75 + u_power * 0.35);
    float dx = abs(uv.x - cx);
    float swirl = fbm4(vec2((uv.x - cx) * 14.0 + sin(uv.y * 12.0 - u_time * 4.2), uv.y * 8.0 - u_time * 2.4));
    float funnel = smoothstep(fw * 1.45, fw * 0.22, dx + (swirl - 0.5) * 0.045);
    float greenVault = fbm3(p * 1.7 + vec2(t * 0.9, t * 0.2)) * smoothstep(0.25, 1.0, uv.y);
    col = mix(vec3(0.14, 0.34, 0.24), vec3(0.42, 0.48, 0.52), funnel);
    outA = clamp(greenVault * (0.12 + u_power * 0.18) + funnel * (0.18 + u_power * 0.22), 0.0, 0.48);
  } else if (u_kind < 1.5) {
    vec2 ctr = vec2(0.5, 0.54) * asp;
    vec2 d = p - ctr;
    float r = max(0.02, length(d));
    float ang = atan(d.y, d.x);
    float spiral = fbm4(vec2(log(r + 0.08) * 3.2 - u_time * 0.45, ang * 2.0 + r * 4.5 - u_time * 0.85));
    float eye = smoothstep(0.09, 0.28, r);
    col = mix(vec3(0.12, 0.20, 0.28), vec3(0.56, 0.72, 0.82), spiral * 0.65);
    outA = clamp(spiral * eye * (0.16 + u_power * 0.26), 0.0, 0.48);
  } else if (u_kind < 2.5) {
    float wave = fbm4(p * 1.9 - vec2(u_wind_vec.x * u_time * 0.14, u_time * 0.05));
    float wall = smoothstep(0.95, 0.08, uv.y + (wave - 0.5) * 0.32);
    col = mix(vec3(0.76, 0.48, 0.20), vec3(0.90, 0.70, 0.38), wave);
    outA = clamp(wall * (0.28 + wave * 0.72) * (0.14 + u_power * 0.28), 0.0, 0.48);
  } else if (u_kind < 3.5) {
    float smoke = fbm4(p * 1.7 + vec2(t * 0.4, -t * 0.65));
    float crown = exp(-uv.y * 2.4) * (0.45 + 0.55 * fbm3(vec2(uv.x * 5.0 - u_time * 0.35, u_time * 0.2)));
    col = mix(vec3(0.36, 0.18, 0.12), vec3(0.96, 0.42, 0.10), clamp(crown * 1.3, 0.0, 1.0));
    outA = clamp((smoke * 0.22 + crown * 0.28) * (0.45 + u_power * 0.45), 0.0, 0.48);
  } else if (u_kind < 4.5) {
    float ash = fbm4(p * 2.1 - vec2(u_time * 0.05, -u_time * 0.09));
    float umbrella = smoothstep(0.18, 0.96, uv.y + (ash - 0.5) * 0.22);
    col = mix(vec3(0.18, 0.19, 0.22), vec3(0.42, 0.38, 0.36), ash * 0.5);
    outA = clamp((0.25 + ash * 0.75) * mix(0.45, 1.0, umbrella) * (0.14 + u_power * 0.26), 0.0, 0.50);
  } else {
    float streak = fbm4(vec2(p.x * 1.2 - u_time * 0.65, p.y * 6.5 - u_time * 0.22));
    col = vec3(0.90, 0.96, 1.0);
    outA = clamp(smoothstep(0.28, 0.88, streak) * (0.14 + u_power * 0.26), 0.0, 0.46);
  }

  float dither = (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  outA = clamp(outA + dither, 0.0, 0.52);
  gl_FragColor = vec4(col * outA, outA);
}
`;

export function AtmosphereWebGL() {
  const {
    enabled,
    condition,
    intensity,
    frost,
    humidity,
    weather,
    slot,
    solar,
    windDirectionDeg,
    aerosolRegime,
    optics,
    opticsOverride,
    thermal,
    visibilityKm,
    getDeviceMotion,
    performanceProfile,
    performanceGovernor,
  } = useAtmosphere();
  const isDark = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gpuFallbackNonce, setGpuFallbackNonce] = useState(0);

  const isDay = weather.available ? weather.isDay !== false : slot !== 'night' && slot !== 'pre-dawn' && slot !== 'dusk';
  const hasOptics =
    optics.rainbowStrength >= 0.08 ||
    optics.iceHaloStrength >= 0.08 ||
    optics.auroraStrength >= 0.08 ||
    optics.lightPillarStrength >= 0.08;
  const forceSolarOptics =
    opticsOverride === 'rainbow' || opticsOverride === 'halo' || opticsOverride === 'aurora';
  const shaderKind =
    enabled && performanceProfile.webglEnabled
      ? resolveShaderKind(
          condition,
          frost.level,
          isDay,
          humidity.condensationIndex,
          aerosolRegime,
          hasOptics,
          forceSolarOptics,
        )
      : 'none';

  const perfProfileRef = useRef(performanceProfile);
  const perfGovernorRef = useRef(performanceGovernor);
  const getMotionRef = useRef(getDeviceMotion);
  const resizeRef = useRef<(() => void) | null>(null);

  const intensityRef = useRef(intensity);
  const conditionRef = useRef(condition);
  const darkRef = useRef(isDark);
  const humidityCondRef = useRef(humidity.condensationIndex);
  const mieBloomRef = useRef(humidity.mieBloom);
  const sunPosRef = useRef<[number, number]>([solar.screenX, 1 - solar.screenY]);
  const sunElevRef = useRef(solar.elevationDeg);
  const windVecRef = useRef<[number, number]>([0.2, 0]);
  const shimmerRef = useRef(thermal.shimmerIndex);
  const rainbowRef = useRef(optics.rainbowStrength);
  const haloRef = useRef(optics.iceHaloStrength);
  const auroraRef = useRef(optics.auroraStrength);
  const lightPillarRef = useRef(optics.lightPillarStrength);
  const aerosolKindRef = useRef(0);
  const visAlphaRef = useRef(0);
  const smoothGravRef = useRef<[number, number]>([0, 1]);

  useEffect(() => {
    intensityRef.current = intensity;
    conditionRef.current = condition;
    darkRef.current = isDark;
    humidityCondRef.current = humidity.condensationIndex;
    mieBloomRef.current = humidity.mieBloom;
    sunPosRef.current = [solar.screenX, 1 - solar.screenY];
    sunElevRef.current = solar.elevationDeg;
    const rad = (windDirectionDeg * Math.PI) / 180;
    const windSpeedNorm = Math.min(1.5, (frost.windMph || 4) / 25);
    windVecRef.current = [Math.sin(rad) * windSpeedNorm, -Math.cos(rad) * windSpeedNorm * 0.4];
    shimmerRef.current = thermal.shimmerIndex;
    rainbowRef.current = optics.rainbowStrength;
    haloRef.current = optics.iceHaloStrength;
    auroraRef.current = optics.auroraStrength;
    lightPillarRef.current = optics.lightPillarStrength;
    aerosolKindRef.current =
      aerosolRegime === 'wildfire_smoke'
        ? 2
        : aerosolRegime === 'blowing_dust' || aerosolRegime === 'volcanic_ash'
          ? 3
          : aerosolRegime === 'urban_haze'
            ? 1
            : 0;
    visAlphaRef.current = Math.max(0, Math.min(0.85, 1 - Math.exp(-0.22 / Math.max(0.08, visibilityKm))));
    const prevScale = perfProfileRef.current.webglScale;
    const prevDpr = perfProfileRef.current.dprCap;
    perfProfileRef.current = performanceProfile;
    perfGovernorRef.current = performanceGovernor;
    getMotionRef.current = getDeviceMotion;
    if (prevScale !== performanceProfile.webglScale || prevDpr !== performanceProfile.dprCap) {
      resizeRef.current?.();
    }
  }, [
    intensity,
    condition,
    isDark,
    humidity.condensationIndex,
    humidity.mieBloom,
    solar.screenX,
    solar.screenY,
    solar.elevationDeg,
    windDirectionDeg,
    frost.windMph,
    thermal.shimmerIndex,
    optics.rainbowStrength,
    optics.iceHaloStrength,
    optics.auroraStrength,
    optics.lightPillarStrength,
    aerosolRegime,
    visibilityKm,
    getDeviceMotion,
    performanceProfile,
    performanceGovernor,
  ]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || shaderKind === 'none') return;

    let disposed = false;
    let raf = 0;
    let last = performance.now();
    let t = 0;
    let gpuRenderer: WebGpuAtmosphereRenderer | null = null;
    let glCleanup: (() => void) | null = null;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const mouseState = { x: -1, y: -1, power: 0, lastAt: 0 };

    const onPointerMove = (e: PointerEvent) => {
      const vw = Math.max(1, window.innerWidth || 1280);
      const vh = Math.max(1, window.innerHeight || 720);
      mouseState.x = e.clientX / vw;
      mouseState.y = 1 - e.clientY / vh;
      mouseState.power = 1.0;
      mouseState.lastAt = performance.now();
    };
    const onPointerLeave = () => {
      mouseState.power = 0;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    const computeCanvasSize = () => {
      const prof = perfProfileRef.current;
      const scale = prof.webglScale > 0 ? prof.webglScale : 0.55;
      const dpr = Math.min(window.devicePixelRatio || 1, prof.dprCap) * scale;
      const w = Math.max(1, Math.floor((window.innerWidth || 1280) * dpr));
      const h = Math.max(1, Math.floor((window.innerHeight || 720) * dpr));
      return { w, h };
    };

    const buildUniformFrame = (timeSec: number, dtSec: number): WebGpuUniformFrame => {
      const cond = conditionRef.current;
      const pNorm = 0.06 + Math.pow(Math.max(0, Math.min(1, intensityRef.current)), 1.05) * 1.19;
      if (mouseState.power > 0.005 && performance.now() - mouseState.lastAt > 90) {
        mouseState.power = Math.max(0, mouseState.power - 0.032);
      }
      const mv = resolveMotionPhysics(getMotionRef.current());
      const alphaG = 1 - Math.exp(-Math.max(0.001, dtSec) * 5.5);
      const sx = smoothGravRef.current[0] + (mv.gx - smoothGravRef.current[0]) * alphaG;
      const sy = smoothGravRef.current[1] + (mv.gy - smoothGravRef.current[1]) * alphaG;
      smoothGravRef.current[0] = sx;
      smoothGravRef.current[1] = sy;

      const kindVal =
        shaderKind === 'vortex'
          ? cond === 'tornado'
            ? 0
            : cond === 'hurricane'
              ? 1
              : cond === 'sandstorm'
                ? 2
                : cond === 'wildfire'
                  ? 3
                  : cond === 'volcanic_ash'
                    ? 4
                    : 5
          : cond === 'fog'
            ? 0
            : cond === 'freezing_fog'
              ? 1
              : cond === 'haze'
                ? 2
                : 3;

      return {
        timeSec,
        width: cv.width,
        height: cv.height,
        power: pNorm,
        dark: darkRef.current ? 1 : 0,
        icy: cond === 'freezing_rain' || cond === 'hail' ? 1 : 0,
        storm: cond === 'storm' || cond === 'hail' || cond === 'hurricane' || cond === 'tornado' ? 1 : 0,
        kind: kindVal,
        heat: cond === 'heat' ? 1 : 0,
        humidity: humidityCondRef.current,
        mie: mieBloomRef.current,
        sunX: sunPosRef.current[0],
        sunY: sunPosRef.current[1],
        sunElev: sunElevRef.current,
        windX: windVecRef.current[0],
        windY: windVecRef.current[1],
        shimmer: shimmerRef.current,
        rainbow: rainbowRef.current,
        halo: haloRef.current,
        aurora: auroraRef.current,
        lightPillar: lightPillarRef.current,
        aerosolKind: aerosolKindRef.current,
        visAlpha: visAlphaRef.current,
        mouseX: mouseState.x,
        mouseY: mouseState.y,
        mousePower: mouseState.power,
        quality: perfProfileRef.current.webglQuality,
        gravityX: sx,
        gravityY: sy,
        mieG: 0.72 + Math.min(0.16, mieBloomRef.current * 0.14),
      };
    };

    const initWebGl = () => {
      if (disposed) return;
      const glOpts: WebGLContextAttributes = {
        antialias: false,
        alpha: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
        desynchronized: true,
      };
      const gl2 = cv.getContext('webgl2', glOpts) as WebGLRenderingContext | null;
      const gl = gl2 ?? (cv.getContext('webgl', glOpts) as WebGLRenderingContext | null);
      if (!gl) return;
      cv.setAttribute('data-wfx-gpu', gl2 ? 'webgl2' : 'webgl1');

      const fragSrc =
        shaderKind === 'drops'
          ? DROPS_FRAG
          : shaderKind === 'mist'
            ? MIST_FRAG
            : shaderKind === 'frostglass'
              ? FROSTGLASS_FRAG
              : shaderKind === 'humid'
                ? HUMID_FRAG
                : shaderKind === 'vortex'
                  ? VORTEX_FRAG
                  : SOLAR_FRAG;

      const compile = (type: number, src: string) => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          console.warn('[weather-fx WebGL] shader compile error', gl.getShaderInfoLog(sh));
          gl.deleteShader(sh);
          return null;
        }
        return sh;
      };

      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
      if (!vs || !fs) return;

      const prog = gl.createProgram();
      if (!prog) return;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return;
      }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const U = {
        time: gl.getUniformLocation(prog, 'u_time'),
        res: gl.getUniformLocation(prog, 'u_res'),
        power: gl.getUniformLocation(prog, 'u_power'),
        icy: gl.getUniformLocation(prog, 'u_icy'),
        storm: gl.getUniformLocation(prog, 'u_storm'),
        dark: gl.getUniformLocation(prog, 'u_dark'),
        kind: gl.getUniformLocation(prog, 'u_kind'),
        heat: gl.getUniformLocation(prog, 'u_heat'),
        humidity: gl.getUniformLocation(prog, 'u_humidity'),
        mie: gl.getUniformLocation(prog, 'u_mie'),
        sunPos: gl.getUniformLocation(prog, 'u_sun_pos'),
        sunElev: gl.getUniformLocation(prog, 'u_sun_elev'),
        windVec: gl.getUniformLocation(prog, 'u_wind_vec'),
        shimmer: gl.getUniformLocation(prog, 'u_shimmer'),
        rainbow: gl.getUniformLocation(prog, 'u_rainbow'),
        halo: gl.getUniformLocation(prog, 'u_halo'),
        aurora: gl.getUniformLocation(prog, 'u_aurora'),
        lightPillar: gl.getUniformLocation(prog, 'u_light_pillar'),
        aerosolKind: gl.getUniformLocation(prog, 'u_aerosol_kind'),
        visAlpha: gl.getUniformLocation(prog, 'u_vis_alpha'),
        mouse: gl.getUniformLocation(prog, 'u_mouse'),
        mousePower: gl.getUniformLocation(prog, 'u_mouse_power'),
        quality: gl.getUniformLocation(prog, 'u_quality'),
        gravity: gl.getUniformLocation(prog, 'u_gravity'),
        mieG: gl.getUniformLocation(prog, 'u_mie_g'),
      };

      const onResize = () => {
        const { w, h } = computeCanvasSize();
        if (cv.width !== w || cv.height !== h) {
          cv.width = w;
          cv.height = h;
          gl.viewport(0, 0, w, h);
        }
      };
      resizeRef.current = onResize;
      onResize();
      window.addEventListener('resize', onResize);

      const renderGl = (timeSec: number, dtSec: number) => {
        const f = buildUniformFrame(timeSec, dtSec);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(U.time, f.timeSec);
        gl.uniform2f(U.res, f.width, f.height);
        gl.uniform1f(U.power, f.power);
        if (U.dark) gl.uniform1f(U.dark, f.dark);
        if (U.icy) gl.uniform1f(U.icy, f.icy);
        if (U.storm) gl.uniform1f(U.storm, f.storm);
        if (U.kind) gl.uniform1f(U.kind, f.kind);
        if (U.heat) gl.uniform1f(U.heat, f.heat);
        if (U.humidity) gl.uniform1f(U.humidity, f.humidity);
        if (U.mie) gl.uniform1f(U.mie, f.mie);
        if (U.sunPos) gl.uniform2f(U.sunPos, f.sunX, f.sunY);
        if (U.sunElev) gl.uniform1f(U.sunElev, f.sunElev);
        if (U.windVec) gl.uniform2f(U.windVec, f.windX, f.windY);
        if (U.shimmer) gl.uniform1f(U.shimmer, f.shimmer);
        if (U.rainbow) gl.uniform1f(U.rainbow, f.rainbow);
        if (U.halo) gl.uniform1f(U.halo, f.halo);
        if (U.aurora) gl.uniform1f(U.aurora, f.aurora);
        if (U.lightPillar) gl.uniform1f(U.lightPillar, f.lightPillar);
        if (U.aerosolKind) gl.uniform1f(U.aerosolKind, f.aerosolKind);
        if (U.visAlpha) gl.uniform1f(U.visAlpha, f.visAlpha);
        if (U.mouse) gl.uniform2f(U.mouse, f.mouseX, f.mouseY);
        if (U.mousePower) gl.uniform1f(U.mousePower, f.mousePower);
        if (U.quality) gl.uniform1f(U.quality, f.quality);
        if (U.gravity) gl.uniform2f(U.gravity, f.gravityX, f.gravityY);
        if (U.mieG) gl.uniform1f(U.mieG, f.mieG);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };

      glCleanup = () => {
        window.removeEventListener('resize', onResize);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteBuffer(buf);
      };

      if (reduce) {
        renderGl(1.5, 0.016);
        return;
      }

      const loop = (now: number) => {
        if (disposed) return;
        raf = requestAnimationFrame(loop);
        const gov = perfGovernorRef.current;
        const targetFps = Math.max(60, gov ? gov.getEffectiveTargetFps('webgl') : perfProfileRef.current.webglFps || 60);
        const displayHz = gov ? gov.getDisplayHz() : targetFps;
        if (document.hidden || !shouldRunRafFrame(now, last, targetFps, displayHz)) return;
        const dt = Math.min(now - last, 50);
        last = now;
        t += dt * 0.001;
        renderGl(t, dt * 0.001);
      };
      raf = requestAnimationFrame(loop);
    };

    const tryWebGpu =
      perfProfileRef.current.webgpuEnabled &&
      gpuFallbackNonce === 0 &&
      typeof navigator !== 'undefined' &&
      'gpu' in navigator;

    if (tryWebGpu) {
      void createWebGpuAtmosphereRenderer(cv, shaderKind, () => {
        if (!disposed) setGpuFallbackNonce((n) => n + 1);
      }).then((renderer) => {
        if (disposed) {
          renderer?.destroy();
          return;
        }
        if (!renderer) {
          initWebGl();
          return;
        }
        gpuRenderer = renderer;
        cv.setAttribute('data-wfx-gpu', 'webgpu');
        const onResizeGpu = () => {
          const { w, h } = computeCanvasSize();
          renderer.resize(w, h);
        };
        resizeRef.current = onResizeGpu;
        onResizeGpu();
        window.addEventListener('resize', onResizeGpu);
        glCleanup = () => window.removeEventListener('resize', onResizeGpu);

        if (reduce) {
          renderer.render(buildUniformFrame(1.5, 0.016));
          return;
        }
        const loopGpu = (now: number) => {
          if (disposed) return;
          raf = requestAnimationFrame(loopGpu);
          const gov = perfGovernorRef.current;
          const targetFps = Math.max(60, gov ? gov.getEffectiveTargetFps('webgl') : perfProfileRef.current.webglFps || 60);
          const displayHz = gov ? gov.getDisplayHz() : targetFps;
          if (document.hidden || !shouldRunRafFrame(now, last, targetFps, displayHz)) return;
          const dt = Math.min(now - last, 50);
          last = now;
          t += dt * 0.001;
          renderer.render(buildUniformFrame(t, dt * 0.001));
        };
        raf = requestAnimationFrame(loopGpu);
      });
    } else {
      initWebGl();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeRef.current = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      glCleanup?.();
      gpuRenderer?.destroy();
    };
  }, [shaderKind, gpuFallbackNonce]);

  if (shaderKind === 'none') return null;

  return <canvas key={gpuFallbackNonce} ref={canvasRef} aria-hidden="true" className="wfx-webgl-canvas" />;
}
