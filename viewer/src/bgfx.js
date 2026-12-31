// Background effects from the adv_bg*.prefab files (tools/extract_bg_fx.py):
//
// Particle systems (dust motes, light rays, snow, rain): a Shuriken subset, enough
// for the story backgrounds: constant / random / curve values, cone-volume, cone
// and sphere emitters, rate-over-time emission with prewarm, start colour from a
// gradient, velocity, size, rotation and colour over lifetime; billboards with
// additive (Mobile/Particles/Additive) blending. The camera is orthographic along
// z, so z is dropped.
//
// Shader quads (flow-mapped water, a waving flag): Sprite/SpriteShader ported from
// its GLES3 variants; the material's keywords pick the code paths.
import * as PIXI from 'pixi.js';

const rand = (a, b) => a + Math.random() * (b - a);

// AnimationCurve: Hermite between keys [time, value, inSlope, outSlope]; a null (infinite) slope is a step
export function evalCurve(keys, t) {
  if (!keys?.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0, , o0] = keys[i], [t1, v1, i1] = keys[i + 1];
    if (t > t1) continue;
    if (o0 == null || i1 == null) return t < t1 ? v0 : v1;
    const dt = t1 - t0, s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o0 * dt + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * i1 * dt;
  }
  return keys[keys.length - 1][1];
}

// MinMaxCurve: 0 constant, 1 curve, 2 random between curves, 3 random between constants.
// `r` is the particle's random number for this property, `t` its normalised age.
export function minMax(c, t = 0, r = Math.random()) {
  if (!c) return 0;
  switch (c.minMaxState || 0) {
    case 1: return evalCurve(c.maxCurve, t) * c.scalar;
    case 2: return (evalCurve(c.minCurve, t) + r * (evalCurve(c.maxCurve, t) - evalCurve(c.minCurve, t))) * c.scalar;
    case 3: return c.minScalar + r * (c.scalar - c.minScalar);
    default: return c.scalar;
  }
}

// Gradient: up to 8 colour and alpha keys, times as 0..65535
function evalGradient(g, t) {
  const col = (k) => g[`key${k}`] || {};
  const time = (pre, k) => (k === 0 ? (g[`${pre}0`] || 0) : (g[`${pre}${k}`] ?? 65535)) / 65535;
  const lerpKeys = (n, pre, pick) => {
    let prev = 0;
    for (let k = 0; k < n; k++) {
      const tk = time(pre, k);
      if (t <= tk) {
        if (k === 0) return pick(col(0));
        const tp = time(pre, prev), f = tk > tp ? (t - tp) / (tk - tp) : 0;
        return pick(col(prev)) + f * (pick(col(k)) - pick(col(prev)));
      }
      prev = k;
    }
    return pick(col(n - 1));
  };
  const n = g.m_NumColorKeys || 2, na = g.m_NumAlphaKeys || 2;
  return [lerpKeys(n, 'ctime', c => c.r || 0), lerpKeys(n, 'ctime', c => c.g || 0),
          lerpKeys(n, 'ctime', c => c.b || 0), lerpKeys(na, 'atime', c => c.a || 0)];
}

// MinMaxGradient: 0 colour, 1 gradient, 2 random between colours, 3 random between gradients, 4 random colour from gradient
export function minMaxColor(c, t, r) {
  const rgba = o => [o.r || 0, o.g || 0, o.b || 0, o.a || 0];
  switch (c?.minMaxState || 0) {
    case 1: return evalGradient(c.maxGradient, t);
    case 2: return rgba(c.minColor).map((v, i) => v + r * (rgba(c.maxColor)[i] - v));
    case 3: { const a = evalGradient(c.minGradient, t), b = evalGradient(c.maxGradient, t); return a.map((v, i) => v + r * (b[i] - v)); }
    case 4: return evalGradient(c.maxGradient, r);
    default: return c ? rgba(c.maxColor) : [1, 1, 1, 1];
  }
}

// Unity Euler (degrees, applied z, x, then y) to a 3x3 rotation
function euler(e) {
  const [x, y, z] = [e.x || 0, e.y || 0, e.z || 0].map(d => d * Math.PI / 180);
  const rx = v => [v[0], v[1] * Math.cos(x) - v[2] * Math.sin(x), v[1] * Math.sin(x) + v[2] * Math.cos(x)];
  const ry = v => [v[0] * Math.cos(y) + v[2] * Math.sin(y), v[1], -v[0] * Math.sin(y) + v[2] * Math.cos(y)];
  const rz = v => [v[0] * Math.cos(z) - v[1] * Math.sin(z), v[0] * Math.sin(z) + v[1] * Math.cos(z), v[2]];
  return v => ry(rx(rz(v)));
}

// a spawn position and direction in the shape's space (cone axis +z)
function spawn(shape) {
  const type = shape.type || 0;
  const radius = shape.radius?.value ?? 1, angle = (shape.angle || 0) * Math.PI / 180;
  const disk = () => {
    const a = Math.random() * 2 * Math.PI * (shape.arc?.value ?? 360) / 360;
    const rr = radius * Math.sqrt(Math.random());          // radiusThickness 1: the whole disk
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  };
  if (type === 4 || type === 7 || type === 8 || type === 9) {          // cone: base disk, spread by angle
    const [bx, by] = disk();
    const k = radius ? Math.hypot(bx, by) / radius : 0, dirAng = k * angle, a = Math.atan2(by, bx);
    const dir = [Math.sin(dirAng) * Math.cos(a), Math.sin(dirAng) * Math.sin(a), Math.cos(dirAng)];
    const along = type === 8 || type === 9 ? Math.random() * (shape.length || 0) : 0;
    return { pos: [bx + dir[0] * along, by + dir[1] * along, dir[2] * along], dir };
  }
  if (type === 17) {                                                  // donut: a ring tube, outward from the tube's centre line
    const a = Math.random() * 2 * Math.PI * (shape.arc?.value ?? 360) / 360, ph = Math.random() * 2 * Math.PI;
    const r = (shape.donutRadius ?? 0.2) * (1 - (shape.radiusThickness ?? 1) * Math.random());
    const out = [Math.cos(a), Math.sin(a)];
    const flat = shape.m_Scale?.z === 0;
    const dir = flat ? [out[0], out[1], 0] : [out[0] * Math.cos(ph), out[1] * Math.cos(ph), Math.sin(ph)];
    return { pos: [out[0] * radius + out[0] * Math.cos(ph) * r, out[1] * radius + out[1] * Math.cos(ph) * r, Math.sin(ph) * r], dir };
  }
  if (type === 5) {                                                   // box
    const s = shape.m_Scale || { x: 1, y: 1, z: 1 };
    return { pos: [rand(-0.5, 0.5) * s.x, rand(-0.5, 0.5) * s.y, rand(-0.5, 0.5) * s.z], dir: [0, 0, 1], scaled: true };
  }
  // sphere / hemisphere: uniform in the ball, outward
  let v;
  do { v = [rand(-1, 1), rand(-1, 1), rand(-1, 1)]; } while (Math.hypot(...v) > 1 || Math.hypot(...v) === 0);
  const n = Math.hypot(...v), d = v.map(x => x / n), rr = radius * Math.cbrt(Math.random());
  if (type === 2 || type === 3) d[2] = Math.abs(d[2]);
  return { pos: d.map(x => x * rr), dir: d };
}

class System {
  // px: screen pixels per world unit; origin: screen position of the quad centre
  constructor(def, quad, px, origin, texture) {
    this.def = def;
    this.container = new PIXI.Container();
    this.texture = texture;
    this.px = px;
    const pos = def.pos.map((v, i) => v * quad[i]);
    this.scale = def.scale.map((v, i) => v * quad[i]);
    this.origin = [origin[0] + pos[0] * px, origin[1] - pos[1] * px];
    const sh = def.shape || {};
    this.shapeRot = euler(sh.m_Rotation || {});
    this.shapeScale = sh.m_Scale || { x: 1, y: 1, z: 1 };
    this.shapePos = sh.m_Position || {};
    this.particles = [];
    this.time = 0;
    this.emitAcc = 0;
    this.rate = def.emission ? minMax(def.emission.rateOverTime) : 0;
    this.noisePhase = [rand(0, 100), rand(0, 100)];
    if (def.prewarm && def.looping) for (let t = 0; t < def.length; t += 1 / 30) this.update(1 / 30, false);
  }

  emit() {
    const d = this.def, m = d.main;
    const s = spawn(d.shape || {});
    const sc = this.shapeScale, scale = v => [v[0] * (sc.x ?? 1), v[1] * (sc.y ?? 1), v[2] * (sc.z ?? 1)];
    const p = this.shapeRot(s.scaled ? s.pos : scale(s.pos));
    const dir = this.shapeRot(s.dir);
    const speed = minMax(m.startSpeed);
    const life = minMax(m.startLifetime);
    const size = minMax(m.startSize), sizeY = m.size3D ? minMax(m.startSizeY) : size;
    const sp = new PIXI.Sprite(this.texture);
    sp.anchor.set(0.5);
    sp.blendMode = /Additive/i.test(d.renderer?.shader || '') ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    this.container.addChild(sp);
    const vel = d.velocity;
    this.particles.push({
      sp, age: 0, life,
      x: p[0] + (this.shapePos.x || 0), y: p[1] + (this.shapePos.y || 0),
      vx: dir[0] * speed + (vel ? minMax(vel.x) : 0), vy: dir[1] * speed + (vel ? minMax(vel.y) : 0),
      size, sizeY,
      rot: minMax(m.startRotation), spin: d.rotation ? minMax(d.rotation.curve) : 0,
      color: minMaxColor(m.startColor, 0, Math.random()),
      rSize: Math.random(), rColor: Math.random(),
    });
  }

  update(dt, draw = true) {
    const d = this.def;
    this.time += dt;
    if (d.looping || this.time < d.length) {
      this.emitAcc += this.rate * dt;
      const max = d.main.maxNumParticles || 1000;
      while (this.emitAcc >= 1) { this.emitAcc -= 1; if (this.particles.length < max) this.emit(); }
    }
    this.particles = this.particles.filter(p => {
      p.age += dt;
      if (p.age >= p.life) { p.sp.destroy(); return false; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      if (d.noise) {
        // positionAmount and scrollSpeed are MinMaxCurves: multiplied as objects they made every position NaN, so a system
        // with a noise module was never drawn (the black fog's main system, until 2026-11-16)
        const amount = d.noise.positionAmount == null ? 1 : minMax(d.noise.positionAmount);
        const [nx, ny] = this.noise(p.x, p.y), k = minMax(d.noise.strength) * amount * dt;
        p.x += nx * k; p.y += ny * k;
      }
      if (draw) this.draw(p);
      return true;
    });
  }

  // Noise module: a smooth field in [-1, 1] over position (frequency) and time (scrollSpeed),
  // moving particles at up to `strength` units/s (a stand-in for Unity's curl noise)
  noise(x, y) {
    const n = this.def.noise, f = n.frequency ?? 1, t = this.time * (n.scrollSpeed ? minMax(n.scrollSpeed) : 0), [a, b] = this.noisePhase;
    x *= f; y *= f;
    return [Math.sin(1.7 * x + 0.9 * y + a + t) * Math.cos(1.3 * y - 0.6 * x + b),
            Math.sin(1.5 * y - 0.8 * x + b + t) * Math.cos(1.1 * x + 0.7 * y + a)];
  }

  draw(p) {
    const d = this.def, t = p.age / p.life;
    const k = d.size ? minMax(d.size.curve, t, p.rSize) : 1;
    const c = d.color ? minMaxColor(d.color.gradient, t, p.rColor) : [1, 1, 1, 1];
    const tint = p.color.map((v, i) => v * c[i]);
    const sp = p.sp;
    sp.position.set(this.origin[0] + p.x * this.scale[0] * this.px, this.origin[1] - p.y * this.scale[1] * this.px);
    sp.width = Math.max(0, p.size * k * this.px);
    sp.height = Math.max(0, p.sizeY * k * this.px);
    sp.rotation = -p.rot;
    sp.tint = (Math.round(Math.min(1, tint[0]) * 255) << 16) | (Math.round(Math.min(1, tint[1]) * 255) << 8) | Math.round(Math.min(1, tint[2]) * 255);
    sp.alpha = Math.min(1, tint[3]);
  }
}

// ---- Sprite/SpriteShader --------------------------------------------------------
// All maths in Unity UV space (v up); TEX flips v for the top-down images.
const QUAD_VERT = `
attribute vec2 aVertexPosition;
attribute vec2 aUv;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vUv;
void main() {
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  vUv = aUv;
}`;
const QUAD_FRAG = `
varying vec2 vUv;
uniform float time;
uniform sampler2D _MainTex, _AlphaTex, _FlowMap, _DistortTex, _L1Tex, _L1Flow, _L1Mask;
uniform vec4 _Color, _FlowMap_ST, _AlphaTex_ST, _DistortTex_ST, _DistortSpeed, _L1Tex_ST, _L1OffsetSpeed, _L1MaskChannel;
uniform float _FlowSpeed, _FlowAmplitude, _DistortAmplitude, _SeparateAlpha, _L1FlowSpeed, _L1FlowAmplitude;
#define TEX(s, uv) texture2D(s, vec2((uv).x, 1.0 - (uv).y))
float alphaAt(vec4 c, vec2 uv) { return mix(c.a, TEX(_AlphaTex, uv * _AlphaTex_ST.xy + _AlphaTex_ST.zw).a, _SeparateAlpha); }
void main() {
  vec2 uv = vUv;
  // flow: two samples half a cycle apart, cross-faded (vertex: fract(t*speed + 0.5), fract(t*speed))
  float pz = fract(time * _FlowSpeed + 0.5), pw = fract(time * _FlowSpeed), w = abs(0.5 - pz) * 2.0;
  vec3 fm = TEX(_FlowMap, uv * _FlowMap_ST.xy + _FlowMap_ST.zw).xyz;
  vec2 flow = (fm.xy * 2.0 - 1.0) * _FlowAmplitude;
#ifdef DISTORTION_ON
  vec2 d = uv * _DistortTex_ST.xy + _DistortTex_ST.zw + _DistortSpeed.xy * time;
  vec2 dd = mix(TEX(_DistortTex, d + flow * pz).xy, TEX(_DistortTex, d + flow * pw).xy, w) * 2.0 - 1.0;
  vec2 uvm = uv + dd * (fm.z * _DistortAmplitude);
  vec4 c = TEX(_MainTex, uvm);
  vec4 col = vec4(c.rgb, alphaAt(c, uvm));
#else
  vec2 uA = uv + flow * pz, uB = uv + flow * pw;
  vec4 cA = TEX(_MainTex, uA), cB = TEX(_MainTex, uB);
  vec4 col = vec4(mix(cA.rgb, cB.rgb, w), mix(alphaAt(cA, uA), alphaAt(cB, uB), w));
#endif
#ifdef _LAYER_L1
  vec2 ul = (uv + _L1OffsetSpeed.xy * time) * _L1Tex_ST.xy + _L1Tex_ST.zw;
  vec3 lf = TEX(_L1Flow, uv).xyz;
  vec2 lv = (lf.xy * 2.0 - 1.0) * _L1FlowAmplitude;
  float ph = time * _L1FlowSpeed * (1.0 - lf.z), A = fract(ph + 0.5), B = fract(ph);
  vec4 L = mix(TEX(_L1Tex, lv * A + ul), TEX(_L1Tex, lv * B + ul), abs(0.5 - A) * 2.0);
  float m = L.a;
#ifdef _L1STATICMASK_ON
  m *= dot(TEX(_L1Mask, uv), _L1MaskChannel);
#endif
#if defined(_L1MODE_SCREEN)
  col.rgb = 1.0 - (1.0 - col.rgb) * (1.0 - L.rgb * m);
#elif defined(_L1MODE_ADD)
  col.rgb += L.rgb * m;
#elif defined(_L1MODE_SUB)
  col.rgb -= L.rgb * m;
#elif defined(_L1MODE_MULTIPLE)
  col.rgb = mix(col.rgb, col.rgb * L.rgb, m);
#else
  col.rgb = mix(col.rgb, L.rgb, m);
#endif
#endif
  col *= _Color;
  gl_FragColor = vec4(col.rgb * col.a, col.a);
}`;

class ShaderQuad {
  // rect: [x, y, w, h] of the background quad on screen
  constructor(def, quad, rect) {
    const f = def.floats, c = def.colors, t = def.textures;
    const tex = n => (t[n] ? PIXI.Texture.from(`/bgfx/tex/${t[n].name}.png`, { wrapMode: PIXI.WRAP_MODES.REPEAT }) : PIXI.Texture.WHITE);
    const st = n => t[n]?.st || [1, 1, 0, 0];
    const rgba = (o, d = [1, 1, 1, 1]) => (o ? [o.r || 0, o.g || 0, o.b || 0, o.a || 0] : d);
    const channel = [0, 0, 0, 0]; channel[f._L1MaskChannel ?? 3] = 1;
    const defines = def.keywords.filter(k => /^(DISTORTION_ON|_LAYER_L1|_L1STATICMASK_ON|_L1MODE_\w+)$/.test(k)).map(k => `#define ${k}
`).join('');
    this.uniforms = {
      time: 0, _MainTex: tex('_MainTex'), _AlphaTex: tex('_AlphaTex'), _FlowMap: tex('_FlowMap'), _DistortTex: tex('_DistortTex'),
      _L1Tex: tex('_L1Tex'), _L1Flow: tex('_L1Flow'), _L1Mask: tex('_L1Mask'),
      _Color: rgba(c._Color), _FlowMap_ST: st('_FlowMap'), _AlphaTex_ST: st('_AlphaTex'), _DistortTex_ST: st('_DistortTex'),
      _DistortSpeed: rgba(c._DistortSpeed, [0, 0, 0, 0]), _L1Tex_ST: st('_L1Tex'), _L1OffsetSpeed: rgba(c._L1OffsetSpeed, [0, 0, 0, 0]),
      _L1MaskChannel: channel, _FlowSpeed: f._FlowSpeed || 0, _FlowAmplitude: f._FlowAmplitude || 0,
      _DistortAmplitude: f.Distortion ? f._DistortAmplitude || 0 : 0, _SeparateAlpha: f._SeparateAlpha || 0,
      _L1FlowSpeed: f._L1FlowSpeed || 0, _L1FlowAmplitude: f._L1FlowAmplitude || 0,
    };
    const [x, y, w, h] = rect;
    // positions are in the root quad's space (1 x 1 before its 1.33 y scale), so 1 unit = the rect size
    const cx = x + w / 2 + def.pos[0] * w, cy = y + h / 2 - def.pos[1] * h;
    const hw = w * def.scale[0] / 2, hh = h * def.scale[1] / 2;
    const geom = new PIXI.Geometry()
      .addAttribute('aVertexPosition', [cx - hw, cy - hh, cx + hw, cy - hh, cx + hw, cy + hh, cx - hw, cy + hh], 2)
      .addAttribute('aUv', [0, 1, 1, 1, 1, 0, 0, 0], 2)
      .addIndex([0, 1, 2, 0, 2, 3]);
    this.view = new PIXI.Mesh(geom, PIXI.Shader.from(QUAD_VERT, defines + QUAD_FRAG, this.uniforms));
  }

  update(dt) { this.uniforms.time += dt; }
}

// All effects of one background (or a screen effect, adv_ef_*); add `.view` above the background sprite and
// call update(seconds) every frame. px: screen pixels per world unit; rect: the
// background quad on screen.
export class BackgroundFx {
  // state: an Animator state of the effect (extract_bg_fx.py: def.states, by clip name or
  // its last letter), whose constant values replace the systems' own
  constructor(def, px, rect, state = null) {
    const sets = state && Object.entries(def.states || {}).find(([k]) => k === state || k.endsWith('_' + state))?.[1];
    if (sets) {
      def = structuredClone(def);
      for (const { system, field, value } of sets) {
        const keys = field.split('.');
        const at = keys.slice(0, -1).reduce((o, k) => o?.[k], def.systems.find(x => x.name === system));
        if (at) at[keys.at(-1)] = value;
      }
    }
    this.view = new PIXI.Container();
    this.quads = (def.quads || []).map(q => new ShaderQuad(q, def.quad, rect));
    for (const q of this.quads) this.view.addChild(q.view);
    const origin = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
    this.systems = [];
    for (const s of def.systems) {
      if (!s.active || !s.emission || !s.renderer?.texture) continue;
      const tex = PIXI.Texture.from(`/bgfx/tex/${s.renderer.texture}.png`);
      const sys = new System(s, def.quad, px, origin, tex);
      if ((state === 'a' || state === 'b') && !s.prewarm && s.looping && sys.rate > 0) {
        const dur = Math.max(s.length, s.main?.startLifetime?.scalar || 0);
        for (let t = 0; t < dur; t += 1 / 30) sys.update(1 / 30, false);
      }
      this.systems.push(sys);
      this.view.addChild(sys.container);
    }
  }

  update(dt) {
    for (const q of this.quads) q.update(dt);
    for (const s of this.systems) s.update(dt);
  }

  // switch the running effect to another Animator state: its constant values apply to what is emitted from now on, the
  // particles already out keep theirs (the client's black fog: 0 -> 1 closes in over about 4 s, 0 -> 2 stops the emission
  // and the fog lifts; probe_state2, 2026-11-16)
  setState(def, state) {
    const sets = state && Object.entries(def.states || {}).find(([k]) => k === state || k.endsWith('_' + state))?.[1];
    for (const { system, field, value } of sets || []) {
      const sys = this.systems.find(x => x.def.name === system);
      if (!sys) continue;
      if (!sys.ownDef) { sys.def = structuredClone(sys.def); sys.ownDef = true; }
      const keys = field.split('.');
      const at = keys.slice(0, -1).reduce((o, k) => o?.[k], sys.def);
      if (at) at[keys.at(-1)] = value;
      if (field.startsWith('emission.rateOverTime')) sys.rate = minMax(sys.def.emission.rateOverTime);
    }
  }

  destroy() { this.view.destroy({ children: true }); }
}
