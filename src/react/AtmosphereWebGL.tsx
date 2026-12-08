import { useEffect, useRef } from 'react';
import { useAtmosphere } from './AtmosphereContext';
import { useIsDark } from './useIsDark';
import type { WeatherCondition } from '../core/weatherCatalog';

type ShaderKind = 'drops' | 'mist' | 'solar' | 'frostglass' | 'humid' | 'none';

function resolveShaderKind(
  condition: WeatherCondition,
  frostLevel: number,
  isDay: boolean,
  condensationIndex: number,
): ShaderKind {
  switch (condition) {
    case 'rain':
    case 'freezing_rain':
    case 'storm':
    case 'hail':
      return 'drops';
    case 'fog':
    case 'freezing_fog':
    case 'haze':
    case 'cloudy':
      if ((condition === 'cloudy' || condition === 'haze') && condensationIndex >= 0.42 && frostLevel === 0) {
        return 'humid';
      }
      return 'mist';
    case 'frost':
    case 'snow':
      return frostLevel >= 0.45 ? 'frostglass' : 'none';
    case 'heat':
      return condensationIndex >= 0.35 ? 'humid' : 'solar';
    case 'clear':
    case 'wind':
      if (frostLevel === 0 && condensationIndex >= 0.18) return 'humid';
      return condition === 'clear' && isDay ? 'solar' : 'none';
    default:
      return 'none';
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
uniform vec2 u_mouse;
uniform float u_mouse_power;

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

vec3 dropLayer(vec2 uv, float scale, float speed, float t) {
  vec2 st = uv * vec2(scale, scale * 0.42);
  float colShift = hash21(vec2(floor(st.x), 7.0));
  st.y += t * speed + colShift * 5.0;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;

  vec2 n = hash22(id);
  float activeCell = step(n.x, mix(0.28, 0.72, u_power));

  float cy = fract(t * (0.25 + n.y * 0.45) + n.x * 6.28);
  float wiggle = sin(st.y * 1.4 + sin(st.y * 0.5) * 2.0 + n.y * 6.28) * 0.12;
  vec2 dropPos = vec2((n.x - 0.5) * 0.48 + wiggle, (cy - 0.5) * 0.62);

  vec2 d = gv - dropPos;
  d.x *= 1.35;
  float r = mix(0.11, 0.19, n.y);
  float dist = length(d);
  float mask = smoothstep(r, r * 0.42, dist) * activeCell;

  float trailX = abs(gv.x - dropPos.x);
  float trailMask = smoothstep(r * 0.48, 0.0, trailX) *
    smoothstep(dropPos.y - 0.05, dropPos.y + 0.35, gv.y) *
    smoothstep(0.55, 0.05, gv.y - dropPos.y);
  float trailBeads = smoothstep(0.3, 0.85, sin(gv.y * 28.0 + n.y * 12.0));
  float trail = trailMask * (0.26 + 0.42 * trailBeads) * activeCell;

  vec2 normal = dist < r ? (d / max(0.001, r)) * activeCell : vec2(0.0);
  return vec3(normal * mask, max(mask, trail * 0.65));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.y;
  float t = u_time;

  vec2 st0 = uv * mix(20.0, 28.0, u_power);
  vec2 id0 = floor(st0);
  vec2 gv0 = fract(st0) - 0.5;
  vec2 r0 = hash22(id0);
  float bActive = step(r0.x, mix(0.28, 0.62, u_power));
  float bDist = length(gv0 - (r0 - 0.5) * 0.52);
  float bRad = mix(0.06, 0.13, r0.y);
  float bead = smoothstep(bRad, bRad * 0.32, bDist) * bActive;
  vec2 bNorm = bDist < bRad ? ((gv0 - (r0 - 0.5) * 0.52) / max(0.001, bRad)) * bActive : vec2(0.0);

  vec3 l1 = dropLayer(uv, 7.5, mix(0.32, 0.72, u_power), t);
  vec3 l2 = dropLayer(uv + vec2(0.37, 0.11), 12.5, mix(0.22, 0.55, u_power), t * 1.15);

  vec2 norm = l1.xy + l2.xy * 0.75 + bNorm * 0.42;
  float wipeDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
  float wipeMask = mix(1.0, smoothstep(0.06, 0.20, wipeDist), clamp(u_mouse_power, 0.0, 1.0) * 0.88);
  float alphaMask = clamp((l1.z * 0.72 + l2.z * 0.52 + bead * 0.36) * wipeMask, 0.0, 1.0);

  float spec = pow(clamp(dot(normalize(vec3(-norm.x, -norm.y, 0.65)), normalize(vec3(-0.55, 0.75, 0.6))), 0.0, 1.0), 8.0) * alphaMask;
  float rim = smoothstep(0.35, 0.9, length(norm)) * alphaMask;

  vec3 icyCol = mix(vec3(0.76, 0.92, 1.0), vec3(0.88, 0.96, 1.0), u_icy);
  vec3 shadeCol = mix(vec3(0.08, 0.22, 0.34), vec3(0.03, 0.08, 0.14), u_dark);

  float anvil = u_storm * smoothstep(0.55, 1.0, gl_FragCoord.y / u_res.y) * (0.14 + 0.16 * u_power);
  vec3 anvilCol = vec3(0.04, 0.07, 0.11) * anvil;
  float edgeCond = smoothstep(0.38, 1.0, length((gl_FragCoord.xy / u_res.xy - 0.5) * vec2(1.15, 1.35))) * wipeMask * 0.08 * (0.25 + u_power);
  vec3 dropCol = mix(shadeCol, icyCol, clamp(spec * 1.35 + rim * 0.45, 0.0, 1.0));
  float dropA = clamp(alphaMask * (0.06 + 0.24 * u_power) + spec * (0.12 + 0.24 * u_power) + edgeCond, 0.0, 0.52);
  vec3 premul = dropCol * dropA + anvilCol;
  float outA = clamp(dropA + anvil * (1.0 - dropA), 0.0, 0.55);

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
  for (int i = 0; i < 4; i++) {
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
uniform vec2 u_mouse;
uniform float u_mouse_power;

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.02; a*=0.5; } return v; }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 p = vec2(uv.x * (u_res.x / max(1.0, u_res.y)), uv.y);
  float t = u_time * 0.045;

  vec2 q = vec2(fbm(p * 1.7 + vec2(t, 0.0)), fbm(p * 1.7 + vec2(3.1, -t * 0.5)));
  float n = fbm(p * 2.3 + q * 1.3 + vec2(-t * 0.6, t * 0.25));
  float fine = fbm(p * 5.2 - vec2(t * 1.4, 0.0));
  float mist = smoothstep(0.24 - u_power * 0.08, 0.85, n * 0.72 + fine * 0.28);

  vec3 fogCol = u_dark > 0.5 ? vec3(0.76, 0.84, 0.91) : vec3(0.92, 0.96, 0.98);
  vec3 rimeCol = vec3(0.84, 0.94, 1.0);
  vec3 hazeCol = vec3(0.89, 0.68, 0.36);
  vec3 cloudCol = u_dark > 0.5 ? vec3(0.18, 0.24, 0.31) : vec3(0.45, 0.53, 0.60);

  vec3 col = fogCol;
  float mask = mist;
  float baseAlpha = 0.0;

  if (u_kind < 0.5) {
    float edgeWeight = mix(0.38, 1.0, smoothstep(0.72, 0.05, uv.y) * 0.58 + abs(uv.x - 0.5) * 0.85);
    col = fogCol;
    baseAlpha = mask * edgeWeight * (0.05 + u_power * 0.28);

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
    float topBand = smoothstep(0.32, 1.0, uv.y);
    col = cloudCol;
    baseAlpha = mask * topBand * (0.06 + u_power * 0.25);
  }

  float outA = clamp(baseAlpha, 0.0, 0.50);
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
  for (int i = 0; i < 4; i++) {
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

  // Two-scale Beysens dropwise condensation spectrum (coarse primary droplets + interstitial satellites)
  vec3 coarse = cellBeads(aspect, 18.0, 0.24 + u_humidity * 0.52);
  vec3 fine = cellBeads(aspect + vec2(0.41, 0.19), 34.0, 0.35 + u_humidity * 0.55);

  float wipeDist = length((gl_FragCoord.xy - u_mouse * u_res.xy) / max(1.0, u_res.y));
  float wipeMask = mix(1.0, smoothstep(0.06, 0.23, wipeDist), clamp(u_mouse_power, 0.0, 1.0) * 0.92);

  vec2 norm = coarse.xy + fine.xy * 0.65;
  float dropMask = clamp((coarse.z * 0.72 + fine.z * 0.45) * breathZone * wipeMask, 0.0, 1.0);
  float spec = pow(clamp(dot(normalize(vec3(-norm.x, -norm.y, 0.72)), normalize(vec3(-0.5, 0.76, 0.62))), 0.0, 1.0), 7.0) * dropMask;

  // Mie forward-scattering vapor veil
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

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }

void main() {
  vec2 uv = gl_FragCoord.xy / u_res.xy;
  vec2 src = vec2(0.88, 1.08);
  vec2 d = uv - src;
  float dist = length(d);
  float ang = atan(d.y, d.x);

  float rays = 0.5 + 0.5 * sin(ang * 18.0 + u_time * 0.35 + noise(vec2(ang * 4.0, u_time * 0.12)) * 2.5);
  float falloff = smoothstep(1.35, 0.05, dist);
  float beam = pow(rays, 2.0) * falloff;

  float mirage = u_heat * (0.5 + 0.5 * sin(uv.y * 45.0 - u_time * 3.2 + noise(uv * 10.0) * 3.0))
    * smoothstep(0.45, 0.0, uv.y) * 0.08 * u_power;

  vec3 col = mix(vec3(1.0, 0.90, 0.62), vec3(1.0, 0.58, 0.24), u_heat * 0.65);
  float a = clamp(beam * (0.02 + u_power * 0.09) + mirage * 0.9, 0.0, 0.28);
  gl_FragColor = vec4(col * a, a);
}
`;

export function AtmosphereWebGL() {
  const { enabled, condition, intensity, frost, humidity, weather, slot } = useAtmosphere();
  const isDark = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isDay = weather.available ? weather.isDay !== false : slot !== 'night' && slot !== 'pre-dawn' && slot !== 'dusk';
  const shaderKind = enabled
    ? resolveShaderKind(condition, frost.level, isDay, humidity.condensationIndex)
    : 'none';

  const intensityRef = useRef(intensity);
  const conditionRef = useRef(condition);
  const darkRef = useRef(isDark);
  const humidityCondRef = useRef(humidity.condensationIndex);
  const mieBloomRef = useRef(humidity.mieBloom);
  useEffect(() => {
    intensityRef.current = intensity;
    conditionRef.current = condition;
    darkRef.current = isDark;
    humidityCondRef.current = humidity.condensationIndex;
    mieBloomRef.current = humidity.mieBloom;
  }, [intensity, condition, isDark, humidity.condensationIndex, humidity.mieBloom]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || shaderKind === 'none') return;

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const gl = cv.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) return;

    const fragSrc =
      shaderKind === 'drops'
        ? DROPS_FRAG
        : shaderKind === 'mist'
          ? MIST_FRAG
          : shaderKind === 'frostglass'
            ? FROSTGLASS_FRAG
            : shaderKind === 'humid'
              ? HUMID_FRAG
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
      mouse: gl.getUniformLocation(prog, 'u_mouse'),
      mousePower: gl.getUniformLocation(prog, 'u_mouse_power'),
    };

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

    const scale = 0.55;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * scale;
      const w = Math.max(1, Math.floor((window.innerWidth || 1280) * dpr));
      const h = Math.max(1, Math.floor((window.innerHeight || 720) * dpr));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const renderFrame = (t: number) => {
      resize();
      const cond = conditionRef.current;
      const pNorm = 0.06 + Math.pow(Math.max(0, Math.min(1, intensityRef.current)), 1.05) * 1.19;
      const dark = darkRef.current ? 1 : 0;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(U.time, t);
      gl.uniform2f(U.res, cv.width, cv.height);
      gl.uniform1f(U.power, pNorm);
      if (U.dark) gl.uniform1f(U.dark, dark);
      if (U.icy) gl.uniform1f(U.icy, cond === 'freezing_rain' || cond === 'hail' ? 1.0 : 0.0);
      if (U.storm) gl.uniform1f(U.storm, cond === 'storm' || cond === 'hail' ? 1.0 : 0.0);
      if (U.kind) {
        const k = cond === 'fog' ? 0 : cond === 'freezing_fog' ? 1 : cond === 'haze' ? 2 : 3;
        gl.uniform1f(U.kind, k);
      }
      if (U.heat) gl.uniform1f(U.heat, cond === 'heat' ? 1.0 : 0.0);
      if (U.humidity) gl.uniform1f(U.humidity, humidityCondRef.current);
      if (U.mie) gl.uniform1f(U.mie, mieBloomRef.current);
      if (mouseState.power > 0.005) {
        const idleMs = performance.now() - mouseState.lastAt;
        if (idleMs > 90) mouseState.power = Math.max(0, mouseState.power - 0.032);
      }
      if (U.mouse) gl.uniform2f(U.mouse, mouseState.x, mouseState.y);
      if (U.mousePower) gl.uniform1f(U.mousePower, mouseState.power);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    if (reduce) {
      renderFrame(1.5);
      return () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerleave', onPointerLeave);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteBuffer(buf);
      };
    }

    let raf = 0;
    let last = performance.now();
    let t = 0;
    const minDelta = 1000 / 30;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < minDelta) return;
      const dt = Math.min(now - last, 50);
      last = now;
      t += dt * 0.001;
      renderFrame(t);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
    };
  }, [shaderKind]);

  if (shaderKind === 'none') return null;

  return <canvas ref={canvasRef} aria-hidden="true" className="wfx-webgl-canvas" />;
}
