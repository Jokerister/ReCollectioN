// Layered Live2D animation matching the game's Unity setup:
//   act layer   - the scenario's motion (AC_<id>_act_*) played once, then its _w loop. The client's AnimatorController
//                 (ac_<id>.prefab, AC_<id>_ver2; V3, 2026-11-16): layer 0 'motion' starts in act_normal_w; every act is
//                 entered from Any State with a 0.25 s fixed crossfade; an act leaves at exit time 0.9 with a 0.1 s blend
//                 for the state the controller names (usually act_<x>_w; act_unazuku -> act_normal_w: motion_graph.json).
//                 A model shown again starts over in act_normal_w (Animator: keep state on disable is off).
//   face layer  - a face_* motion the line names next to its act ("AC_<id>_act_x,AC_<id>_face_y"; Motion.PlayMotion
//                 sends each comma-separated name to the layer its name contains, at weight 1, and first sets the face
//                 layer's weight back to 0: docs/findings.md). An override of every parameter the clip animates, faded in
//                 over 0.25 s, then on to its _w loop as an act is. An act alone leaves the face layer at weight 0.
//   talk layer  - face_talk_* while the character speaks (LipMotion)
//   lip sync    - voice RMS, multiplied onto ParamMouthOpenY (CubismMouthController, Multiply)
//   eye blink   - CubismAutoEyeBlinkInput (mean 2.5s, deviation 2.0s, timescale 10), Multiply
// pixi-live2d-display is used only to render; its own motion/breath are bypassed.

const motionCache = new Map();
const ACT_FADE = 0.25, ACT_EXIT = 0.9, LOOP_FADE = 0.1;   // AC_<id>_ver2: Any State -> act, act -> act_w (fixed durations)
const TALK_FADE = 0.25;                                     // layer 'talk': Any State -> face_talk_* (0.25 s)
// per model: the controller's layer-0 graph (default state, each state's exit: [destination, exit time, blend])
let GRAPH = null;
const loadGraph = () => (GRAPH ??= fetch('/live2d/motion_graph.json').then(r => r.json()).catch(() => ({})));
// the state after motion `name` of model `id`: [state, exit time, blend], or null for a loop
export async function nextState(id, name) {
  const g = (await loadGraph())[id];
  const state = name.replace(new RegExp(`^AC_${id}_`, 'i'), '').toLowerCase();
  if (g?.next) return g.next[state] ?? null;
  return state.endsWith('_w') ? null : [state + '_w', ACT_EXIT, LOOP_FADE];
}

// layer 1 (face): e.g. face_ikaru02 / face_ikaru03 -> face_ikaru_w; states without an exit (face_tameiki) hold their end
export async function nextFaceState(id, name) {
  const g = (await loadGraph())[id];
  const state = name.replace(new RegExp(`^AC_${id}_`, 'i'), '').toLowerCase();
  if (g?.face_next) return g.face_next[state] ?? null;
  return state.endsWith('_w') ? null : [state + '_w', ACT_EXIT, LOOP_FADE];
}

// null: no such motion (a 404, or the dev server's index.html for a missing file);
// undefined: the request failed (a busy server during a long detection run)
async function fetchMotion(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      try { return new Motion(JSON.parse(text), /(_w|_face_talk_[^/]+)\.motion3\.json$/i.test(url)); } catch { return null; }
    } catch {
      await new Promise(res => setTimeout(res, 250 * (i + 1)));
    }
  }
  return undefined;
}

// Cached per URL, except a failed request: caching that would make the motion look absent
// for the rest of the session (it made detection score most motions as the unposed model).
// ?mroot=live2d_linear: motions from another root (the extractor's straight-line curves, kept for before/after runs)
const MROOT = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('mroot');
export async function loadMotion(url) {
  if (MROOT && url.startsWith('/live2d/') && url.includes('/motions/')) url = `/${MROOT}/${url.slice('/live2d/'.length)}`;
  if (!motionCache.has(url)) {
    motionCache.set(url, fetchMotion(url).then(m => {
      if (m === undefined) { motionCache.delete(url); console.warn('motion request failed', url); }
      return m ?? null;
    }));
  }
  return motionCache.get(url);
}

// motion3.json evaluation. Segments: 0 linear, 1 bezier, 2 stepped, 3 inverse stepped.
class Motion {
  constructor(j, isLoop = null) {
    this.duration = j.Meta.Duration;
    // extracted motion3.json sets Meta.Loop=true on every clip, including one-shot entries (face_ikaru02, face_tameiki);
    // only _w loops and face_talk_* actually loop in Unity (non-looping states with no exit hold their last frame)
    this.loop = isLoop ?? j.Meta.Loop;
    this.curves = j.Curves.map(c => ({ target: c.Target, id: c.Id, segs: parse(c.Segments) }));
  }

  // returns [{target, id, value}] at time t (seconds)
  sample(t) {
    if (this.loop && this.duration > 0) t %= this.duration;
    else t = Math.min(t, this.duration);
    return this.curves.map(c => ({ target: c.target, id: c.id, value: evalSegs(c.segs, t) }));
  }
}

function parse(s) {
  const segs = [];
  let t = s[0], v = s[1], i = 2;
  while (i < s.length) {
    const type = s[i];
    if (type === 1) {
      segs.push({ type, p0: [t, v], p1: [s[i + 1], s[i + 2]], p2: [s[i + 3], s[i + 4]], p3: [s[i + 5], s[i + 6]] });
      t = s[i + 5]; v = s[i + 6]; i += 7;
    } else {
      segs.push({ type, p0: [t, v], p3: [s[i + 1], s[i + 2]] });
      t = s[i + 1]; v = s[i + 2]; i += 3;
    }
  }
  if (!segs.length) segs.push({ type: 2, p0: [t, v], p3: [t, v] });
  return segs;
}

function evalSegs(segs, t) {
  let seg = segs[segs.length - 1];
  for (const s of segs) if (t <= s.p3[0]) { seg = s; break; }
  const [t0, v0] = seg.p0, [t1, v1] = seg.p3;
  if (t <= t0) return v0;
  if (t >= t1) return v1;
  const r = (t - t0) / (t1 - t0);
  if (seg.type === 0) return v0 + (v1 - v0) * r;
  if (seg.type === 2) return v0;
  if (seg.type === 3) return v1;
  // bezier; AreBeziersRestricted motions use the time ratio as the curve parameter
  const a = seg.p0[1], b = seg.p1[1], c = seg.p2[1], d = seg.p3[1];
  const u = 1 - r;
  return u * u * u * a + 3 * u * u * r * b + 3 * u * r * r * c + r * r * r * d;
}

// SGNFW.CRI.Sound.Voice.LipSync.Calc, with its serialized defaults
export class LipSync {
  constructor() {
    Object.assign(this, {
      rmsOffset: 0, rmsAmp: 3.0, bias: 1.0, open0: 0.5, close1: 0.02, close2: 0.07, close3: 1.0,
      close3Center: 25.0, close3Range: 5.0, sinSpeed: 90.0, f: [1.2, 0.6, 0.2, 0.2, 0.1],
    });
    this.reset();
  }

  reset() { this.rms = this.rms1 = this.rms2 = this.out = this.out1 = this.out2 = this.open = this.value = this.sin = 0; }

  // rms: current voice RMS (0..1), dt: seconds
  update(rms, dt) {
    const k = dt > 0.1 ? 0.1 / dt : 1;
    const r = Math.min(1, Math.max(0, (rms - this.rmsOffset) * this.rmsAmp));
    const [f0, f1, f2, f3, f4] = this.f;
    const out = r * f0 + k * this.rms1 * f1 + k * this.rms2 * f2 - k * this.out1 * f3 - k * this.out2 * f4;
    this.rms2 = this.rms1; this.rms1 = r;
    this.out2 = this.out1; this.out1 = this.out; this.out = out;
    const target = Math.min(1, Math.max(0, out * this.bias));
    let speed;
    if (target >= this.value) {
      this.open = this.open0;
      speed = 100;
    } else {
      this.open = Math.max(0, this.open - dt * this.close3);
      speed = 1 / (this.close1 + this.close2 * this.open);
    }
    this.value += (target - this.value) * Math.min(1, dt * speed);   // Mathf.Lerp(value, target, dt*speed)
    // close3 wobbles around its centre on a sine (degrees/s)
    this.sin = (this.sin + dt * this.sinSpeed) % 360;
    this.close3 = this.close3Center + Math.sin(this.sin * Math.PI / 180) * this.close3Range;
    return this.value;
  }
}

// CubismAutoEyeBlinkInput: wait mean±deviation, then close/open over pi/timescale seconds
export class EyeBlink {
  constructor(mean = 2.5, deviation = 2.0, timescale = 10) {
    Object.assign(this, { mean, deviation, timescale });
    this.wait = this.next();
    this.phase = -1;
  }

  next() { return Math.max(0.2, this.mean + (Math.random() * 2 - 1) * this.deviation); }

  update(dt) {
    if (this.phase < 0) {
      this.wait -= dt;
      if (this.wait <= 0) this.phase = 0;
      return 1;
    }
    this.phase += dt * this.timescale;
    if (this.phase >= Math.PI) { this.phase = -1; this.wait = this.next(); return 1; }
    return Math.abs(Math.cos(this.phase));
  }
}

// Models the game ships with no motions of their own (the pair cards' Subaru and Beatrice: no ac_<id>_*.anim in the
// bundles), driven by another look of the same character with the same rig (every parameter id shared)
const MOTION_DONOR = { subaru_butler02: 'subaru_butler01', beatrice02: 'beatrice01' };

// Drives one Live2DModel with the layers above.
export class Animator {
  constructor(model, id) {
    this.model = model;
    this.id = MOTION_DONOR[id] || id;   // the motions' id (the model's own, or its donor's)
    this.ownPrefix = this.id !== id ? `AC_${id}_` : null;
    this.core = model.internalModel.coreModel;
    this.act = null; this.actT = 0; this.fade = null; this.seq = 0;
    this.instant = false;            // detection renders: no transitions (the act, then its loop at the act's end)
    this.talk = null; this.talkT = 0; this.talkUntil = 0;
    this.face = null; this.faceFade = null; this.faceName = null; this.faceSeq = 0;
    this.lip = new LipSync();
    this.blink = new EyeBlink();
    this.voiceLevel = null;          // () => rms, while a voice plays
    this.lipValue = 1;
    const im = model.internalModel;
    im.breath = null;                 // the game's models have no CubismBreath
    im.eyeBlink = null;
    // raw Cubism Core arrays: ids / values / defaultValues
    this.P = this.core._model.parameters;
    this.parts = this.core._model.parts;
    this.partDefaults = this.parts.opacities.slice();
    this.pIndex = new Map(Array.from(this.P.ids, (id, i) => [id, i]));
    this.partIndex = new Map(Array.from(this.parts.ids, (id, i) => [id, i]));
    im.on('afterMotionUpdate', () => this.applyLayers());
    im.on('beforeModelUpdate', () => this.applyEffects());
    this.last = performance.now();
  }

  // The Cubism Core heap the model's arrays are views of. When the core runs out of memory (loading a model) it moves to a
  // larger buffer, and the views every earlier model holds (the core's parameters / parts / drawables, the framework's
  // copies of four of them, this.P / this.parts) stay on the old copy: the pose written there never reaches the mesh, and
  // every model loaded before the move stands still, for good (2026-11-22: 37 models in ch2, heap 16 -> 32 -> 64 MB).
  heap() { return this.core._model.parameters.values.buffer; }

  // views on the core's current heap, from the model's pointer (Live2DCubismCore.Model's own constructor does the same)
  rebind() {
    const raw = this.core._model, C = Live2DCubismCore;
    raw.parameters = new C.Parameters(raw._ptr);
    raw.parts = new C.Parts(raw._ptr);
    raw.drawables = new C.Drawables(raw._ptr);
    raw.canvasinfo = new C.CanvasInfo(raw._ptr);
    Object.assign(this.core, {
      _parameterValues: raw.parameters.values, _partOpacities: raw.parts.opacities,
      _parameterMaximumValues: raw.parameters.maximumValues, _parameterMinimumValues: raw.parameters.minimumValues,
    });
    this.P = raw.parameters;
    this.parts = raw.parts;
  }

  // fade: seconds of crossfade from the current pose (the controller's Any State transitions: 0.25 s); 0 sets it at once
  async play(name, fade = ACT_FADE) {
    if (this.ownPrefix && name.startsWith(this.ownPrefix)) name = `AC_${this.id}_` + name.slice(this.ownPrefix.length);
    const seq = ++this.seq;
    // AC_<id>__default is detection's name for the idle state, not a clip to play. 18 models (emilia01 and Emilia's other
    // looks, mimi01, rom01, lucas01, ...) ship a file under that name: a static rest pose with no _w loop after it. Played
    // as an act, it held the character still on every later line until its next act (2026-11-22).
    const isIdle = /__default$/i.test(name);
    this.busy = (this.busy || 0) + 1;
    let exit, m, w, idle;
    try {
      // the state the controller goes to after this one (tools/extract_motion_graph.py); without a graph entry, <name>_w
      exit = isIdle ? null : await nextState(this.id, name);
      [m, w, idle] = await Promise.all([isIdle ? null : this.motion(name),
        exit ? this.motion(`AC_${this.id}_${exit[0]}`) : null,
        this.act ? null : this.motion(`AC_${this.id}_act_normal_w`)]);
    } finally { this.busy--; }
    if (seq !== this.seq) return;                      // a later play / idle (or a direct set: seq++) wins
    if (!this.act && idle) { this.act = idle; this.actT = 0; }     // a card that just came on: from its default state
    // No such motion, or AC_<id>__default (the idle state): the state stays as it is. It
    // used to return before the line above, so a card whose idle() this call superseded (its load still running: taps
    // fast-forwarding the swap) was left with no state at all and stood frozen in its default pose.
    if (!m) return;
    this.fade = this.act && fade > 0 ? { m: this.act, t: this.actT, el: 0, dur: fade } : null;
    this.act = m; this.actNext = w; this.actT = 0;
    this.actExit = exit ? exit[1] : ACT_EXIT; this.actBlend = exit ? exit[2] : LOOP_FADE;
  }

  // the controller's default state: the idle loop (act_normal_w), set without a fade
  async idle() {
    const seq = ++this.seq;
    this.act = null; this.actNext = null; this.fade = null;      // what it played when last shown is gone
    this.clearFace();
    this.busy = (this.busy || 0) + 1;
    let m;
    try { m = await this.motion(`AC_${this.id}_act_normal_w`); } finally { this.busy--; }
    if (m && seq === this.seq) { this.act = m; this.actNext = null; this.actT = 0; this.fade = null; }
    return !!m;
  }

  // the face layer (see the header): a face_* clip at weight 1 over the act, then its layer-1 exit loop (motion_graph.json:
  // face_ikaru02/03 -> face_ikaru_w, etc.). Crossfades smoothly from any already-active face instead of snapping to neutral.
  async playFace(name, fade = ACT_FADE) {
    if (this.ownPrefix && name.startsWith(this.ownPrefix)) name = `AC_${this.id}_` + name.slice(this.ownPrefix.length);
    const low = name.toLowerCase();
    // already holding the same face or its _w loop: keep steady instead of restarting from t=0
    if (this.face && (this.faceName === low || this.faceName === low + '_w' || (low.endsWith('_w') && this.face.nextName === low && !this.face.next))) return;
    const seq = ++this.faceSeq;
    const exit = await nextFaceState(this.id, name);
    const nextName = exit ? `AC_${this.id}_${exit[0]}` : null;
    const [m, w] = await Promise.all([this.motion(name), nextName ? this.motion(nextName) : null]);
    if (seq !== this.faceSeq || !m) return;
    const prev = this.face;
    if (prev && fade > 0 && !this.instant) {
      this.faceFade = { m: prev.m, t: prev.t, el: 0, dur: fade };
    } else {
      this.faceFade = null;
    }
    this.faceName = low;
    this.face = {
      m, next: w, nextName: nextName ? nextName.toLowerCase() : null,
      exit: exit ? exit[1] : ACT_EXIT, blend: exit ? exit[2] : LOOP_FADE,
      t: 0, el: (this.instant || prev) ? fade : 0, fade,
    };
  }

  // Motion.PlayMotion's ClearLayerWeight: the face layer back to weight 0 (the option layer is not cleared)
  clearFace() { this.faceSeq++; this.face = null; this.faceFade = null; this.faceName = null; }

  // the option layer (2026-11-24): a name containing "option" (AC_<id>_option01_off, AC_subaru_prison01_face_option05_off)
  // goes to the controller's 'option' layer, which ClearLayerWeight never resets, so it holds across lines until the
  // same option is switched again (docs/notes/face-gaps-investigation.md: each clip is one PartOpacity curve, e.g. the
  // prisoners' collar). Faded in over 0.25 s like the other Any State transitions; held at the clip's last frame.
  async playOption(name, fade = ACT_FADE) {
    if (this.ownPrefix && name.startsWith(this.ownPrefix)) name = `AC_${this.id}_` + name.slice(this.ownPrefix.length);
    const key = name.replace(/_(on|off)$/i, '');
    if (this.options?.get(key)?.name === name) return;     // already in that state: no new fade
    const m = await this.motion(name);
    if (!m) return;
    (this.options ??= new Map()).set(key, { name, m, el: this.instant ? fade : 0, fade });
  }

  motion(name) { return loadMotion(`/live2d/${this.id}/motions/${name}.motion3.json`); }

  // talk for `seconds` of game time (text), or while a voice plays (seconds = null)
  async startTalk(seconds, voiceLevel = null) {
    const m = await loadMotion(`/live2d/${this.id}/motions/AC_${this.id}_face_talk_normal.motion3.json`)
      || await loadMotion(`/live2d/${this.id}/motions/AC_${this.id}_face_talk_large.motion3.json`);
    this.talk = m; this.talkT = 0;
    this.talkUntil = seconds == null ? Infinity : seconds;
    this.voiceLevel = voiceLevel;
    this.lip.reset();
  }

  stopTalk() { this.talk = null; this.voiceLevel = null; this.lipValue = 1; }

  applyLayers() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000) * (this.timeScale ?? 1);   // 0 freezes (detection renders)
    this.last = now;
    this.dt = dt;
    this.P.values.set(this.P.defaultValues);          // un-animated parameters fall back to defaults
    this.parts.opacities.set(this.partDefaults);      // un-animated parts fall back to defaults
    const apply = vals => {
      for (const c of vals) {
        if (c.target === 'Parameter') {
          const i = this.pIndex.get(c.id);
          if (i != null) this.P.values[i] = c.value;
        } else if (c.target === 'PartOpacity') {
          const i = this.partIndex.get(c.id);
          if (i != null) this.parts.opacities[i] = c.value;
        }
      }
    };
    // A model left with no state stands frozen in its default pose: an idle whose motion request failed (loadMotion gives
    // null when the server is busy, as when rapid taps start many model loads at once) or a play that superseded it and
    // threw. With nothing loading, it goes back to its idle loop (at most once a second; not in detection renders).
    if (!this.act && !this.busy && !this.instant && this.timeScale !== 0 && now - (this.healAt || 0) > 1000) {
      this.healAt = now;
      this.idle();
    }
    if (this.act) {
      this.actT += dt;
      const exit = this.instant ? 1 : (this.actExit ?? ACT_EXIT);
      if (this.actNext && this.actT >= this.act.duration * exit) {      // gesture (nearly) done: on to the next state
        this.fade = this.instant ? null : { m: this.act, t: this.actT, el: 0, dur: this.actBlend ?? LOOP_FADE };
        this.actT -= this.act.duration * exit;
        this.act = this.actNext;
        this.actNext = null;
      }
      if (this.fade) {
        // a transition: both states advance; the pose is the old one's, moved towards the new one's by the elapsed share
        const f = this.fade;
        f.t += dt; f.el += dt;
        apply(f.m.sample(f.t));
        const pv = this.P.values.slice(), po = this.parts.opacities.slice();
        this.P.values.set(this.P.defaultValues);
        this.parts.opacities.set(this.partDefaults);
        apply(this.act.sample(this.actT));
        const w = Math.min(1, f.el / f.dur);
        for (let i = 0; i < pv.length; i++) this.P.values[i] = pv[i] + (this.P.values[i] - pv[i]) * w;
        for (let i = 0; i < po.length; i++) this.parts.opacities[i] = po[i] + (this.parts.opacities[i] - po[i]) * w;
        if (w >= 1) this.fade = null;
      } else apply(this.act.sample(this.actT));
    }
    if (this.face) {
      const f = this.face;
      f.t += dt; f.el += dt;
      const exit = this.instant ? 1 : (f.exit ?? ACT_EXIT);
      if (f.next && f.t >= f.m.duration * exit) {
        this.faceFade = this.instant ? null : { m: f.m, t: f.t, el: 0, dur: f.blend ?? LOOP_FADE };
        f.t -= f.m.duration * exit;
        f.m = f.next;
        f.next = null;
        if (f.nextName) this.faceName = f.nextName;
      }
      const w = f.fade > 0 ? Math.min(1, f.el / f.fade) : 1;
      const blendOver = (vals, weight) => {
        for (const c of vals) {
          if (c.target === 'Parameter') {
            const i = this.pIndex.get(c.id);
            if (i != null) this.P.values[i] += (c.value - this.P.values[i]) * weight;
          } else if (c.target === 'PartOpacity') {
            const i = this.partIndex.get(c.id);
            if (i != null) this.parts.opacities[i] += (c.value - this.parts.opacities[i]) * weight;
          }
        }
      };
      if (this.faceFade) {
        const ff = this.faceFade;
        ff.t += dt; ff.el += dt;
        const bw = ff.dur > 0 ? Math.min(1, ff.el / ff.dur) : 1;
        const pv = this.P.values.slice(), po = this.parts.opacities.slice();
        blendOver(ff.m.sample(ff.t), w);
        const av = this.P.values.slice(), ao = this.parts.opacities.slice();
        this.P.values.set(pv); this.parts.opacities.set(po);
        blendOver(f.m.sample(f.t), w);
        for (let i = 0; i < av.length; i++) this.P.values[i] = av[i] + (this.P.values[i] - av[i]) * bw;
        for (let i = 0; i < ao.length; i++) this.parts.opacities[i] = ao[i] + (this.parts.opacities[i] - ao[i]) * bw;
        if (bw >= 1) this.faceFade = null;
      } else {
        blendOver(f.m.sample(f.t), w);
      }
    }
    for (const o of this.options?.values() ?? []) {
      o.el += dt;
      const w = o.fade > 0 ? Math.min(1, o.el / o.fade) : 1;
      for (const c of o.m.sample(o.m.duration)) {
        if (c.target === 'Parameter') {
          const i = this.pIndex.get(c.id);
          if (i != null) this.P.values[i] += (c.value - this.P.values[i]) * w;
        } else if (c.target === 'PartOpacity') {
          const i = this.partIndex.get(c.id);
          if (i != null) this.parts.opacities[i] += (c.value - this.parts.opacities[i]) * w;
        }
      }
    }
    if (this.talk) {
      this.talkT += dt;
      if (this.talkT > this.talkUntil) this.stopTalk();
      else this.talkMouth(this.talk, this.talkT);
    }
    // detection: the talk layer at talk time override.talk (motion_run.js variant t; talkClip loaded by the run)
    if (this.override?.talk != null && this.talkClip) this.talkMouth(this.talkClip, this.override.talk);
  }

  // the talk layer (LipMotion.SetAnimKey: layer weight 1 at once, trigger talk_normal): an override layer whose Any State
  // transition crossfades from face_talk_off (mouth 0) to face_talk_normal over TALK_FADE; at the end (StopAnim, trigger
  // talk_off) the weight drops to 0 at once and the act's mouth is back
  talkMouth(m, t) {
    const w = Math.min(1, t / TALK_FADE);
    for (const c of m.sample(t)) {
      if (c.target !== 'Parameter' || !/Mouth/i.test(c.id)) continue;
      const i = this.pIndex.get(c.id);
      if (i != null) this.P.values[i] = c.value * w;
    }
  }

  applyEffects() {
    const dt = this.dt || 0;
    const V = this.P.values;
    if (this.voiceLevel) this.lipValue = this.lip.update(this.voiceLevel(), dt);
    const mi = this.pIndex.get('ParamMouthOpenY');
    if (mi != null && this.talk && this.voiceLevel) V[mi] *= this.lipValue;
    const b = this.blink.update(dt);
    for (const id of ['ParamEyeLOpen', 'ParamEyeROpen']) {
      const i = this.pIndex.get(id);
      if (i != null) V[i] *= b * (this.override?.eye ?? 1);
    }
    // detection (D6 noise pass): the eyes and mouth as unknowns, {eye: 0..1 multiplier, mouth: minimum opening}
    if (mi != null && this.override?.mouth != null) V[mi] = Math.max(V[mi], this.override.mouth);
    // fidelity (fidelity.js &pfit=1): additive parameter offsets {id: delta}, clamped to the parameter's range
    if (this.override?.set) {
      for (const [id, v] of Object.entries(this.override.set)) {
        const i = this.pIndex.get(id);
        if (i != null) V[i] = v;
      }
    }
    if (this.override?.add) {
      const lo = this.P.minimumValues, hi = this.P.maximumValues;
      for (const [id, dv] of Object.entries(this.override.add)) {
        const i = this.pIndex.get(id);
        if (i != null) V[i] = Math.min(hi[i], Math.max(lo[i], V[i] + dv));
      }
    }
  }
}
