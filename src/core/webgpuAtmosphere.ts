// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Self-contained WebGPU (WGSL) 4K volumetric atmospheric shader renderer.
 * Zero external @webgpu/types dependency; fails softly to null on unsupported
 * browsers or devices so WebGL2/WebGL1 or Canvas2D can take over seamlessly.
 */

export type WebGpuShaderKind = 'drops' | 'mist' | 'solar' | 'frostglass' | 'humid' | 'vortex';

export interface WebGpuUniformFrame {
  timeSec: number;
  width: number;
  height: number;
  power: number;
  dark: number;
  icy: number;
  storm: number;
  kind: number;
  heat: number;
  humidity: number;
  mie: number;
  sunX: number;
  sunY: number;
  sunElev: number;
  windX: number;
  windY: number;
  shimmer: number;
  rainbow: number;
  halo: number;
  aurora: number;
  lightPillar: number;
  aerosolKind: number;
  visAlpha: number;
  mouseX: number;
  mouseY: number;
  mousePower: number;
  quality: number;
  gravityX: number;
  gravityY: number;
  mieG: number;
}

export interface WebGpuAtmosphereRenderer {
  readonly backend: 'webgpu';
  resize(width: number, height: number): void;
  render(frame: WebGpuUniformFrame): void;
  destroy(): void;
}

interface GpuLikeBuffer {
  destroy(): void;
}
interface GpuLikeDevice {
  createShaderModule(desc: { code: string }): unknown;
  createBindGroupLayout(desc: unknown): unknown;
  createPipelineLayout(desc: unknown): unknown;
  createRenderPipeline(desc: unknown): unknown;
  createBuffer(desc: { size: number; usage: number }): GpuLikeBuffer;
  createBindGroup(desc: unknown): unknown;
  createCommandEncoder(): {
    beginRenderPass(desc: unknown): {
      setPipeline(p: unknown): void;
      setBindGroup(i: number, bg: unknown): void;
      draw(vertexCount: number): void;
      end(): void;
    };
    finish(): unknown;
  };
  queue: {
    writeBuffer(buf: GpuLikeBuffer, offset: number, data: BufferSource): void;
    submit(cmds: unknown[]): void;
  };
  destroy?(): void;
}
interface GpuLikeContext {
  configure(desc: { device: GpuLikeDevice; format: string; alphaMode: string }): void;
  getCurrentTexture(): { createView(): unknown };
}

const WGSL_SHARED = /* wgsl */ `
struct Uniforms {
  res: vec2<f32>,
  sun_pos: vec2<f32>,
  wind_vec: vec2<f32>,
  mouse: vec2<f32>,
  gravity: vec2<f32>,
  time: f32,
  power: f32,
  dark: f32,
  icy: f32,
  storm: f32,
  kind: f32,
  heat: f32,
  humidity: f32,
  mie: f32,
  sun_elev: f32,
  shimmer: f32,
  rainbow: f32,
  halo: f32,
  aurora: f32,
  light_pillar: f32,
  aerosol_kind: f32,
  vis_alpha: f32,
  mouse_power: f32,
  quality: f32,
  mie_g: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VsOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let xy = p[idx];
  var out: VsOut;
  out.pos = vec4<f32>(xy, 0.0, 1.0);
  // Flip Y so uv.y = 0 at bottom, 1 at top (matching GLSL gl_FragCoord convention)
  out.uv = vec2<f32>(xy.x * 0.5 + 0.5, xy.y * 0.5 + 0.5);
  return out;
}

fn hash21(p_in: vec2<f32>) -> f32 {
  var p = fract(p_in * vec2<f32>(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

fn hash22(p: vec2<f32>) -> vec2<f32> {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

fn noise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), f.x),
    mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), f.x),
    f.y
  );
}

fn fbm3(p_in: vec2<f32>) -> f32 {
  var p = p_in;
  var v = 0.0;
  var a = 0.5;
  for (var i = 0; i < 3; i = i + 1) {
    v += a * noise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

fn fbm4(p_in: vec2<f32>) -> f32 {
  var p = p_in;
  var v = 0.0;
  var a = 0.5;
  for (var i = 0; i < 4; i = i + 1) {
    v += a * noise(p);
    p *= 2.04;
    a *= 0.5;
  }
  return v;
}

fn hg_phase(cos_theta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let denom = max(0.08, 1.0 + g2 - 2.0 * g * cos_theta);
  return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
}

fn spectrum_col(t_in: f32) -> vec3<f32> {
  let t = clamp(t_in, 0.0, 1.0);
  let r = smoothstep(0.45, 0.85, t) + (1.0 - smoothstep(0.0, 0.25, t)) * 0.4;
  let g = sin(t * 3.14159);
  let b = 1.0 - smoothstep(0.25, 0.72, t);
  return clamp(vec3<f32>(r, g, b), vec3<f32>(0.0), vec3<f32>(1.0));
}
`;

function fragmentForKind(kind: WebGpuShaderKind): string {
  switch (kind) {
    case 'drops':
      return /* wgsl */ `
fn drop_layer(uv: vec2<f32>, scale: f32, speed: f32, t: f32, skew: f32) -> vec3<f32> {
  let skewed = vec2<f32>(uv.x - uv.y * skew * 0.25, uv.y);
  var st = skewed * vec2<f32>(scale, scale * 0.42);
  let col_shift = hash21(vec2<f32>(floor(st.x), 7.0));
  st.y += t * speed + col_shift * 5.0;
  let id = floor(st);
  let gv = fract(st) - 0.5;
  let n = hash22(id);
  let drop_active = step(n.x, mix(0.28, 0.76, u.power));
  let raw_phase = fract(t * (0.22 + n.y * 0.42) + n.x * 6.28);
  let stick_slip = smoothstep(0.0, 0.35, raw_phase) * 0.22 + smoothstep(0.35, 1.0, raw_phase) * 0.78;
  let px = (n.x - 0.5) * 0.42 + sin(st.y * 0.45 + n.y * 6.28) * 0.09;
  let py = (0.5 - stick_slip) * 0.52;
  let d = vec2<f32>(gv.x - px, (gv.y - py) * 1.48);
  let rad = mix(0.09, 0.21, n.y);
  let dist = length(d);
  let mask = smoothstep(rad, rad * 0.32, dist) * drop_active;
  let trail_y = smoothstep(0.36, -0.02, gv.y - py) * smoothstep(-0.08, 0.04, gv.y - py);
  let trail_x = smoothstep(rad * 0.65, rad * 0.14, abs(gv.x - px));
  let trail = trail_y * trail_x * 0.48 * drop_active;
  var norm = vec2<f32>(0.0, 0.0);
  if (dist < rad) {
    norm = (d / max(0.001, rad)) * drop_active;
  }
  return vec3<f32>(norm, clamp(mask + trail, 0.0, 1.0));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let uv_asp = in.uv * asp;
  let g_down = select(vec2<f32>(0.0, 1.0), normalize(u.gravity), length(u.gravity) > 0.01);
  let flow_uv = vec2<f32>(uv_asp.x * g_down.y - uv_asp.y * g_down.x, uv_asp.x * g_down.x + uv_asp.y * g_down.y);
  let w_skew = clamp(dot(u.wind_vec, vec2<f32>(g_down.y, -g_down.x)), -1.4, 1.4);
  let t = u.time * mix(0.55, 1.05, clamp(u.power, 0.0, 1.2));

  let l1 = drop_layer(flow_uv, 10.0, 0.9, t, w_skew);
  let l2 = drop_layer(flow_uv + vec2<f32>(0.37, 0.11), 17.5, 0.62, t, w_skew);
  let norm = l1.xy * 0.72 + l2.xy * 0.5;
  let combined = clamp(l1.z * 0.8 + l2.z * 0.56, 0.0, 1.0);

  let wipe_dist = length((in.uv - vec2<f32>(u.mouse.x, u.mouse.y)) * asp);
  let wipe_mask = mix(1.0, smoothstep(0.06, 0.24, wipe_dist), clamp(u.mouse_power, 0.0, 1.0) * 0.92);
  let spec = pow(clamp(dot(normalize(vec3<f32>(-norm.x, -norm.y, 0.75)), normalize(vec3<f32>(-0.5, 0.72, 0.65))), 0.0, 1.0), 8.0) * combined;

  let base_tint = select(vec3<f32>(0.68, 0.86, 0.98), vec3<f32>(0.84, 0.95, 1.0), u.icy > 0.5);
  let col = mix(base_tint, vec3<f32>(0.97, 0.99, 1.0), clamp(spec * 1.4, 0.0, 1.0));
  var a = clamp((combined * (0.06 + u.power * 0.14) + spec * 0.28) * wipe_mask, 0.0, 0.42);
  if (u.storm > 0.5) {
    a = min(0.50, a + combined * 0.05 * wipe_mask);
  }
  return vec4<f32>(col * a, a);
}`;

    case 'mist':
      return /* wgsl */ `
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let p = in.uv * asp;
  let t = u.time * 0.036;
  let adv = u.wind_vec * t * 1.15;

  let q = vec2<f32>(
    fbm3(p * 1.35 - adv * 0.45 + vec2<f32>(t * 0.35, 0.0)),
    fbm3(p * 1.35 - adv * 0.45 + vec2<f32>(3.1, -t * 0.22))
  );
  let n = fbm4(p * 1.85 + q * 0.85 - adv * 0.78 + vec2<f32>(t * 0.14, t * 0.09));
  let fine = fbm3(p * 2.85 - adv * 1.05);
  let mist = smoothstep(0.24 - u.power * 0.08, 0.85, n * 0.74 + fine * 0.26);

  let fog_col = select(vec3<f32>(0.92, 0.96, 0.98), vec3<f32>(0.76, 0.84, 0.91), u.dark > 0.5);
  let rime_col = vec3<f32>(0.84, 0.94, 1.0);
  let haze_col = vec3<f32>(0.89, 0.68, 0.36);
  let smoke_col = vec3<f32>(0.74, 0.36, 0.16);
  let dust_col = vec3<f32>(0.82, 0.64, 0.38);
  let cloud_col = select(vec3<f32>(0.45, 0.53, 0.60), vec3<f32>(0.18, 0.24, 0.31), u.dark > 0.5);

  let g_m = select(vec2<f32>(0.0, 1.0), normalize(u.gravity), length(u.gravity) > 0.01);
  let up_proj = clamp(dot(in.uv - 0.5, vec2<f32>(-g_m.x, g_m.y)) + 0.5, 0.0, 1.0);

  var col = fog_col;
  var base_a = 0.0;
  if (u.aerosol_kind > 1.5 && u.aerosol_kind < 2.5) {
    col = smoke_col;
    base_a = mist * mix(0.65, 1.0, smoothstep(0.12, 0.88, up_proj)) * max(0.08 + u.power * 0.22, u.vis_alpha * 0.55);
  } else if (u.aerosol_kind >= 2.5) {
    col = dust_col;
    base_a = mist * mix(1.0, 0.42, smoothstep(0.0, 0.82, up_proj)) * max(0.08 + u.power * 0.22, u.vis_alpha * 0.55);
  } else if (u.kind < 0.5) {
    col = fog_col;
    base_a = mist * mix(0.45, 1.0, smoothstep(0.72, 0.05, up_proj)) * max(0.05 + u.power * 0.28, u.vis_alpha * 0.62);
  } else if (u.kind < 1.5) {
    let glint = smoothstep(0.84, 0.97, fine) * mist;
    col = mix(rime_col, vec3<f32>(1.0), glint);
    base_a = mist * (0.05 + u.power * 0.26) + glint * (0.04 + u.power * 0.12);
  } else if (u.kind < 2.5) {
    col = haze_col;
    base_a = mist * (0.04 + u.power * 0.22);
  } else {
    col = cloud_col;
    base_a = mist * smoothstep(0.32, 1.0, up_proj) * (0.06 + u.power * 0.25);
  }

  let dither = (hash21(in.pos.xy) - 0.5) / 255.0;
  let out_a = clamp(base_a + dither, 0.0, 0.52);
  return vec4<f32>(col * out_a, out_a);
}`;

    case 'frostglass':
      return /* wgsl */ `
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let centered = (in.uv - 0.5) * 2.0;
  let rim_dist = max(abs(centered.x) * 0.92, abs(centered.y));
  let n = fbm3(in.uv * asp * 7.5 + vec2<f32>(u.time * 0.015, -u.time * 0.01));
  let fine = fbm3(in.uv * asp * 20.0);
  let crystal = smoothstep(0.45, 0.85, n * 0.65 + fine * 0.35);
  let rim_band = smoothstep(0.68 - u.power * 0.18, 1.04, rim_dist + (n - 0.5) * 0.28);
  let wipe_dist = length((in.uv - u.mouse) * asp);
  let wipe_mask = mix(1.0, smoothstep(0.08, 0.24, wipe_dist), clamp(u.mouse_power, 0.0, 1.0) * 0.92);
  let glint = smoothstep(0.76, 0.96, fine) * rim_band;
  let col = mix(vec3<f32>(0.76, 0.91, 1.0), vec3<f32>(0.95, 0.98, 1.0), glint + (1.0 - u.dark) * 0.25);
  let a = clamp((rim_band * crystal * (0.03 + u.power * 0.22) + glint * (0.03 + u.power * 0.09)) * wipe_mask, 0.0, 0.34);
  return vec4<f32>(col * a, a);
}`;

    case 'humid':
      return /* wgsl */ `
fn cell_beads(uv_asp: vec2<f32>, scale: f32, thresh: f32) -> vec3<f32> {
  let st = uv_asp * scale;
  let id = floor(st);
  let gv = fract(st) - 0.5;
  let rn = hash22(id);
  let bead_active = step(rn.x, thresh);
  let d = gv - (rn - 0.5) * 0.48;
  let r = mix(0.08, 0.24, rn.y);
  let dist = length(d);
  let mask = smoothstep(r, r * 0.34, dist) * bead_active;
  var norm = vec2<f32>(0.0, 0.0);
  if (dist < r) {
    norm = (d / max(0.001, r)) * bead_active;
  }
  return vec3<f32>(norm * mask, mask);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = in.uv * vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let rim_dist = length((in.uv - 0.5) * vec2<f32>(1.08, 1.24));
  let n = fbm3(asp * 3.1 + vec2<f32>(u.time * 0.02, -u.time * 0.012));
  let breath = smoothstep(0.42 - u.humidity * 0.16, 1.04, rim_dist + (n - 0.5) * 0.24);
  let coarse = cell_beads(asp, 18.0, 0.24 + u.humidity * 0.52);
  let fine = cell_beads(asp + vec2<f32>(0.41, 0.19), 34.0, 0.35 + u.humidity * 0.55);
  let wipe_dist = length((in.uv - u.mouse) * vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0));
  let wipe_mask = mix(1.0, smoothstep(0.06, 0.23, wipe_dist), clamp(u.mouse_power, 0.0, 1.0) * 0.92);
  let norm = coarse.xy + fine.xy * 0.65;
  let drop_mask = clamp((coarse.z * 0.72 + fine.z * 0.45) * breath * wipe_mask, 0.0, 1.0);
  let spec = pow(clamp(dot(normalize(vec3<f32>(-norm.x, -norm.y, 0.72)), normalize(vec3<f32>(-0.5, 0.76, 0.62))), 0.0, 1.0), 7.0) * drop_mask;
  let film_a = breath * (0.03 + u.humidity * 0.14) * wipe_mask;
  let mie_veil = n * (0.04 + u.mie * 0.14) * mix(0.45, 1.0, breath) * wipe_mask;
  let a = clamp(film_a + drop_mask * (0.06 + u.humidity * 0.20) + spec * 0.22 + mie_veil, 0.0, 0.42);
  let vapor_col = select(vec3<f32>(0.88, 0.95, 0.99), vec3<f32>(0.68, 0.83, 0.93), u.dark > 0.5);
  let drop_col = mix(vapor_col, vec3<f32>(0.95, 0.99, 1.0), clamp(spec * 1.4, 0.0, 1.0));
  return vec4<f32>(drop_col * a, a);
}`;

    case 'solar':
      return /* wgsl */ `
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let src = clamp(u.sun_pos, vec2<f32>(0.08, 0.10), vec2<f32>(0.92, 0.96));
  let d = (in.uv - src) * asp;
  let dist = max(0.0001, length(d));
  let ray_dir = d / dist;
  let day_mask = smoothstep(-3.0, 6.0, u.sun_elev);
  let low_sun = 1.0 - smoothstep(4.0, 32.0, max(0.0, u.sun_elev));

  let cos_th = clamp(1.0 - dist * 1.35, -1.0, 1.0);
  let hg = hg_phase(cos_th, clamp(u.mie_g, 0.45, 0.88)) * 0.35;
  let core_glow = exp(-dist * 5.2);
  let mie_bloom = mix(exp(-dist * 1.48), hg, 0.45);
  let upper_wash = smoothstep(0.28, 1.02, in.uv.y) * exp(-abs(in.uv.x - src.x) * 1.85);

  let down_g = select(vec2<f32>(0.0, -1.0), normalize(vec2<f32>(u.gravity.x * 0.45, -max(0.35, abs(u.gravity.y)))), length(u.gravity) > 0.01);
  let down_mask = smoothstep(-0.18, 0.42, dot(ray_dir, down_g));
  let shaft_m = fbm3(vec2<f32>(ray_dir.x * 3.8 + u.time * 0.015, ray_dir.x * 1.4 - u.time * 0.009));
  let shafts = pow(clamp(shaft_m, 0.0, 1.0), 2.15) * exp(-dist * 1.65) * down_mask;

  let shim_w = max(u.heat, u.shimmer);
  let mirage = shim_w * (0.5 + 0.5 * sin(in.uv.y * 16.0 - u.time * 1.15 + noise(in.uv * 5.0 - vec2<f32>(0.0, u.time * 0.28)) * 2.1))
    * smoothstep(0.42, 0.0, in.uv.y) * 0.065 * max(0.35, u.power);

  let warm_col = mix(vec3<f32>(1.0, 0.88, 0.62), vec3<f32>(1.0, 0.54, 0.24), max(u.heat * 0.65, low_sun * 0.58));
  let core_col = vec3<f32>(1.0, 0.96, 0.84);
  let sol_e = (core_glow * 0.42 + mie_bloom * 0.34 + upper_wash * 0.16 + shafts * 0.34) * day_mask;
  var a = clamp(sol_e * (0.045 + u.power * 0.11) + mirage * 0.9, 0.0, 0.28);
  var premul = mix(warm_col, core_col, clamp(core_glow * 0.85, 0.0, 1.0)) * a;

  if (u.rainbow > 0.04) {
    let anti = vec2<f32>(1.0 - src.x, max(0.10, 0.34 - (src.y - 0.5) * 0.25));
    let r_dist = length((in.uv - anti) * asp);
    let band1 = exp(-pow((r_dist - 0.56) / 0.05, 2.0));
    let band2 = exp(-pow((r_dist - 0.70) / 0.038, 2.0)) * 0.42;
    let r_col = spectrum_col((r_dist - 0.50) / 0.12) * band1 + spectrum_col(1.0 - (r_dist - 0.66) / 0.08) * band2;
    let ra = clamp((band1 + band2) * smoothstep(0.08, 0.32, in.uv.y) * u.rainbow * 0.26, 0.0, 0.26);
    premul += r_col * ra;
    a = clamp(a + ra, 0.0, 0.36);
  }

  if (u.halo > 0.04) {
    let ring22 = exp(-pow((dist - 0.34) / 0.026, 2.0));
    let pl = exp(-pow(length((in.uv - (src + vec2<f32>(-0.34 / asp.x, 0.0))) * asp) / 0.055, 2.0));
    let pr = exp(-pow(length((in.uv - (src + vec2<f32>(0.34 / asp.x, 0.0))) * asp) / 0.055, 2.0));
    let h_col = mix(vec3<f32>(1.0, 0.85, 0.68), vec3<f32>(0.84, 0.94, 1.0), clamp((dist - 0.31) / 0.06, 0.0, 1.0));
    let ha = clamp((ring22 * 0.22 + (pl + pr) * 0.26) * u.halo, 0.0, 0.28);
    premul += h_col * ha;
    a = clamp(a + ha, 0.0, 0.36);
  }

  if (u.light_pillar > 0.04) {
    let p_col1 = exp(-abs(in.uv.x - 0.24) * 32.0) * smoothstep(0.05, 0.65, in.uv.y);
    let p_col2 = exp(-abs(in.uv.x - 0.52) * 26.0) * smoothstep(0.02, 0.72, in.uv.y);
    let p_col3 = exp(-abs(in.uv.x - 0.79) * 30.0) * smoothstep(0.08, 0.68, in.uv.y);
    let pil = clamp((p_col1 * 0.7 + p_col2 + p_col3 * 0.8) * u.light_pillar * 0.28, 0.0, 0.28);
    premul += vec3<f32>(0.78, 0.92, 1.0) * pil;
    a = clamp(a + pil, 0.0, 0.40);
  }

  if (u.aurora > 0.04) {
    let wave = sin(in.uv.x * 6.2 + u.time * 0.28 + noise(vec2<f32>(in.uv.x * 3.2, u.time * 0.15)) * 3.0);
    let curtain = smoothstep(0.46, 0.96, in.uv.y + wave * 0.08) *
      smoothstep(1.02, 0.72, in.uv.y) *
      (0.55 + 0.45 * noise(vec2<f32>(in.uv.x * 9.0 - u.time * 0.22, in.uv.y * 2.4)));
    let aur_col = mix(vec3<f32>(0.18, 0.92, 0.56), vec3<f32>(0.58, 0.36, 0.95), clamp((in.uv.y - 0.52) * 2.2, 0.0, 1.0));
    let aua = clamp(curtain * u.aurora * 0.34, 0.0, 0.34);
    premul += aur_col * aua;
    a = clamp(a + aua, 0.0, 0.40);
  }

  return vec4<f32>(premul, a);
}`;

    case 'vortex':
      return /* wgsl */ `
@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let asp = vec2<f32>(u.res.x / max(1.0, u.res.y), 1.0);
  let p = in.uv * asp;
  let k = u.kind;
  let t = u.time * 0.18;
  var col = vec3<f32>(0.18, 0.26, 0.22);
  var out_a = 0.0;

  if (k < 0.5) {
    // Supercell Tornado: eerie emerald hail vault + swaying Rankine rope/wedge condensation funnel
    let center_x = 0.5 + sin(u.time * 0.22) * 0.16 + noise(vec2<f32>(in.uv.y * 2.4 - u.time * 0.65, 1.3)) * 0.08 * (1.0 - in.uv.y);
    let funnel_w = mix(0.025, 0.18, pow(in.uv.y, 1.65)) * (0.75 + u.power * 0.35);
    let dx = abs(in.uv.x - center_x);
    let swirl = fbm4(vec2<f32>((in.uv.x - center_x) * 14.0 + sin(in.uv.y * 12.0 - u.time * 4.2), in.uv.y * 8.0 - u.time * 2.4));
    let funnel = smoothstep(funnel_w * 1.45, funnel_w * 0.22, dx + (swirl - 0.5) * 0.045);
    let green_vault = fbm3(p * 1.7 + vec2<f32>(t * 0.9, t * 0.2)) * smoothstep(0.25, 1.0, in.uv.y);
    col = mix(vec3<f32>(0.14, 0.34, 0.24), vec3<f32>(0.42, 0.48, 0.52), funnel);
    out_a = clamp(green_vault * (0.12 + u.power * 0.18) + funnel * (0.18 + u.power * 0.22), 0.0, 0.48);
  } else if (k < 1.5) {
    // Tropical Cyclone / Hurricane: deep oceanic slate eye-wall + spiral convective feeder bands
    let center = vec2<f32>(0.5, 0.54) * asp;
    let d = p - center;
    let r = max(0.02, length(d));
    let ang = atan2(d.y, d.x);
    let spiral = fbm4(vec2<f32>(log(r + 0.08) * 3.2 - u.time * 0.45, ang * 2.0 + r * 4.5 - u.time * 0.85));
    let eye_wall = smoothstep(0.09, 0.28, r);
    col = mix(vec3<f32>(0.12, 0.20, 0.28), vec3<f32>(0.56, 0.72, 0.82), spiral * 0.65);
    out_a = clamp(spiral * eye_wall * (0.16 + u.power * 0.26), 0.0, 0.48);
  } else if (k < 2.5) {
    // Advancing Haboob / Sandstorm wall: Bagnold ochre mineral cloud thicker near lower horizon
    let wave = fbm4(p * 1.9 - vec2<f32>(u.wind_vec.x * u.time * 0.14, u.time * 0.05));
    let wall = smoothstep(0.95, 0.08, in.uv.y + (wave - 0.5) * 0.32);
    col = mix(vec3<f32>(0.76, 0.48, 0.20), vec3<f32>(0.90, 0.70, 0.38), wave);
    out_a = clamp(wall * (0.28 + wave * 0.72) * (0.14 + u.power * 0.28), 0.0, 0.48);
  } else if (k < 3.5) {
    // Wildfire pyroconvective glow + smoke veil
    let smoke = fbm4(p * 1.7 + vec2<f32>(t * 0.4, -t * 0.65));
    let crown_glow = exp(-in.uv.y * 2.4) * (0.45 + 0.55 * fbm3(vec2<f32>(in.uv.x * 5.0 - u.time * 0.35, u.time * 0.2)));
    col = mix(vec3<f32>(0.36, 0.18, 0.12), vec3<f32>(0.96, 0.42, 0.10), clamp(crown_glow * 1.3, 0.0, 1.0));
    out_a = clamp((smoke * 0.22 + crown_glow * 0.28) * (0.45 + u.power * 0.45), 0.0, 0.48);
  } else if (k < 4.5) {
    // Volcanic Ash / Tephra anvil umbrella
    let ash = fbm4(p * 2.1 - vec2<f32>(u.time * 0.05, -u.time * 0.09));
    let umbrella = smoothstep(0.18, 0.96, in.uv.y + (ash - 0.5) * 0.22);
    col = mix(vec3<f32>(0.18, 0.19, 0.22), vec3<f32>(0.42, 0.38, 0.36), ash * 0.5);
    out_a = clamp((0.25 + ash * 0.75) * mix(0.45, 1.0, umbrella) * (0.14 + u.power * 0.26), 0.0, 0.50);
  } else {
    // Severe Blizzard horizontal whiteout wind shear curtains
    let streak = fbm4(vec2<f32>(p.x * 1.2 - u.time * 0.65, p.y * 6.5 - u.time * 0.22));
    col = vec3<f32>(0.90, 0.96, 1.0);
    out_a = clamp(smoothstep(0.28, 0.88, streak) * (0.14 + u.power * 0.26), 0.0, 0.46);
  }

  let dither = (hash21(in.pos.xy) - 0.5) / 255.0;
  out_a = clamp(out_a + dither, 0.0, 0.52);
  return vec4<f32>(col * out_a, out_a);
}`;
  }
}

export async function createWebGpuAtmosphereRenderer(
  canvas: HTMLCanvasElement,
  kind: WebGpuShaderKind,
  onLost?: () => void,
): Promise<WebGpuAtmosphereRenderer | null> {
  if (typeof navigator === 'undefined') return null;
  const gpu = (navigator as unknown as {
    gpu?: {
      requestAdapter(opts?: { powerPreference?: string }): Promise<{
        requestDevice(): Promise<GpuLikeDevice>;
      } | null>;
      getPreferredCanvasFormat?(): string;
    };
  }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') return null;

  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const ctx = canvas.getContext('webgpu') as unknown as GpuLikeContext | null;
    if (!ctx) return null;

    const format = typeof gpu.getPreferredCanvasFormat === 'function' ? gpu.getPreferredCanvasFormat() : 'bgra8unorm';
    ctx.configure({ device, format, alphaMode: 'premultiplied' });

    const module = device.createShaderModule({ code: `${WGSL_SHARED}\n${fragmentForKind(kind)}` }) as {
      getCompilationInfo?: () => Promise<{ messages: Array<{ type: string }> }>;
    };
    if (typeof module.getCompilationInfo === 'function') {
      const info = await module.getCompilationInfo();
      if (info.messages.some((m) => m.type === 'error')) {
        device.destroy?.();
        return null;
      }
    }
    const bindLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: 0x2, // GPUShaderStage.FRAGMENT
          buffer: { type: 'uniform' },
        },
      ],
    });
    const pipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [bindLayout] }),
      vertex: { module, entryPoint: 'vs_main' },
      fragment: {
        module,
        entryPoint: 'fs_main',
        targets: [
          {
            format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
    });

    // Uniform struct has 30 f32 fields -> 128-byte aligned uniform buffer (32 floats)
    const uniformData = new Float32Array(32);
    const uniformBuffer = device.createBuffer({
      size: 128,
      usage: 0x40 | 0x08, // UNIFORM | COPY_DST
    });
    const bindGroup = device.createBindGroup({
      layout: bindLayout,
      entries: [{ binding: 0, resource: { buffer: uniformBuffer } }],
    });

    const lostPromise = (device as unknown as { lost?: Promise<unknown> }).lost;
    if (lostPromise && typeof lostPromise.then === 'function') {
      void lostPromise.then(() => {
        onLost?.();
      });
    }

    return {
      backend: 'webgpu',
      resize(width: number, height: number) {
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
      },
      render(f: WebGpuUniformFrame) {
        uniformData[0] = f.width;
        uniformData[1] = f.height;
        uniformData[2] = f.sunX;
        uniformData[3] = f.sunY;
        uniformData[4] = f.windX;
        uniformData[5] = f.windY;
        uniformData[6] = f.mouseX;
        uniformData[7] = f.mouseY;
        uniformData[8] = f.gravityX;
        uniformData[9] = f.gravityY;
        uniformData[10] = f.timeSec;
        uniformData[11] = f.power;
        uniformData[12] = f.dark;
        uniformData[13] = f.icy;
        uniformData[14] = f.storm;
        uniformData[15] = f.kind;
        uniformData[16] = f.heat;
        uniformData[17] = f.humidity;
        uniformData[18] = f.mie;
        uniformData[19] = f.sunElev;
        uniformData[20] = f.shimmer;
        uniformData[21] = f.rainbow;
        uniformData[22] = f.halo;
        uniformData[23] = f.aurora;
        uniformData[24] = f.lightPillar;
        uniformData[25] = f.aerosolKind;
        uniformData[26] = f.visAlpha;
        uniformData[27] = f.mousePower;
        uniformData[28] = f.quality;
        uniformData[29] = f.mieG;

        device.queue.writeBuffer(uniformBuffer, 0, uniformData);
        const view = ctx.getCurrentTexture().createView();
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      destroy() {
        try {
          uniformBuffer.destroy();
          device.destroy?.();
        } catch {
          /* ignore */
        }
      },
    };
  } catch {
    return null;
  }
}
