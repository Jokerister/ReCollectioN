// One-shot screen effects: playfx,<adv_ef_*> (flash02, zangeki01/02, protect01, iceshield01, smoke01, explosion01,
// juliusspecial01, shion_magic). The prefabs are Shuriken particle systems (tools/extract_bg_fx.py: bgfx/<name>.json,
// textures in bgfx/tex/, particle meshes in bgfx/mesh/), simulated here in 3D and projected along z, as the client's
// orthographic card camera sees them (CommandUtil.InstantiateAdvEffectObject puts them under /s_adv_assets/CardViewSpace).
//
// The subset the effects use: bursts and rate emission after a start delay, one-shot durations; sphere, hemisphere,
// cone, circle, edge and box shapes with radius thickness; start size / rotation in 3D; gravity; limit velocity
// (dampen), velocity and force over lifetime, a noise stand-in; size, rotation and colour over lifetime; texture-sheet
// frames (single row or whole sheet, flip U); billboards and mesh particles, aligned to the view or to the system
// (render alignment Local); Additive / Alpha Blended materials, and a stand-in for the Custom/efs_dissolve_02 shader
// (iceshield01, shion_magic's shields; see DISSOLVE_FRAG). Not simulated: sub-emitters, stretched billboards (drawn as
// billboards), trails, soft particles.
import * as PIXI from 'pixi.js';
import { minMax, minMaxColor } from './bgfx.js';

const GRAVITY = 9.81;
const rand = (a, b) => a + Math.random() * (b - a);

function quatRot(q, v) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

// Unity Euler angles (radians): z, then x, then y
function eulerRot([ax, ay, az], v) {
  let [x, y, z] = v, c, s;
  if (az) { c = Math.cos(az); s = Math.sin(az); [x, y] = [x * c - y * s, x * s + y * c]; }
  if (ax) { c = Math.cos(ax); s = Math.sin(ax); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ay) { c = Math.cos(ay); s = Math.sin(ay); [x, z] = [x * c + z * s, -x * s + z * c]; }
  return [x, y, z];
}
const deg = e => [(e?.x || 0) * Math.PI / 180, (e?.y || 0) * Math.PI / 180, (e?.z || 0) * Math.PI / 180];
const norm = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };

// a spawn position and direction in the shape's own space (cone axis +z)
function spawn(sh) {
  if (!sh) return { pos: [0, 0, 0], dir: [0, 0, 1] };
  const radius = sh.radius?.value ?? 1, thick = sh.radiusThickness ?? 1;
  const arc = (sh.arc?.value ?? 360) * Math.PI / 180;
  switch (sh.type) {
    case 0: case 1: case 2: case 3: {                                  // sphere / hemisphere: outward
      let v;
      do { v = [rand(-1, 1), rand(-1, 1), rand(-1, 1)]; } while (Math.hypot(...v) > 1 || Math.hypot(...v) < 1e-6);
      const d = norm(v);
      if (sh.type >= 2) d[2] = Math.abs(d[2]);
      const r = radius * Math.cbrt(1 - thick * Math.random());
      return { pos: d.map(x => x * r), dir: d };
    }
    case 4: case 7: case 8: case 9: {                                  // cone: from the base disk, spread by the angle
      const a = Math.random() * arc, k = Math.sqrt(1 - thick * Math.random()), rr = radius * k;
      const ang = k * (sh.angle || 0) * Math.PI / 180;
      const dir = [Math.sin(ang) * Math.cos(a), Math.sin(ang) * Math.sin(a), Math.cos(ang)];
      const along = sh.type >= 8 ? Math.random() * (sh.length || 0) : 0;
      return { pos: [Math.cos(a) * rr + dir[0] * along, Math.sin(a) * rr + dir[1] * along, dir[2] * along], dir };
    }
    case 10: case 11: {                                                // circle in the xy plane: outward
      const a = Math.random() * arc, rr = radius * (sh.type === 11 ? 1 : Math.sqrt(1 - thick * Math.random()));
      return { pos: [Math.cos(a) * rr, Math.sin(a) * rr, 0], dir: [Math.cos(a), Math.sin(a), 0] };
    }
    case 12:                                                           // single-sided edge along x, emitting +y
      return { pos: [rand(-1, 1) * radius, 0, 0], dir: [0, 1, 0] };
    case 5: case 15: case 16: {                                        // box (scale gives its size)
      return { pos: [rand(-0.5, 0.5), rand(-0.5, 0.5), rand(-0.5, 0.5)], dir: [0, 0, 1] };
    }
    default:
      return { pos: [0, 0, 0], dir: [0, 0, 1] };
  }
}

// the smooth field the background effects use (bgfx.js): a stand-in for Unity's curl noise
function noiseAt(n, x, y, time, phase) {
  const f = n.frequency ?? 1, t = time * (n.scrollSpeed?.scalar ?? n.scrollSpeed ?? 0);
  x *= f; y *= f;
  return [Math.sin(1.7 * x + 0.9 * y + phase[0] + t) * Math.cos(1.3 * y - 0.6 * x + phase[1]),
          Math.sin(1.5 * y - 0.8 * x + phase[1] + t) * Math.cos(1.1 * x + 0.7 * y + phase[0])];
}

// Custom/efs_dissolve_02_Tr(_d): the compiled shader is not read. Its texture packs the outline in R, a cloudy noise in G
// and the shape's mask in B (ef_adv_03, ef_adv_sl); the particles are black with alpha going 1 -> 0 over the last quarter of
// their life, and the client draws them as pale blue-white shapes that break up as they go (cl_lib_b01, iceshield01). So:
// colour from _ColorA to _ColorB by the outline, scaled by _Level, coverage from the mask, cut where the noise is below
// 1 - the particle's alpha. The opacity is read from the capture (the card shows through the shields), not from the shader.
const DISSOLVE_OPACITY = 0.65;
const DISSOLVE_VERT = `
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform mat3 uTextureMatrix;
varying vec2 vTextureCoord;
void main() {
  gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  vTextureCoord = (uTextureMatrix * vec3(aTextureCoord, 1.0)).xy;
}`;
const DISSOLVE_FRAG = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uLevel;
uniform float uLife;
uniform float uOpacity;
void main() {
  vec4 t = texture2D(uSampler, vTextureCoord);
  float a = t.b * step(1.0 - uLife, t.g) * uOpacity;
  vec3 c = min(vec3(1.0), mix(uColorA, uColorB, t.r) * uLevel);
  gl_FragColor = vec4(c * a, a);
}`;
let dissolveProgram = null;
const rgb = c => [c?.r ?? 1, c?.g ?? 1, c?.b ?? 1];

const QUAD = { v: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], i: [0, 1, 2, 0, 2, 3] };

class FxSystem {
  // px: screen pixels per world unit; origin: the screen position of the effect's root
  constructor(def, px, origin, mesh) {
    this.def = def;
    this.px = px;
    this.origin = origin;
    this.geom = mesh || QUAD;
    this.container = new PIXI.Container();
    const tex = def.renderer.texture;
    this.texture = PIXI.Texture.from(`/bgfx/tex/${tex}.png`);
    const sh = def.renderer.shader || '';
    this.blend = /Additive/i.test(sh) ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    this.dissolve = /dissolve/i.test(sh);
    this.local = def.renderer.alignment === 2;                       // oriented with the system's transform
    this.delay = minMax(def.startDelay);
    this.time = -this.delay;
    this.emitAcc = 0;
    this.particles = [];
    const e = def.emission || {};
    this.bursts = (e.m_Bursts || []).map(b => ({ ...b, done: 0 }));
    this.phase = [rand(0, 100), rand(0, 100)];
    this.max = def.main.maxNumParticles || 1000;
  }

  get emitting() { return this.def.looping || this.time < this.def.length; }
  get finished() { return !this.def.looping && this.time >= this.def.length && !this.particles.length; }

  emit() {
    const d = this.def, m = d.main, sh = d.shape, tn = Math.max(0, this.time) / (d.length || 1);
    const s = spawn(sh);
    let pos = s.pos, dir = s.dir;
    if (sh) {
      const sc = sh.m_Scale || { x: 1, y: 1, z: 1 }, r = deg(sh.m_Rotation), p = sh.m_Position || {};
      pos = eulerRot(r, [pos[0] * (sc.x ?? 1), pos[1] * (sc.y ?? 1), pos[2] * (sc.z ?? 1)]);
      pos = [pos[0] + (p.x || 0), pos[1] + (p.y || 0), pos[2] + (p.z || 0)];
      dir = eulerRot(r, dir);
    }
    // the system's transform (static: local and world simulation agree)
    pos = quatRot(d.rot, pos.map((v, i) => v * d.scale[i]));
    pos = pos.map((v, i) => v + d.pos[i]);
    dir = norm(quatRot(d.rot, dir));
    const speed = minMax(m.startSpeed, tn);
    const size = minMax(m.startSize, tn);
    const size3 = m.size3D ? [size, minMax(m.startSizeY, tn), minMax(m.startSizeZ, tn)] : [size, size, size];
    let rot = m.rotation3D ? [minMax(m.startRotationX, tn), minMax(m.startRotationY, tn), minMax(m.startRotation, tn)]
                           : [0, 0, minMax(m.startRotation, tn)];
    // randomizeRotationDirection: that share of the particles turns the other way, start rotation and spin alike
    const spin = Math.random() < (m.randomizeRotationDirection || 0) ? -1 : 1;
    rot = rot.map(x => x * spin);
    const uv = d.uV;
    const mesh = new PIXI.SimpleMesh(this.texture, new Float32Array(this.geom.v.length / 3 * 2),
                                     new Float32Array(this.geom.uv.length), new Uint16Array(this.geom.i));
    mesh.blendMode = this.blend;
    if (this.dissolve) {
      dissolveProgram ||= PIXI.Program.from(DISSOLVE_VERT, DISSOLVE_FRAG);
      const c = d.renderer.colors || {};
      mesh.shader = new PIXI.MeshMaterial(this.texture, { program: dissolveProgram, uniforms: {
        uColorA: rgb(c._ColorA), uColorB: rgb(c._ColorB), uLevel: d.renderer.floats?._Level ?? 1, uLife: 1, uOpacity: DISSOLVE_OPACITY } });
    }
    this.container.addChild(mesh);
    const p = {
      mesh, age: 0, life: Math.max(1e-3, minMax(m.startLifetime, tn)),
      pos, vel: dir.map(x => x * speed), size3, rot, spin,
      color: minMaxColor(m.startColor, tn, Math.random()),
      gravity: minMax(m.gravityModifier, tn) * GRAVITY,
      r: [Math.random(), Math.random(), Math.random(), Math.random(), Math.random()],
      flipU: uv && Math.random() < (uv.flipU || 0), frame: -1,
    };
    this.particles.push(p);
  }

  update(dt) {
    const d = this.def;
    this.time += dt;
    if (this.time < 0) return;
    if (this.emitting) {
      const tn = this.time / (d.length || 1);
      if (d.emission) {
        this.emitAcc += minMax(d.emission.rateOverTime, tn) * dt;
        while (this.emitAcc >= 1) { this.emitAcc -= 1; if (this.particles.length < this.max) this.emit(); }
      }
      for (const b of this.bursts) {
        const cycles = b.cycleCount || Infinity;
        while (b.done < cycles && this.time >= b.time + b.done * (b.repeatInterval || 0)) {
          b.done++;
          if (Math.random() > (b.probability ?? 1)) continue;
          const n = Math.round(minMax(b.countCurve, tn));
          for (let i = 0; i < n && this.particles.length < this.max; i++) this.emit();
          if (!b.repeatInterval) break;
        }
      }
    }
    this.particles = this.particles.filter(p => {
      p.age += dt;
      if (p.age >= p.life) { p.mesh.destroy(); return false; }
      this.step(p, dt);
      this.draw(p);
      return true;
    });
  }

  step(p, dt) {
    const d = this.def, t = p.age / p.life;
    p.vel[1] -= p.gravity * dt;
    if (d.force) {
      const f = [minMax(d.force.x, t, p.r[0]), minMax(d.force.y, t, p.r[1]), minMax(d.force.z, t, p.r[2])];
      const fw = d.force.inWorldSpace ? f : quatRot(d.rot, f);
      for (let i = 0; i < 3; i++) p.vel[i] += fw[i] * dt;
    }
    const cv = d.clampVelocity;
    if (cv) {
      // Limit Velocity: the speed above the limit falls by `dampen` per frame (30 fps)
      const lim = minMax(cv.magnitude, t, p.r[3]), sp = Math.hypot(...p.vel);
      if (sp > lim) {
        const k = (lim + (sp - lim) * Math.pow(1 - (cv.dampen ?? 0), dt * 30)) / sp;
        p.vel = p.vel.map(v => v * k);
      }
    }
    let move = p.vel;
    if (d.velocity) {
      const v = [minMax(d.velocity.x, t, p.r[0]), minMax(d.velocity.y, t, p.r[1]), minMax(d.velocity.z, t, p.r[2])];
      const vw = d.velocity.inWorldSpace ? v : quatRot(d.rot, v);
      move = move.map((x, i) => x + vw[i]);
    }
    for (let i = 0; i < 3; i++) p.pos[i] += move[i] * dt;
    if (d.noise) {
      const [nx, ny] = noiseAt(d.noise, p.pos[0], p.pos[1], this.time, this.phase);
      const k = minMax(d.noise.strength, t, p.r[4]) * (d.noise.positionAmount?.scalar ?? 1) * dt;
      p.pos[0] += nx * k; p.pos[1] += ny * k;
    }
    if (d.rotation) {
      const r = d.rotation;
      if (r.separateAxes) { p.rot[0] += minMax(r.x, t, p.r[0]) * p.spin * dt; p.rot[1] += minMax(r.y, t, p.r[1]) * p.spin * dt; }
      p.rot[2] += minMax(r.curve, t, p.r[2]) * p.spin * dt;
    }
  }

  // the sheet frame's rectangle in texture space (v down): [u0, v0, du, dv]
  frameRect(p, t) {
    const uv = this.def.uV;
    if (!uv) return [0, 0, 1, 1];
    const tx = uv.tilesX || 1, ty = uv.tilesY || 1;
    const whole = uv.animationType === 0, frames = whole ? tx * ty : tx;
    const ft = ((t * (uv.cycles || 1)) % 1 + 1) % 1;
    let f = Math.floor(Math.min(0.9999, Math.max(0, minMax(uv.frameOverTime, ft, p.r[0]))) * frames) + Math.round(minMax(uv.startFrame, 0, p.r[1]));
    f = ((f % frames) + frames) % frames;
    const row = whole ? Math.floor(f / tx) : (uv.rowMode === 1 ? Math.floor(p.r[2] * ty) : (uv.rowIndex || 0));
    const col = whole ? f % tx : f;
    return [col / tx, row / ty, 1 / tx, 1 / ty];
  }

  draw(p) {
    const d = this.def, t = p.age / p.life, g = this.geom;
    let sx = p.size3[0], sy = p.size3[1], sz = p.size3[2];
    if (d.size) {
      const k = minMax(d.size.curve, t, p.r[3]);
      if (d.size.separateAxes) { sx *= k; sy *= minMax(d.size.y, t, p.r[3]); sz *= minMax(d.size.z, t, p.r[3]); }
      else { sx *= k; sy *= k; sz *= k; }
    }
    const verts = p.mesh.vertices, n = g.v.length / 3;
    for (let i = 0; i < n; i++) {
      let v = eulerRot(p.rot, [g.v[3 * i] * sx, g.v[3 * i + 1] * sy, g.v[3 * i + 2] * sz]);
      if (this.local) v = quatRot(d.rot, v);
      verts[2 * i] = this.origin[0] + (p.pos[0] + v[0]) * this.px;
      verts[2 * i + 1] = this.origin[1] - (p.pos[1] + v[1]) * this.px;
    }
    const fr = this.frameRect(p, t);
    if (fr.join() !== p.frame) {
      p.frame = fr.join();
      const uvs = p.mesh.uvBuffer.data;
      for (let i = 0; i < n; i++) {
        const u = p.flipU ? 1 - g.uv[2 * i] : g.uv[2 * i];
        uvs[2 * i] = fr[0] + u * fr[2];
        uvs[2 * i + 1] = fr[1] + (1 - g.uv[2 * i + 1]) * fr[3];
      }
      p.mesh.uvBuffer.update();
    }
    const c = d.color ? minMaxColor(d.color.gradient, t, p.r[4]) : [1, 1, 1, 1];
    const tint = p.color.map((v, i) => Math.max(0, Math.min(1, v * c[i])));
    if (this.dissolve) { p.mesh.shader.uniforms.uLife = tint[3]; return; }
    p.mesh.tint = (Math.round(tint[0] * 255) << 16) | (Math.round(tint[1] * 255) << 8) | Math.round(tint[2] * 255);
    p.mesh.alpha = tint[3];
  }
}

// An effect prefab: add `.view` to a layer and call update(seconds) every frame until it returns false.
export class FxEffect {
  constructor(def, px, origin, meshes = {}) {
    this.view = new PIXI.Container();
    const live = def.systems.map((s, i) => [s, i]).filter(([s]) => s.active && s.emission && s.renderer?.texture);
    // draw order: the renderer's sorting order, then its sorting fudge (lower is drawn on top), then the farther first
    // (the camera looks along +z), then file order
    const r = s => s.renderer;
    live.sort(([a, i], [b, j]) => (r(a).sortingOrder || 0) - (r(b).sortingOrder || 0) || (r(b).sortingFudge || 0) - (r(a).sortingFudge || 0)
      || b.pos[2] - a.pos[2] || i - j);
    this.systems = live.map(([s]) => new FxSystem(s, px, origin, s.renderer.renderMode === 4 ? meshes[s.renderer.mesh] : null));
    for (const s of this.systems) this.view.addChild(s.container);
    this.looping = this.systems.some(s => s.def.looping);
    this.keepTime = def.keepTime || 0;                   // ParticleAutoDestroy.m_keepTime (seconds; 0 = none)
    this.elapsed = 0;
  }

  update(dt) {
    this.elapsed += dt;
    if (this.keepTime > 0 && this.elapsed >= this.keepTime) return false;
    for (const s of this.systems) s.update(dt);
    if (this.looping && this.keepTime > 0 && this.elapsed > this.keepTime - 0.25) {
      this.view.alpha = Math.max(0, (this.keepTime - this.elapsed) / 0.25);
    }
    return !this.systems.every(s => s.finished);
  }

  destroy() { this.view.destroy({ children: true }); }
}

// bgfx/<name>.json with its particle meshes
export async function loadFx(name) {
  const def = await fetch(`/bgfx/${name}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!def) return null;
  const names = [...new Set(def.systems.map(s => s.renderer?.mesh).filter(Boolean))];
  const meshes = Object.fromEntries(await Promise.all(names.map(async n => [n, await fetch(`/bgfx/mesh/${n}.json`).then(r => r.json()).catch(() => null)])));
  return { def, meshes };
}
