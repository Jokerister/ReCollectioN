// D6 (2026-11-17): the motion run (`run.mjs detect "motions=traj&placement=keep&out=motions_d6.json"`).
// A sighting (a line in one recording, with the card on screen) is scored against these hypotheses:
//   act <a>  rendered at the line's moments + the source's offset (motion_traj.js: game time = speed x recording time)
//   idle     the idle loop, rendered on a LOOP_STEP phase grid, at its best phase
//   carry    the previous line's decision continuing (same card, the line before in the same recording: elapsed game
//            time); after an idle line, the idle score
//   loop     every act's loop at its best phase, only where the previous line is unknown
// Scoring variants, all from the same renders (each kept, so the choice is made offline in motion_traj.py). Each
// moment's score is the mean correlation of the face and the card region of the recording and the render:
//   v0   as rendered (the production design)
//   b    both images blurred (5x5 box at compare size) first: compression smears fine detail, poses differ coarser
//   cn   each colour channel normalised on its own: a per-recording gain per channel (tone, white balance) cancels
//   n    eyes and mouth as unknowns: each candidate also rendered with the eyes closed and the mouth open (4 states),
//        the best state per moment (blinks and lip-sync have no phase we could know)
//   a    the recording's crop aligned once per sighting (shift and zoom, coordinate search on the best act's score)
//   all  b + cn + n + a
//   face (every variant, 2026-11-20) the best act also rendered with each face motion no act covers (face_<x> with no
//        act_<x>: face_doya's wink, face_kanrui's tears, ...) on the face layer from the act's start: the client gives
//        the face layer weight only for a face_ name in the line's motion entry (Motion.PlayMotion), as the original data
//        did on lines such as 1005:4 (docs/notes/straightbet-speed.md). out[v].face = {name, gain: over the act alone}
//   t    the client's talk layer (LipMotion.PlayForText, client-spec): on an unvoiced line the speaking card's mouth is
//        face_talk_normal (faded in over 0.25 s from closed) for CalcTalkTime = max(0.1 x chars, 0.5) / time scale game
//        seconds from the line's start, then the act's mouth again. Moments in that window are rendered with it.
// (The pixel-weighted and mean-deviation scores of the first coverage pass gave nothing on story footage and are gone.)
// Modes:
//   files (default)  rebuilt sections in scenario order: the line's reference sighting, or every sighting of the line
//                    (&sightings=all; the previous line per recording comes from that recording's timeline)
//   &set=<json>      the entries of /data/<json> (motion_traj.py set ...), in sequences (entry.run, else the video);
//                    every variant, with each hypothesis's per-moment scores (`km`)
// Output archive/detect/<out>: files: {file: [{scenario_id, card, sightings: [{video, t, v: {variant: {best, lead,
// hyps}}}]}]}; set: {entries: [{...entry, v: {...}}]}.
import { vec, dot, CARD_REGION, FACE_REGION, SW, SH } from './detect.js';
import { speedOf, offsetOf, clientFramed, CARD_ON, LOOP_STEP, chain, poseAt, moments, MOTION_G, LATE_G } from './motion_traj.js';
import { frameStats } from './frames.js';
import * as PIXI from 'pixi.js';
import { W, H, CLIENT_FRAME, KR_FRAME, newerFrame, family, talkTime } from './stage.js';

const NONE = ['carry', 'idle', 'loop'];
const FACE_EXIT = 0.9, FACE_FADE = 0.25;     // a face clip leaves for its _w loop at 0.9 (as the acts); weight ramps 0.25 s
// the face motions of a model that no act covers (the face layer's own expressions)
export function extraFaces(list, id) {
  const acts = new Set(list.filter(m => m.includes('_act_') && !m.endsWith('_w')).map(m => m.split('_act_')[1]));
  return list.filter(m => m.includes('_face_') && !m.endsWith('_w')).map(m => m.split('_face_')[1])
    .filter(f => !acts.has(f) && !/^(talk|cheek|option)/.test(f)).map(f => `face_${f}`);
}
// the face layer at game time g of a face motion started with the act: {m, w} -> Animator.face
const facePose = (f, g) => {
  const cut = f.m.duration * FACE_EXIT;
  return g < cut || !f.w ? { m: f.m, next: null, t: Math.max(0, g), el: Math.max(0, g), fade: FACE_FADE }
    : { m: f.w, next: null, t: g - cut, el: g, fade: FACE_FADE };
};
const cls = k => (NONE.includes(k) ? 'none' : k);
const STATES = [{}, { eye: 0 }, { mouth: 0.6 }, { eye: 0, mouth: 0.6 }];   // nuisance states of eyes and mouth (n, all)

// the best hypothesis and its lead over the best one of another class ('none': carry, idle and loop are one class)
export function decide(hyps) {
  const order = Object.entries(hyps).sort((p, q) => q[1] - p[1]);
  const [best, top] = order[0];
  const other = order.find(([k]) => cls(k) !== cls(best));
  return { best, lead: top - (other ? other[1] : -2), order };
}

// a 5x5 box blur of an RGBA buffer at compare size (separable)
function blur(px) {
  const a = new Float32Array(SW * SH * 4), out = new Uint8ClampedArray(SW * SH * 4);
  for (let y = 0; y < SH; y++) {
    for (let x = 0; x < SW; x++) {
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let d = -2; d <= 2; d++) { const xx = x + d; if (xx >= 0 && xx < SW) { s += px[(y * SW + xx) * 4 + c]; n++; } }
        a[(y * SW + x) * 4 + c] = s / n;
      }
    }
  }
  for (let y = 0; y < SH; y++) {
    for (let x = 0; x < SW; x++) {
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let d = -2; d <= 2; d++) { const yy = y + d; if (yy >= 0 && yy < SH) { s += a[(yy * SW + x) * 4 + c]; n++; } }
        out[(y * SW + x) * 4 + c] = s / n;
      }
      out[(y * SW + x) * 4 + 3] = 255;
    }
  }
  return out;
}
// vec() with each colour channel normalised on its own (then scaled so a dot product stays within -1..1)
function vecCN(px, region) {
  const v = vec(px, region);
  const n = [0, 0, 0];
  for (let i = 0; i < v.length; i++) n[i % 3] += v[i] * v[i];
  for (let c = 0; c < 3; c++) n[c] = Math.sqrt(n[c] * 3) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n[i % 3];
  return v;
}
// the features of one image, per kind: plain, blurred, channel-normalised, both
function feats(px, kinds) {
  const out = {};
  const b = kinds.some(k => k === 'b' || k === 'bcn') ? blur(px) : null;
  for (const k of kinds) {
    const src = k === 'b' || k === 'bcn' ? b : px;
    const f = k === 'cn' || k === 'bcn' ? vecCN : vec;
    out[k] = [f(src, FACE_REGION), f(src, CARD_REGION)];
  }
  return out;
}
const sim = (t, r) => (dot(t[0], r[0]) + dot(t[1], r[1])) / 2;

export async function motionTraj({ app, stage, rt, rec, models, status, runT0 }) {
  const params = new URLSearchParams(location.search);
  const evalMode = !!params.get('set');
  // the per-recording calibration (archive/detect/motion_calib.json, copied to /data/): the crop shift and zoom fitted on
  // many lines of each recording (&calib=fit below). Production applies it when &calib=use; evaluation adds variant c.
  const calib = params.get('calib') === 'use' || evalMode
    ? await fetch('/data/motion_calib.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})) : {};
  const VARIANTS = params.get('vs') ? params.get('vs').split(',')
    : evalMode ? ['v0', 'b', 'cn', 'n', 'a', 'all', ...(Object.keys(calib).length ? ['c'] : [])] : [params.get('calib') === 'use' ? 'c' : 'v0'];
  const need = k => VARIANTS.includes(k);
  const refs = new Map();
  const timeline = video => {
    if (!refs.has(video)) {
      refs.set(video, fetch(`/data/reference/${video}.json`).then(r => r.json())
        .then(j => new Map(j.lines.map((l, i) => [l.t.toFixed(2), { end: l.end, i }]))).catch(() => new Map()));
    }
    return refs.get(video);
  };
  let renders = 0;
  // &ss=1: render as the client does, at the stage's full 1080 x 1440, then scale down smoothly to compare size
  // (renderer fidelity: straight renders at compare size alias the model's outlines). Pair with &smooth=high, so the
  // recording frames are scaled down the same way (detect.js Recording).
  const SS = params.get('ss') === '1';
  let rtFull = null, dctx = null;
  // &ssres=r renders at r x the full size (0.5: 540 x 720), a cheaper middle ground
  const SR = +(params.get('ssres') || 1);
  const RW = Math.round(W * SR), RH = Math.round(H * SR);
  if (SS) {
    stage.root.scale.set(SR, SR);
    stage.cardFilter.uniforms.screenH = RH;
    rtFull = PIXI.RenderTexture.create({ width: RW, height: RH });
    const down = document.createElement('canvas');
    down.width = SW; down.height = SH;
    dctx = down.getContext('2d', { willReadFrequently: true });
    dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = 'high';
  }
  const grabRender = () => {
    if (!SS) { app.renderer.render(stage.root, { renderTexture: rt }); return app.renderer.extract.pixels(rt); }
    app.renderer.render(stage.root, { renderTexture: rtFull });
    dctx.clearRect(0, 0, SW, SH);
    dctx.drawImage(app.renderer.extract.canvas(rtFull), 0, 0, RW, RH, 0, 0, SW, SH);
    return dctx.getImageData(0, 0, SW, SH).data;
  };
  // the talk window (variant t): game seconds the card mouths the line, or null (voiced, someone else speaks, unknown)
  const speakers = need('t') ? await fetch('/data/speakers.json').then(r => r.json()).catch(() => ({})) : {};
  const sections = new Map();
  const lineOf = async (file, sid) => {
    // set entries name the capture (cal_cards, mlong_x1); the mlong captures play cal_mlong / cal_mlong5
    const f = /\.json$/.test(file) ? file : `${{ mlong_x1: 'cal_mlong', mlong_x5: 'cal_mlong5' }[file] || file}.json`;
    if (!sections.has(f)) sections.set(f, fetch(`/data/scenario/${f}`).then(r => r.json()).then(ls => new Map(ls.map(x => [x.scenario_id, x]))).catch(() => new Map()));
    return (await sections.get(f)).get(sid);
  };
  const talkOf = (x, card, speed) => {
    if (!x || /advs_/.test(x.voice || '')) return null;     // only a story clip blocks it (a vo_adv cue: PlayForText, D7)
    const chars = (x.msg_text || '').replace(/<br>/gi, '\n').replace(/<[^>]*>/g, '').length;
    let talks;
    if (x._src && x._src.kind !== 'client') {
      // rebuilt lines: the speaker's card mouths it (player.js)
      const sp = speakers[x.msg_character];
      talks = !!sp && family(sp) === family(card);
    } else {
      // server data / real-client calibration sections: talk_chara entry i for character i (ADVUtil.PlayLipMotion)
      const cast = (x.character || '').split('\n').map(c => c.trim()).filter(Boolean);
      const i = cast.findIndex(c => c.toLowerCase().includes(card));
      talks = i >= 0 && (x.talk_chara || '').split('\n')[i]?.trim() === '1';
    }
    return talks ? talkTime(chars, speed) : null;
  };
  // one render's features: the plain pose (every kind), and in evaluation the eye / mouth states (v0 and bcn kinds)
  // tk: the talk layer's time at this render (variant t), or null; onlyTalk: just that render (the loops' talk grid)
  const render = (a, segs, g, tk = null, onlyTalk = false, face = null) => {
    poseAt(a, segs, g);
    a.face = face ? facePose(face, g) : null;
    const shot = (o, kinds) => {
      a.override = o;
      stage.current.model.update(1);
      renders++;
      return feats(grabRender(), kinds);
    };
    if (onlyTalk) { const talk = shot({ talk: tk }, ['v0']); a.override = null; return { talk }; }
    const kinds = ['v0', ...(need('b') ? ['b'] : []), ...(need('cn') ? ['cn'] : []), ...(need('all') ? ['bcn'] : [])];
    const base = shot(null, kinds);
    const states = need('n') || need('all') ? [base, ...STATES.slice(1).map(o => shot(o, ['v0', 'bcn']))] : [base];
    const talk = need('t') && tk != null ? shot({ talk: tk }, ['v0']) : null;
    a.override = null;
    return { base, states, talk };
  };

  // one sighting: {video, t, end, card, bg}; prev[variant] = {t, t0, card, state} of the line before in this recording
  // (undefined: unknown; {card: null}: no card, so this one comes on)
  async function score(s, prev) {
    const id = s.card;
    const speed = speedOf(s.video);
    const ms = moments(s.t, s.end, speed);
    if (!ms.length) return null;
    // the card has just come on (the line before in this recording showed another card, or none): CARD_ON more
    const p0 = prev?.[VARIANTS[0]];
    const on = !!p0 && p0.card !== id;
    const g = ms.map(m => m.g + offsetOf(s.video) + (on ? CARD_ON : 0));
    const K = g.length;
    // variant t: the talk layer's time at moment k (the talk starts with the line's motion), or null outside the window
    const tw = need('t') ? talkOf(s.line, id, speed) : null;
    const tkOf = k => (tw != null && g[k] >= 0 && g[k] < tw ? g[k] : null);
    // the scene's framing: straightbet's client and the real client zoom the background 1/0.9 (CLIENT_FRAME), the
    // くりあ recordings' older client does not (KR_FRAME); cards keep their size in both (stage.js, S4 9901 fit).
    // &framing=kr renders every sighting in KR_FRAME, as detection did before.
    const frame = params.get('framing') !== 'kr' && clientFramed(s.video) ? newerFrame(s.video) : KR_FRAME;
    if (stage.frame !== frame) stage.setFraming(frame);
    // the recording: stored frames are kept to crop again for the alignment
    const shots = [];
    for (const m of ms) shots.push(await rec.stored(s.video, m.r));
    const plain = [];
    for (const [k, m] of ms.entries()) plain.push(shots[k] ? rec.crop(shots[k]) : await rec.frame(s.video, m.r));
    const T = plain.map(px => feats(px, ['v0', ...(need('b') ? ['b'] : []), ...(need('cn') ? ['cn'] : []), ...(need('all') ? ['bcn'] : [])]));
    // the recording's calibrated crop (variant c)
    const cal = calib[s.video];
    const TC = need('c') ? shots.map((sh, k) => (sh && cal ? feats(rec.crop(sh, cal.z, cal.sx, cal.sy), ['v0']) : T[k])) : null;
    if (s.bg) await stage.setBackground(s.bg);
    await stage.reloadCharacter(id);              // a fresh instance per sighting (Stage.reloadCharacter)
    stage.place();
    const a = stage.animator;
    a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
    a.talkClip = tw != null ? await a.motion(`AC_${id}_face_talk_normal`) : null;
    const chains = {}, actR = {};
    for (const m of models[id].filter(m => m.includes('_act_') && !m.endsWith('_w'))) {
      const st = m.replace(new RegExp(`^ac_${id}_`), '');
      const segs = await chain(id, st);
      if (segs) { chains[st] = segs; actR[st] = g.map((gg, k) => render(a, segs, gg, tkOf(k))); }
    }
    if (!Object.keys(chains).length) { shots.forEach(x => x?.img.close()); return null; }
    // alignment (a, all): shift / zoom of the recording's crop that maximises the best act's mean v0 score
    let TA = T;
    if ((need('a') || need('all')) && shots.every(Boolean)) {
      const bestAct = TT => Math.max(...Object.values(actR).map(R => R.reduce((s2, r, k) => s2 + sim(TT[k].v0, r.base.v0), 0) / K));
      let cur = { sx: 0, sy: 0, z: 1 }, curS = bestAct(T);
      const tryA = c => {
        const TT = shots.map(sh => feats(rec.crop(sh, c.z, c.sx, c.sy), ['v0', 'bcn']));
        const sc = bestAct(TT);
        if (sc > curS) { curS = sc; cur = c; TA = TT; }
      };
      for (const step of [8, 3]) {
        for (const d of [-step, step]) tryA({ ...cur, sx: cur.sx + d });
        for (const d of [-step, step]) tryA({ ...cur, sy: cur.sy + d });
      }
      for (const z of [0.97, 1.03]) tryA({ ...cur, z: cur.z * z });
      s.align = cur;
    }
    shots.forEach(x => x?.img.close());
    // all variants' scores of one render at moment k (talk: the render with the talk layer, where moment k talks)
    const sims = (r, k, talk = r.talk) => {
      const out = { v0: sim(T[k].v0, r.base.v0) };
      if (need('t')) out.t = talk ? sim(T[k].v0, talk.v0) : out.v0;
      if (need('b')) out.b = sim(T[k].b, r.base.b);
      if (need('cn')) out.cn = sim(T[k].cn, r.base.cn);
      if (need('n')) out.n = Math.max(...r.states.map(st => sim(T[k].v0, st.v0)));
      if (need('a')) out.a = sim(TA[k].v0, r.base.v0);
      if (need('all')) out.all = Math.max(...r.states.map(st => sim(TA[k].bcn, st.bcn)));
      if (need('c')) out.c = sim(TC[k].v0, r.base.v0);
      return out;
    };
    const perMoment = R => R.map((r, k) => sims(r, k));                 // [k] -> {variant: score}
    const meanOf = (pm, v) => pm.reduce((x, m) => x + m[v], 0) / pm.length;
    // a loop at its best phase per variant: per-moment scores at that phase
    const grid = async st => {
      const segs = await chain(id, st);
      if (segs?.length !== 1) return null;
      const dur = segs[0].m.duration, n = Math.max(1, Math.round(dur / LOOP_STEP)), d = dur / n;
      const R = Array.from({ length: n }, (_, j) => render(a, segs, j * d));
      // variant t: each phase also with the talk layer at each talking moment's time
      const TK = need('t') && tw != null ? Array.from({ length: n }, (_, j) => g.map((_, k) => (tkOf(k) != null ? render(a, segs, j * d, tkOf(k), true).talk : null))) : null;
      return { d, R, TK };
    };
    const loopPM = lp => {
      const S = lp.R.map((r, j) => g.map((_, k) => sims(r, k, lp.TK?.[j][k] ?? null)));
      const n = lp.R.length, out = {};
      for (const v of VARIANTS) {
        let best = null;
        for (let p = 0; p < n; p++) {
          // (a negative game time, from an offset below -0.3, wraps to the loop's end)
          const pm = g.map((gg, k) => S[(((p + Math.round(gg / lp.d)) % n) + n) % n][k][v]);
          const m = pm.reduce((x, y) => x + y, 0) / K;
          if (!best || m > best.m) best = { m, pm };
        }
        out[v] = best.pm;
      }
      return out;
    };
    const base = {};                                    // hypothesis -> {variant: [per-moment scores]}
    for (const [st, R] of Object.entries(actR)) {
      const pm = perMoment(R);
      base[st] = Object.fromEntries(VARIANTS.map(v => [v, pm.map(m => m[v])]));
    }
    // no motion evidence (2026-11-22): every act scores the same, because all the moments fall before the acts part (a
    // line tapped through in 0.5 s at x1 has one moment, at game time 0, where every act's chain is on its first frame;
    // 1006:58). Such a sighting is skipped, as one without frames: its line takes its other sightings' decision
    const am = Object.keys(actR).map(st => base[st][VARIANTS[0]].reduce((x, y) => x + y, 0) / K);
    if (am.length > 1 && Math.max(...am) - Math.min(...am) < 1e-6) return null;
    const idle = await grid('act_normal_w');
    if (idle) base.idle = loopPM(idle);
    // faces (see the header): on the act scoring best per variant, each extra face; the best one and its gain
    const faceOut = {};
    if (params.get('faces') !== '0') {
      const names = extraFaces(models[id], id);
      const mean = arr => arr.reduce((x, y) => x + y, 0) / arr.length;
      const bestActOf = v => Object.keys(actR).reduce((p, q) => (!p || mean(base[q][v]) > mean(base[p][v]) ? q : p), null);
      const acts = new Set(VARIANTS.map(bestActOf));
      // a face changes only the face: it is chosen on the face region alone (fs: plain features, face region), and
      // its gain there is the decision's; gain (face + card, the act's own measure) is kept for reference
      const fs = R => mean(R.map((r, k) => dot(T[k].v0[0], r.base.v0[0])));
      const faceR = {};
      for (const st of acts) {
        faceR[st] = fs(actR[st]);
        for (const f of names) {
          const [m, w] = await Promise.all([a.motion(`AC_${id}_${f}`), a.motion(`AC_${id}_${f}_w`)]);
          if (!m) continue;
          const R = g.map((gg, k) => render(a, chains[st], gg, tkOf(k), false, { m, w }));
          const pm = perMoment(R);
          faceR[`${st}|${f}`] = { ...Object.fromEntries(VARIANTS.map(v => [v, mean(pm.map(x => x[v]))])), fs: fs(R) };
        }
      }
      a.face = null;
      for (const v of VARIANTS) {
        const st = bestActOf(v), ref = mean(base[st][v]);
        let best = null;
        for (const f of names) {
          const r = faceR[`${st}|${f}`];
          if (r && (!best || r.fs > best.fs)) best = { name: f, fs: r.fs, s: r[v] };
        }
        if (best) faceOut[v] = { act: st, name: best.name, gain: +(best.fs - faceR[st]).toFixed(4), mixed: +(best.s - ref).toFixed(4) };
      }
    }
    let loopAll = null;
    const out = {};
    for (const v of VARIANTS) {
      const km = Object.fromEntries(Object.entries(base).map(([h, sc]) => [h, sc[v]]));
      const p = prev?.[v];
      if (p && p.card === id && p.state === 'idle') km.carry = km.idle;
      else if (p && p.card === id && p.state && chains[p.state]) {
        const el = (s.t - p.t0) * speed;
        km.carry = g.map((gg, k) => sims(render(a, chains[p.state], el + gg, tkOf(k)), k)[v]);
      } else if (!p || (p.card === id && !p.state)) {
        // the previous line is unknown (or a loop of unknown phase): any act's loop at its best phase
        if (!loopAll) {
          loopAll = Object.fromEntries(VARIANTS.map(x => [x, null]));
          for (const st of new Set(Object.values(chains).map(c => c[c.length - 1].state))) {
            const lp = st === 'act_normal_w' ? idle : await grid(st);
            if (!lp) continue;
            const b = loopPM(lp);
            for (const x of VARIANTS) {
              const m = b[x].reduce((q, y) => q + y, 0) / K;
              if (!loopAll[x] || m > loopAll[x].m) loopAll[x] = { m, pm: b[x] };
            }
          }
        }
        if (loopAll[v]) km.loop = loopAll[v].pm;
      }
      // (a different card on the line before: this one has just come on, so only its idle loop stands for "no new act")
      const hyps = Object.fromEntries(Object.entries(km).map(([h, pm]) => [h, pm.reduce((x, y) => x + y, 0) / K]));
      const { best, lead, order } = decide(hyps);
      out[v] = { best, lead: +lead.toFixed(4), hyps: Object.fromEntries(order.map(([k, x]) => [k, +x.toFixed(4)])) };
      if (faceOut[v]) out[v].face = faceOut[v];
      if (evalMode) out[v].km = Object.fromEntries(Object.entries(km).map(([h, pm]) => [h, pm.map(x => +x.toFixed(4))]));
    }
    return out;
  }
  // what plays on the next line, per variant
  const next = (res, s, prev) => Object.fromEntries(VARIANTS.map(v => {
    const { best } = res[v];
    const p = prev?.[v];
    if (best === 'idle') return [v, { t: s.t, t0: s.t, card: s.card, state: 'idle' }];
    if (best === 'carry') return [v, { ...p, t: s.t }];
    if (best === 'loop') return [v, { t: s.t, card: s.card, state: null }];
    return [v, { t: s.t, t0: s.t, card: s.card, state: best }];
  }));
  const noCard = Object.fromEntries(VARIANTS.map(v => [v, { card: null }]));

  const name = params.get('out') || 'motions_d6.json';
  const save = body => fetch(`/__save?name=${name}`, { method: 'POST', body: JSON.stringify(body) });
  if (params.get('sheet')) {
    // a look at decisions (2026-11-18): for each entry of /data/<sheet> ({video, t, card, bg, picks: [hypothesis, ...]}),
    // the recording at two moments (game 0.8 and 1.8 s) and each pick rendered there (an act's chain, else the idle loop
    // at that time). Output {entries: [{...entry, g, imgs: [[recording, pick 1, ...] per moment] as PNG data URLs}]};
    // analysis/scripts/motion_sheet.py draws the sheet.
    const list = await (await fetch(`/data/${params.get('sheet')}`)).json();
    const cv = document.createElement('canvas');
    cv.width = SW; cv.height = SH;
    const cx = cv.getContext('2d');
    const png = px => { cx.putImageData(new ImageData(new Uint8ClampedArray(px), SW, SH), 0, 0); return cv.toDataURL('image/png'); };
    const entries = [];
    for (const [n, e] of list.entries()) {
      status(`sheet ${n + 1}/${list.length}`);
      const speed = speedOf(e.video);
      const tl = (await timeline(e.video)).get(e.t.toFixed(2));
      const ms = moments(e.t, tl?.end, speed).filter((_, k) => k === 2 || k === 5);
      if (!ms.length) continue;
      const frame = params.get('framing') !== 'kr' && clientFramed(e.video) ? newerFrame(e.video) : KR_FRAME;
      if (stage.frame !== frame) stage.setFraming(frame);
      if (e.bg) await stage.setBackground(e.bg);
      await stage.reloadCharacter(e.card);
      stage.place();
      const a = stage.animator;
      a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
      const idle = await chain(e.card, 'act_normal_w');
      const segsOf = {};
      for (const p of e.picks) segsOf[p] = p.startsWith('act_') ? await chain(e.card, p) : idle;
      const imgs = [];
      for (const m of ms) {
        const shot = await rec.stored(e.video, m.r);
        const row = [png(shot ? rec.crop(shot) : await rec.frame(e.video, m.r))];
        shot?.img.close();
        const g = m.g + offsetOf(e.video);
        for (const p of e.picks) {
          const segs = segsOf[p];
          if (!segs) { row.push(null); continue; }
          const gg = p.startsWith('act_') ? Math.max(0, g) : ((g % segs[0].m.duration) + segs[0].m.duration) % segs[0].m.duration;
          poseAt(a, segs, gg);
          a.override = null;
          stage.current.model.update(1);
          renders++;
          row.push(png(grabRender()));
        }
        imgs.push(row);
      }
      entries.push({ ...e, g: ms.map(m => m.g), imgs });
    }
    await save({ entries });
  } else if (params.get('variants') === '1') {
    // act variants (2026-11-18): per card of the rebuilt sections, every act's chain rendered at the moments' game times
    // (MOTION_G then LATE_G) plus each source's offset, in that source's framing, over the card's most frequent
    // background; per act pair and moment the v0 similarity of the two renders (the matcher's own feature space).
    // motion_variants.py turns this into groups of acts the matcher cannot tell apart. Output {card: {bg, srcs:
    // {kr|sb: {g, acts, sim: {"a|b": [per moment]}}}}}.
    const index = await (await fetch('/data/index.json')).json();
    const files = index.flatMap(ch => ch.sections).filter(x => x.rebuilt && !x.file.startsWith('cal_')).map(x => x.file);
    const bgs = new Map();
    for (const file of files) {
      for (const x of await (await fetch(`/data/scenario/${file}`)).json()) {
        const c = x._src?.card;
        if (!c || !models[c] || !x.bg_picture) continue;
        if (!bgs.has(c)) bgs.set(c, new Map());
        bgs.get(c).set(x.bg_picture, (bgs.get(c).get(x.bg_picture) || 0) + 1);
      }
    }
    const G = [...MOTION_G, ...LATE_G];
    const SRCS = { kr: { off: offsetOf('kr'), frame: KR_FRAME }, sb: { off: offsetOf('sb_x'), frame: CLIENT_FRAME } };
    const [k0, kn] = (params.get('shard') || '0/1').split('/').map(Number);
    // only=a,b: just these cards (chapter_pipeline.py's variants stage: the cards no table has yet, so the tables of
    // earlier chapters, and their groups, stay as they were)
    const only = params.get('only') ? new Set(params.get('only').split(',')) : null;
    const cards = [...bgs.keys()].sort().filter(c => !only || only.has(c)).filter((_, i) => i % kn === k0);
    const table = {};
    for (const [ci, id] of cards.entries()) {
      const bg = [...bgs.get(id).entries()].sort((p, q) => q[1] - p[1])[0][0];
      table[id] = { bg, srcs: {} };
      for (const [src, { off, frame }] of Object.entries(SRCS)) {
        status(`variants ${ci + 1}/${cards.length} ${id} ${src}`);
        if (stage.frame !== frame) stage.setFraming(frame);
        await stage.setBackground(bg);
        await stage.reloadCharacter(id);
        stage.place();
        const a = stage.animator;
        a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
        const g = G.map(x => +(x + off).toFixed(3));
        const R = {};
        for (const m of models[id].filter(m => m.includes('_act_') && !m.endsWith('_w'))) {
          const st = m.replace(new RegExp(`^ac_${id}_`), '');
          const segs = await chain(id, st);
          if (segs) R[st] = g.map(gg => render(a, segs, Math.max(0, gg)).base.v0);
        }
        const acts = Object.keys(R).sort(), sim2 = {};
        for (let i = 0; i < acts.length; i++) {
          for (let j = i + 1; j < acts.length; j++) {
            sim2[`${acts[i]}|${acts[j]}`] = g.map((_, k) => +sim(R[acts[i]][k], R[acts[j]][k]).toFixed(5));
          }
        }
        table[id].srcs[src] = { g, acts, sim: sim2 };
      }
      await save(table);
    }
    await save(table);
  } else if (params.get('calib') === 'fit') {
    // per recording: up to CAL_N lines with a confident card (no choice lines, none of the evaluation set's lines), each
    // line's best shift / zoom of the recording's crop for its best candidate (acts at the moments, the idle loop at four
    // phases), coarse to fine; the recording's calibration is the median. Output {video: {sx, sy, z, n, spread, fits}}.
    const CAL_N = +(params.get('n') || 16);
    const exclude = new Set((await fetch('/data/mtraj_eval.json').then(r => r.json()).catch(() => []))
      .map(e => `${e.video}|${e.t.toFixed(2)}`));
    const index = await (await fetch('/data/index.json')).json();
    const files = index.flatMap(ch => ch.sections).filter(x => x.rebuilt && !x.file.startsWith('cal_')).map(x => x.file);
    const byVideo = new Map();
    for (const file of files) {
      for (const x of await (await fetch(`/data/scenario/${file}`)).json()) {
        const src = x._src || {};
        if (!src.card || !models[src.card] || x.video || x.scenario_type === 4 || (src.card_score ?? 0) < 0.8) continue;
        if ((x.branch_list || []).length > 1) continue;
        for (const c of src.copies?.length ? src.copies : [{ video: src.video, t: src.t }]) {
          if (exclude.has(`${c.video}|${c.t.toFixed(2)}`)) continue;
          if (!byVideo.has(c.video)) byVideo.set(c.video, []);
          byVideo.get(c.video).push({ video: c.video, t: c.t, card: src.card, bg: x.bg_picture });
        }
      }
    }
    const [k0, kn] = (params.get('shard') || '0/1').split('/').map(Number);
    const videos = [...byVideo.keys()].sort().filter((_, i) => i % kn === k0);
    const table = {};
    for (const [vi, video] of videos.entries()) {
      const all = byVideo.get(video).sort((p, q) => p.t - q.t);
      const N = Math.min(CAL_N, all.length);
      const pick = Array.from({ length: N }, (_, i) => all[Math.floor(i * all.length / N)]);
      const fits = [];
      for (const [li, s0] of pick.entries()) {
        status(`calib ${vi + 1}/${videos.length} ${video} ${li + 1}/${pick.length}`);
        const tl = (await timeline(video)).get(s0.t.toFixed(2));
        const speed = speedOf(video);
        const ms = moments(s0.t, tl?.end, speed);
        if (ms.length < 3) continue;
        const g = ms.map(m => m.g + offsetOf(video));
        const shots = [];
        for (const m of ms) shots.push(await rec.stored(video, m.r));
        if (!shots.every(Boolean)) { shots.forEach(x => x?.img.close()); continue; }
        const frame = params.get('framing') !== 'kr' && clientFramed(video) ? newerFrame(video) : KR_FRAME;
        if (stage.frame !== frame) stage.setFraming(frame);
        if (s0.bg) await stage.setBackground(s0.bg);
        await stage.reloadCharacter(s0.card);
        stage.place();
        const a = stage.animator;
        a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
        const R = [];                                   // candidate renders: [hypothesis][moment] v0 features
        for (const m of models[s0.card].filter(m => m.includes('_act_') && !m.endsWith('_w'))) {
          const segs = await chain(s0.card, m.replace(new RegExp(`^ac_${s0.card}_`), ''));
          if (segs) R.push(g.map(gg => render(a, segs, gg).base.v0));
        }
        const idleSegs = await chain(s0.card, 'act_normal_w');
        if (idleSegs) {
          const dur = idleSegs[0].m.duration;
          for (const ph of [0, 0.25, 0.5, 0.75]) R.push(g.map(gg => render(a, idleSegs, (ph * dur + gg) % dur).base.v0));
        }
        if (!R.length) { shots.forEach(x => x.img.close()); continue; }
        const scoreAt = c => {
          const TT = shots.map(sh => feats(rec.crop(sh, c.z, c.sx, c.sy), ['v0']).v0);
          return Math.max(...R.map(h => h.reduce((q, r, k) => q + sim(TT[k], r), 0) / h.length));
        };
        let cur = { sx: 0, sy: 0, z: 1 }, best = scoreAt(cur);
        const tryC = c => { const v = scoreAt(c); if (v > best) { best = v; cur = c; return true; } return false; };
        for (const step of [16, 8, 4, 2]) {
          for (let it = 0; it < 3; it++) {
            let moved = false;
            for (const d of [-step, step]) moved = tryC({ ...cur, sx: cur.sx + d }) || moved;
            for (const d of [-step, step]) moved = tryC({ ...cur, sy: cur.sy + d }) || moved;
            if (!moved) break;
          }
        }
        for (const zs of [0.04, 0.02, 0.01]) for (const d of [-zs, zs]) tryC({ ...cur, z: +(cur.z * (1 + d)).toFixed(4) });
        for (const step of [2, 1]) for (const d of [-step, step]) { tryC({ ...cur, sx: cur.sx + d }); tryC({ ...cur, sy: cur.sy + d }); }
        shots.forEach(x => x.img.close());
        fits.push({ ...cur, score: +best.toFixed(4) });
      }
      if (fits.length < 4) continue;
      const med = k => { const v = fits.map(f => f[k]).sort((p, q) => p - q); return v[v.length >> 1]; };
      const sd = k => { const m = fits.reduce((q, f) => q + f[k], 0) / fits.length; return +Math.sqrt(fits.reduce((q, f) => q + (f[k] - m) ** 2, 0) / fits.length).toFixed(3); };
      table[video] = { sx: med('sx'), sy: med('sy'), z: med('z'), n: fits.length, spread: [sd('sx'), sd('sy'), sd('z')], fits };
      await save(table);
    }
    await save(table);
  } else if (evalMode) {
    // evaluation sets: sequences of consecutive sightings (a run of a cross set, a calibration capture)
    const [k0, kn] = (params.get('shard') || '0/1').split('/').map(Number);
    const all = await (await fetch(`/data/${params.get('set')}`)).json();
    const seqs = new Map();
    for (const e of all) { const k = e.run || e.video; if (!seqs.has(k)) seqs.set(k, []); seqs.get(k).push(e); }
    const mine = [...seqs.values()].filter((_, i) => i % kn === k0);
    const entries = [];
    for (const [n, seq] of mine.entries()) {
      seq.sort((p, q) => p.t - q.t);
      let prev;
      for (const e of seq) {
        status(`motions set ${n + 1}/${mine.length}`);
        const s = { ...e, line: need('t') ? await lineOf(e.file, e.sid) : null };
        const res = models[e.card] ? await score(s, prev) : null;
        entries.push({ ...e, align: s.align, v: res });
        prev = res ? next(res, e, prev) : undefined;
      }
      if (n % 10 === 9) await save({ entries });
    }
    await save({ entries });
  } else {
    const index = await (await fetch('/data/index.json')).json();
    const only = params.get('files')?.split(',');
    const files = index.flatMap(ch => ch.sections).filter(s => s.rebuilt).map(s => s.file)
      .filter(f => (only ? only.includes(f) : !f.startsWith('cal_')));
    const allSightings = params.get('sightings') === 'all';
    const out = {};
    for (const file of files) {
      const lines = await (await fetch(`/data/scenario/${file}`)).json();
      const res = out[file] = [];
      const last = new Map();          // video -> {i: timeline index, prev}: the latest sighting in that recording
      for (const [n, x] of lines.entries()) {
        const src = x._src || {};
        if (!src.video || src.t == null) continue;
        const sights = allSightings && src.copies?.length ? src.copies : [{ video: src.video, t: src.t }];
        const usable = !x.video && x.scenario_type !== 4 && src.card && models[src.card];
        const row = { scenario_id: x.scenario_id, card: src.card || null, sightings: [] };
        for (const c of sights) {
          if (params.get('video') && c.video !== params.get('video')) continue;   // &video=: one recording only
          if (params.get('lines') && !params.get('lines').split(',').includes(String(x.scenario_id))) continue;   // &lines=: these only
          const tl = (await timeline(c.video)).get(c.t.toFixed(2));
          const l = last.get(c.video);
          // the line before in this recording: its timeline entry at most 3 back (straightbet's hold extra entries)
          const prev = l && tl && tl.i - l.i > 0 && tl.i - l.i <= 3 ? l.prev : undefined;
          if (!usable) { last.set(c.video, { i: tl?.i ?? -9, prev: x.video ? undefined : noCard }); continue; }
          status(`motions ${file} ${n + 1}/${lines.length}`);
          const r = await score({ video: c.video, t: c.t, end: tl?.end, card: src.card, bg: x.bg_picture, line: x }, prev);
          if (!r) { last.set(c.video, { i: tl?.i ?? -9, prev: undefined }); continue; }
          row.sightings.push({ video: c.video, t: c.t, v: r });
          last.set(c.video, { i: tl?.i ?? -9, prev: next(r, { t: c.t, card: src.card }, prev) });
        }
        if (usable && !((params.get('video') || params.get('lines')) && !row.sightings.length)) res.push(row.sightings.length ? row : { ...row, skipped: 'no motions' });
      }
      console.log('motions', file, res.length);
      await save(out);                 // after every section: a page that fails later keeps what it had done
    }
  }
  await fetch(`/__save?name=${name.replace(/\.json$/, '')}.timing.json`, {
    method: 'POST',
    body: JSON.stringify({ runMs: Math.round(performance.now() - runT0), renders, frameMs: Math.round(rec.ms || 0), frames: rec.n || 0, store: frameStats }),
  });
  status(`motions done: ${renders} renders`);
  return {};
}
