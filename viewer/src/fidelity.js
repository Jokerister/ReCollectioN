// Renderer fidelity against the real client (2026-11-17, `run.mjs detect "fidelity=1&placement=keep&out=fidelity.json"`).
// The calibration captures (cl_*) play our own scenarios in the emulator client, so every line's card, background and
// motion are known (mtraj_eval.json entries with `truth`). For each line whose truth is an act, at its first moments
// (motion_traj.js MOTION_G) the act's chain is rendered at the source's game time + d for d in a +-0.4 s grid, and the
// best d (card region) is kept, so a timing error does not count against the renderer. Scored at half the panel
// (FW x FH), per region:
//   scene  between bubble and buttons   card   CARD_REGION   face   FACE_REGION
//   side   the scene's outer strips (x < 0.12, x > 0.88): background, little or no card
// plus the regions' mean colours (recording, render) and, where the line talks (LipMotion.PlayForText), the score with
// the talk layer. Composites recording | render | |difference| x 4 go to archive/detect/fid_<video>_<sid>_<k>.png.
// Output {entries: [{video, sid, truth, card, moments: [{k, g, d, s: {region: corr}, talk, mean}]}]}.
import * as PIXI from 'pixi.js';
import { W, H, CLIENT_FRAME, KR_FRAME, family, talkTime } from './stage.js';
import { PANEL, CARD_REGION, FACE_REGION } from './detect.js';
import { offsetOf, speedOf, chain, poseAt, moments, MOTION_G } from './motion_traj.js';

const FW = 407, FH = 540;
const REGIONS = { scene: [0, 0.24, 1, 0.9], card: CARD_REGION, face: FACE_REGION, sideL: [0, 0.24, 0.12, 0.9], sideR: [0.88, 0.24, 1, 0.9] };
const D = Array.from({ length: 17 }, (_, i) => +(-0.4 + i * 0.05).toFixed(2));

function corr(a, b, [x0, y0, x1, y1]) {
  const xa = Math.round(x0 * FW), xb = Math.round(x1 * FW), ya = Math.round(y0 * FH), yb = Math.round(y1 * FH);
  const n = (xb - xa) * (yb - ya);
  const ma = [0, 0, 0], mb = [0, 0, 0];
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
    const i = (y * FW + x) * 4;
    for (let c = 0; c < 3; c++) { ma[c] += a[i + c]; mb[c] += b[i + c]; }
  }
  for (let c = 0; c < 3; c++) { ma[c] /= n; mb[c] /= n; }
  let sab = 0, saa = 0, sbb = 0;
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
    const i = (y * FW + x) * 4;
    for (let c = 0; c < 3; c++) {
      const p = a[i + c] - ma[c], q = b[i + c] - mb[c];
      sab += p * q; saa += p * p; sbb += q * q;
    }
  }
  return { r: sab / (Math.sqrt(saa * sbb) || 1), ma: ma.map(v => +v.toFixed(1)), mb: mb.map(v => +v.toFixed(1)) };
}

export async function fidelity({ app, stage, rec, status }) {
  const params = new URLSearchParams(location.search);
  const sets = (params.get('sets') || 'cal_motions,cal_cards,cal_cont,cal_flow,mlong_x1,mlong_x5').split(',');
  const imgs = +(params.get('imgs') ?? 3);              // composites per capture
  const all = await (await fetch(`/data/${params.get('set') || 'mtraj_eval.json'}`)).json();
  const speakers = await fetch('/data/speakers.json').then(r => r.json()).catch(() => ({}));
  const files = new Map();
  const lineOf = async (file, sid) => {
    const f = `${{ mlong_x1: 'cal_mlong', mlong_x5: 'cal_mlong5' }[file] || file}.json`;
    if (!files.has(f)) files.set(f, fetch(`/data/scenario/${f}`).then(r => r.json()).then(ls => new Map(ls.map(x => [x.scenario_id, x]))).catch(() => new Map()));
    return (await files.get(f)).get(sid);
  };
  const entries = all.filter(e => e.truth && sets.includes(e.set) && e.truth.startsWith('act_'));

  // render at half the panel
  const rt = PIXI.RenderTexture.create({ width: FW, height: FH });
  const scale0 = [stage.root.scale.x, stage.root.scale.y], screenH0 = stage.cardFilter.uniforms.screenH;
  stage.root.scale.set(FW / W, FH / H);
  stage.cardFilter.uniforms.screenH = FH;
  const canvas = document.createElement('canvas');
  canvas.width = FW; canvas.height = FH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const recPx = s => {
    ctx.clearRect(0, 0, FW, FH);
    ctx.drawImage(s.img, PANEL.x - s.dx, -s.dy, PANEL.w, PANEL.h, 0, 0, FW, FH);
    return ctx.getImageData(0, 0, FW, FH).data;
  };
  // &ss=1: render as the client does, at the panel's full size (the emulator draws the game at 1080 x 1440 of its
  // 1080 x 1920 screen = the stage's own W x H), then scale down smoothly as the capture was; else straight at FW x FH
  // (minified textures without filtering: aliased, dotted outlines)
  const SS = params.get('ss') === '1';
  const rtFull = SS ? PIXI.RenderTexture.create({ width: W, height: H }) : null;
  const down = document.createElement('canvas');
  down.width = FW; down.height = FH;
  const dctx = down.getContext('2d', { willReadFrequently: true });
  dctx.imageSmoothingEnabled = true; dctx.imageSmoothingQuality = 'high';
  if (SS) { stage.root.scale.set(1, 1); stage.cardFilter.uniforms.screenH = H; }
  const shoot = () => {
    if (!SS) { app.renderer.render(stage.root, { renderTexture: rt }); return app.renderer.extract.pixels(rt); }
    app.renderer.render(stage.root, { renderTexture: rtFull });
    const c = app.renderer.extract.canvas(rtFull);
    dctx.clearRect(0, 0, FW, FH);
    dctx.drawImage(c, 0, 0, W, H, 0, 0, FW, FH);
    return dctx.getImageData(0, 0, FW, FH).data;
  };
  const composite = async (name, a, b) => {
    const c = document.createElement('canvas');
    c.width = FW * 3; c.height = FH;
    const x = c.getContext('2d');
    const put = (px, ox) => x.putImageData(new ImageData(new Uint8ClampedArray(px), FW, FH), ox, 0);
    const d = new Uint8ClampedArray(a.length);
    for (let i = 0; i < a.length; i += 4) {
      for (let k = 0; k < 3; k++) d[i + k] = Math.min(255, Math.abs(a[i + k] - b[i + k]) * 4);
      d[i + 3] = 255;
    }
    put(a, 0); put(b, FW); put(d, FW * 2);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    await fetch(`/__save?name=${name}`, { method: 'POST', body: blob });
  };

  // &fit=1: the client's framing fitted on frames held in memory (decode once, score many). Frames: moments 2 and 5 of
  // up to &n= lines of the sets; each frame's time shift d is searched first, then the six framing parameters (background
  // zoom / shift, card layer zoom / shift) by coordinate descent on the mean scene correlation, then d again and the
  // framing again. Output archive/detect/<out>: {start, fit, rounds}.
  if (params.get('fit')) {
    const N = +(params.get('n') || 16);
    const pool = entries.filter(e => e.video.startsWith('cl_'));
    const pick = Array.from({ length: Math.min(N, pool.length) }, (_, i) => pool[Math.floor(i * pool.length / Math.min(N, pool.length))]);
    const F = [];
    for (const e of pick) {
      const segs = await chain(e.card, e.truth);
      if (!segs) continue;
      const ms = moments(e.t, e.end, speedOf(e.video));
      for (const k of [2, 5]) {
        if (!ms[k]) continue;
        const st = await rec.stored(e.video, ms[k].r);
        if (!st) continue;
        F.push({ e, segs, g: ms[k].g + offsetOf(e.video), d: 0, R: recPx(st) });
        st.img.close();
      }
    }
    let cur = { ...CLIENT_FRAME };
    const pose = async f => {
      if (stage.castKey !== f.e.card) { await stage.reloadCharacter(f.e.card); }
      if (stage.bgName !== f.e.bg) await stage.setBackground(f.e.bg);
      stage.place();
      const a = stage.animator;
      a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9; a.override = null;
      return a;
    };
    const evalAll = async (fr, reg = 'scene') => {
      stage.setFraming(fr);
      let s = 0;
      for (const f of F) {
        const a = await pose(f);
        poseAt(a, f.segs, Math.max(0, f.g + f.d));
        stage.current.model.update(1);
        s += corr(f.R, shoot(), REGIONS[reg]).r;
      }
      return s / F.length;
    };
    const searchD = async fr => {
      stage.setFraming(fr);
      for (const f of F) {
        const a = await pose(f);
        let best = null;
        for (const d of [...D, -0.6, -0.5, 0.5, 0.6]) {
          if (f.g + d < 0) continue;
          poseAt(a, f.segs, f.g + d);
          stage.current.model.update(1);
          const c = corr(f.R, shoot(), REGIONS.card).r;
          if (!best || c > best.c) best = { c, d };
        }
        f.d = best.d;
      }
    };
    const regions = async fr => Object.fromEntries(await Promise.all(Object.keys(REGIONS).map(async r => [r, +(await evalAll(fr, r)).toFixed(4)])));
    const start = { frame: { ...cur }, scores: null };
    await searchD(cur);
    start.scores = await regions(cur);
    const rounds = [];
    const KEYS = [['bg', [0.02, 0.005, 0.0015]], ['bgx', [16, 4, 1]], ['bgy', [16, 4, 1]], ['card', [0.02, 0.005, 0.0015]], ['cardx', [16, 4, 1]], ['cardy', [16, 4, 1]]];
    for (let round = 0; round < 2; round++) {
      let best = await evalAll(cur);
      for (let level = 0; level < 3; level++) {
        for (let it = 0; it < 6; it++) {
          let moved = false;
          for (const [k, steps] of KEYS) {
            for (const sgn of [-1, 1]) {
              const c = { ...cur, [k]: +(cur[k] + sgn * steps[level]).toFixed(5) };
              status(`fidelity fit round ${round} level ${level}: ${best.toFixed(4)} ${k}`);
              const v = await evalAll(c);
              if (v > best) { best = v; cur = c; moved = true; break; }
            }
          }
          if (!moved) break;
        }
      }
      await searchD(cur);
      rounds.push({ frame: { ...cur }, scene: +best.toFixed(4), d: F.map(f => f.d) });
      await fetch(`/__save?name=${params.get('out') || 'fid_fit.json'}`, { method: 'POST', body: JSON.stringify({ frames: F.length, start, rounds }) });
    }
    const fit = { frame: cur, scores: await regions(cur) };
    // composites of the first frames under the fitted framing
    stage.setFraming(cur);
    for (const f of F.slice(0, 3)) {
      const a = await pose(f);
      poseAt(a, f.segs, Math.max(0, f.g + f.d));
      stage.current.model.update(1);
      await composite(`fidfit_${f.e.video}_${f.e.sid}.png`, f.R, shoot());
    }
    await fetch(`/__save?name=${params.get('out') || 'fid_fit.json'}`, { method: 'POST', body: JSON.stringify({ frames: F.length, start, fit, rounds }) });
    stage.root.scale.set(...scale0);
    stage.cardFilter.uniforms.screenH = screenH0;
    status('fidelity fit done');
    return {};
  }

  // &xcheck=1: does the emulator match the story recordings better than the viewer does? (analysis/scripts/xcheck_list.py)
  // Candidates are poses the emulator showed (cl_mlong_x1 moments: act, game time with fidelity's time shift); each is
  // also rendered by the viewer at that pose. For every recording frame (straightbet, Subaru on the street) the best
  // candidate is found among the emulator frames (E) and among the viewer renders (V), per region; also V at E's best
  // candidate. Output {frames: [{video, r, sid, E: {face, card}, V: {...}, Vpair: {...}, best: {E, V}}]}.
  if (params.get('xcheck')) {
    const X = await (await fetch('/data/xcheck.json')).json();
    const XR = { face: REGIONS.face, card: REGIONS.card };
    // a region as a mean-free (per channel) unit vector, every 2nd pixel: correlation = dot product
    const rv = (px, [x0, y0, x1, y1]) => {
      const xa = Math.round(x0 * FW), xb = Math.round(x1 * FW), ya = Math.round(y0 * FH), yb = Math.round(y1 * FH);
      const v = [];
      for (let y = ya; y < yb; y += 2) for (let x = xa; x < xb; x += 2) { const i = (y * FW + x) * 4; v.push(px[i], px[i + 1], px[i + 2]); }
      const f = Float32Array.from(v), m = [0, 0, 0];
      for (let i = 0; i < f.length; i++) m[i % 3] += f[i];
      for (let c = 0; c < 3; c++) m[c] /= f.length / 3;
      let n = 0;
      for (let i = 0; i < f.length; i++) { f[i] -= m[i % 3]; n += f[i] * f[i]; }
      n = Math.sqrt(n) || 1;
      for (let i = 0; i < f.length; i++) f[i] /= n;
      return f;
    };
    const dotv = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
    const vecs = px => Object.fromEntries(Object.entries(XR).map(([k, r]) => [k, rv(px, r)]));
    stage.setFraming(CLIENT_FRAME);
    const C = [];
    let card = null;
    for (const [n, c] of X.candidates.entries()) {
      status(`xcheck candidates ${n + 1}/${X.candidates.length}`);
      const st = await rec.stored(c.video, c.r);
      if (!st) continue;
      const emu = vecs(recPx(st));
      st.img.close();
      if (card !== c.card) { await stage.setBackground(c.bg); await stage.reloadCharacter(c.card); stage.place(); card = c.card; }
      const a = stage.animator;
      a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9; a.override = null;
      const segs = await chain(c.card, c.truth);
      if (!segs) continue;
      poseAt(a, segs, Math.max(0, c.g));
      stage.current.model.update(1);
      const view = vecs(shoot());
      // the emulator's talk state at this pose: the talk layer while g < the line's talk window
      const talking = c.tw != null && c.g < c.tw;
      let viewT = view;
      if (talking) {
        a.talkClip = await a.motion(`AC_${c.card}_face_talk_normal`);
        poseAt(a, segs, Math.max(0, c.g));
        a.override = { talk: c.g };
        stage.current.model.update(1);
        viewT = vecs(shoot());
        a.override = null;
      }
      C.push({ c, emu, view, viewT, talking });
    }
    const frames = [];
    for (const [n, f] of X.recordings.entries()) {
      status(`xcheck recordings ${n + 1}/${X.recordings.length}`);
      const st = await rec.stored(f.video, f.r);
      if (!st) continue;
      const R = vecs(recPx(st));
      st.img.close();
      const out = { video: f.video, r: f.r, file: f.file, sid: f.sid, E: {}, V: {}, VT: {}, Eq: {}, Vq: {}, Vpair: {}, best: {} };
      const max = (sel, get) => { let b = -2, jb = -1; for (const [j, c] of C.entries()) if (sel(c)) { const v = get(c); if (v > b) { b = v; jb = j; } } return [b, jb]; };
      for (const k of Object.keys(XR)) {
        const [be, je] = max(() => true, c => dotv(R[k], c.emu[k]));
        const [bv, jv] = max(() => true, c => dotv(R[k], c.view[k]));
        const [bt] = max(() => true, c => dotv(R[k], c.viewT[k]));
        // quiet candidates only: the emulator not talking
        const [eq] = max(c => !c.talking, c => dotv(R[k], c.emu[k]));
        const [vq] = max(c => !c.talking, c => dotv(R[k], c.view[k]));
        out.E[k] = +be.toFixed(4); out.V[k] = +bv.toFixed(4); out.VT[k] = +bt.toFixed(4);
        out.Eq[k] = +eq.toFixed(4); out.Vq[k] = +vq.toFixed(4);
        out.Vpair[k] = +dotv(R[k], C[je].viewT[k]).toFixed(4);
        out.best[k] = { E: `${C[je].c.truth}@${C[je].c.g}`, V: `${C[jv].c.truth}@${C[jv].c.g}` };
      }
      frames.push(out);
    }
    await fetch(`/__save?name=${params.get('out') || 'xcheck.json'}`, { method: 'POST', body: JSON.stringify({ candidates: C.length, frames }) });
    stage.root.scale.set(...scale0);
    stage.cardFilter.uniforms.screenH = screenH0;
    status('xcheck done');
    return {};
  }

  // &attrib=1: where the viewer-vs-emulator error sits, per Live2D drawable. On &n= frames (moment 3 of lines of the sets,
  // best time shift on card + face), each drawable is rendered alone (every other drawable's opacity 0, background
  // hidden) for its footprint; every pixel goes to the topmost drawable covering it (render order); the error |render -
  // capture| (mean of RGB, at FW x FH) is summed per drawable. Output {frames, drawables: [{id, blend, masked, inverted,
  // frames, px, err, mean}]} sorted by summed error, plus the error left on pixels no drawable covers (background).
  if (params.get('attrib')) {
    const N = +(params.get('n') || 8);
    const pool = entries.filter(e => e.video.startsWith('cl_'));
    const pick = Array.from({ length: Math.min(N, pool.length) }, (_, i) => pool[Math.floor(i * pool.length / Math.min(N, pool.length))]);
    const acc = new Map();
    let bgErr = 0, bgPx = 0, frames = 0;
    for (const [n, e] of pick.entries()) {
      const ms = moments(e.t, e.end, speedOf(e.video));
      const m = ms[3];
      const segs = await chain(e.card, e.truth);
      if (!m || !segs) continue;
      const st = await rec.stored(e.video, m.r);
      if (!st) continue;
      const R = recPx(st);
      st.img.close();
      stage.setFraming(CLIENT_FRAME);
      if (e.bg) await stage.setBackground(e.bg);
      await stage.reloadCharacter(e.card);
      stage.place();
      const a = stage.animator;
      a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9; a.override = null;
      const g = m.g + offsetOf(e.video);
      let best = null;
      for (const d of [...D, -0.6, -0.5, 0.5, 0.6]) {
        poseAt(a, segs, Math.max(0, g + d));
        stage.current.model.update(1);
        const px = shoot();
        const v = (corr(R, px, REGIONS.card).r + corr(R, px, REGIONS.face).r) / 2;
        if (!best || v > best.v) best = { v, d, px };
      }
      poseAt(a, segs, Math.max(0, g + best.d));
      stage.current.model.update(1);
      const dr = a.core._model.drawables;
      const ND = dr.ids.length;
      const op0 = Float32Array.from(dr.opacities);
      // footprints: each drawable alone, background hidden
      stage.bgLayer.visible = false;
      const top = new Int32Array(FW * FH).fill(-1), topOrder = new Int32Array(FW * FH).fill(-1);
      for (let i = 0; i < ND; i++) {
        if (op0[i] <= 0.01) continue;
        status(`fidelity attrib ${n + 1}/${pick.length}: drawable ${i + 1}/${ND}`);
        dr.opacities.fill(0);
        dr.opacities[i] = 1;
        const px = shoot();
        const ord = dr.renderOrders[i];
        for (let p = 0; p < FW * FH; p++) if (px[p * 4 + 3] > 80 && ord > topOrder[p]) { topOrder[p] = ord; top[p] = i; }
      }
      dr.opacities.set(op0);
      stage.bgLayer.visible = true;
      const P = best.px;
      const [x0, y0, x1, y1] = REGIONS.scene.map((v, k) => Math.round(v * (k % 2 ? FH : FW)));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const p = y * FW + x;
        const err = (Math.abs(P[p * 4] - R[p * 4]) + Math.abs(P[p * 4 + 1] - R[p * 4 + 1]) + Math.abs(P[p * 4 + 2] - R[p * 4 + 2])) / 3;
        const i = top[p];
        if (i < 0) { bgErr += err; bgPx++; continue; }
        const id = dr.ids[i];
        if (!acc.has(id)) {
          const f = dr.constantFlags[i];
          const pi = dr.parentPartIndices?.[i];
          acc.set(id, { id, part: pi != null && pi >= 0 ? a.core._model.parts.ids[pi] : null, blend: f & 1 ? 'add' : f & 2 ? 'mul' : 'normal',
            masked: dr.maskCounts[i] > 0, inverted: !!(f & 8), frames: new Set(), px: 0, err: 0, sd: [0, 0, 0] });
        }
        const r = acc.get(id);
        r.frames.add(n); r.px++; r.err += err;
        for (let c = 0; c < 3; c++) r.sd[c] += P[p * 4 + c] - R[p * 4 + c];
      }
      frames++;
    }
    const list = [...acc.values()].map(r => ({ ...r, frames: r.frames.size, err: Math.round(r.err), mean: +(r.err / r.px).toFixed(2),
      sd: r.sd.map(v => +(v / r.px).toFixed(2)) }))
      .sort((p, q) => q.err - p.err);
    await fetch(`/__save?name=${params.get('out') || 'fid_attrib.json'}`, { method: 'POST',
      body: JSON.stringify({ frames, background: { px: bgPx, err: Math.round(bgErr), mean: +(bgErr / Math.max(1, bgPx)).toFixed(2) }, drawables: list }) });
    stage.root.scale.set(...scale0);
    stage.cardFilter.uniforms.screenH = screenH0;
    status('fidelity attrib done');
    return {};
  }

  // &pfit=1: which Live2D parameters differ. On &n= frames (moment 3 of lines of the sets), at the best time shift, additive
  // offsets of the model's parameters (those named in &params=, a regex, default faces, angles and body) are fitted by
  // coordinate descent on the card + face correlation (steps 10%, 3%, 1% of each parameter's range). A parameter that
  // needs the same offset on every frame is a systematic difference. Output {frames: [{video, sid, truth, d, before,
  // after, add}]}.
  if (params.get('pfit')) {
    const N = +(params.get('n') || 12);
    const re = new RegExp(params.get('params') || 'Eye|Brow|Mouth|Angle|Body|Cheek|Tere', 'i');
    const pool = entries.filter(e => e.video.startsWith('cl_'));
    const pick = Array.from({ length: Math.min(N, pool.length) }, (_, i) => pool[Math.floor(i * pool.length / Math.min(N, pool.length))]);
    const res = [];
    for (const [n, e] of pick.entries()) {
      const ms = moments(e.t, e.end, speedOf(e.video));
      const m = ms[3];
      const segs = await chain(e.card, e.truth);
      if (!m || !segs) continue;
      const st = await rec.stored(e.video, m.r);
      if (!st) continue;
      const R = recPx(st);
      st.img.close();
      stage.setFraming(CLIENT_FRAME);
      if (e.bg) await stage.setBackground(e.bg);
      await stage.reloadCharacter(e.card);
      stage.place();
      const a = stage.animator;
      a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
      const g = m.g + offsetOf(e.video);
      const score = (gg, add) => {
        poseAt(a, segs, Math.max(0, gg));
        a.override = add ? { add } : null;
        stage.current.model.update(1);
        const px = shoot();
        a.override = null;
        return params.get('obj') === 'face' ? corr(R, px, REGIONS.face).r : (corr(R, px, REGIONS.card).r + corr(R, px, REGIONS.face).r) / 2;
      };
      let best = null;
      for (const d of [...D, -0.6, -0.5, 0.5, 0.6]) {
        const v = score(g + d, null);
        if (!best || v > best.v) best = { v, d };
      }
      const ids = Array.from(a.P.ids).filter(id => re.test(id));
      const lo = a.P.minimumValues, hi = a.P.maximumValues;
      const range = Object.fromEntries(ids.map(id => { const i = a.pIndex.get(id); return [id, hi[i] - lo[i]]; }));
      let add = {}, cur = best.v;
      for (const frac of [0.1, 0.03, 0.01]) {
        for (let it = 0; it < 4; it++) {
          let moved = false;
          for (const id of ids) {
            for (const sgn of [-1, 1]) {
              const c = { ...add, [id]: +((add[id] || 0) + sgn * frac * range[id]).toFixed(4) };
              status(`fidelity pfit ${n + 1}/${pick.length} ${frac} ${cur.toFixed(4)} ${id}`);
              const v = score(g + best.d, c);
              if (v > cur + 1e-5) { cur = v; add = c; moved = true; break; }
            }
          }
          if (!moved) break;
        }
      }
      // offsets in units of the parameter's range
      const rel = Object.fromEntries(Object.entries(add).filter(([, v]) => v).map(([id, v]) => [id, +(v / range[id]).toFixed(3)]));
      res.push({ video: e.video, sid: e.sid, truth: e.truth, d: best.d, before: +best.v.toFixed(4), after: +cur.toFixed(4), add, rel });
      await fetch(`/__save?name=${params.get('out') || 'fid_pfit.json'}`, { method: 'POST', body: JSON.stringify({ frames: res }) });
    }
    stage.root.scale.set(...scale0);
    stage.cardFilter.uniforms.screenH = screenH0;
    status('fidelity pfit done');
    return {};
  }

  const out = [];
  const shown = new Map();
  for (const [n, e] of entries.entries()) {
    status(`fidelity ${n + 1}/${entries.length} ${e.video}`);
    const speed = speedOf(e.video);
    const ms = moments(e.t, e.end, speed).slice(0, MOTION_G.length);
    if (!ms.length) continue;
    const x = await lineOf(e.file, e.sid);
    // the talk window (LipMotion.PlayForText): the capture's lines list who talks in talk_chara
    let tw = null;
    if (x && !/advs_/.test(x.voice || '')) {           // a vo_adv cue still talks for the text (D7)
      const cast = (x.character || '').split('\n').map(c => c.trim()).filter(Boolean);
      const i = cast.findIndex(c => c.toLowerCase().includes(e.card));
      const chars = (x.msg_text || '').replace(/<br>/gi, '\n').replace(/<[^>]*>/g, '').length;
      if (i >= 0 && (x.talk_chara || '').split('\n')[i]?.trim() === '1') tw = talkTime(chars, speed);
    }
    stage.setFraming(/^sb_|^cl_/.test(e.video) ? CLIENT_FRAME : KR_FRAME);
    if (e.bg) await stage.setBackground(e.bg);
    await stage.reloadCharacter(e.card);
    stage.place();
    const a = stage.animator;
    a.timeScale = 0; a.instant = true; a.seq++; a.talk = null; a.blink.phase = -1; a.blink.wait = 1e9;
    a.talkClip = tw != null ? await a.motion(`AC_${e.card}_face_talk_normal`) : null;
    const segs = await chain(e.card, e.truth);
    if (!segs) continue;
    const row = { video: e.video, sid: e.sid, set: e.set, truth: e.truth, card: e.card, talks: tw, moments: [] };
    for (const [k, m] of ms.entries()) {
      const st = await rec.stored(e.video, m.r);
      if (!st) continue;
      const R = recPx(st);
      st.img.close();
      const g = m.g + offsetOf(e.video);
      let best = null;
      for (const d of D) {
        if (g + d < 0) continue;
        poseAt(a, segs, g + d);
        a.override = null;
        stage.current.model.update(1);
        const px = shoot();
        const c = corr(R, px, REGIONS.card).r;
        if (!best || c > best.c) best = { c, d, px };
      }
      const s = {}, mean = {};
      for (const [name, reg] of Object.entries(REGIONS)) {
        const q = corr(R, best.px, reg);
        s[name] = +q.r.toFixed(4);
        mean[name] = [q.ma, q.mb];
      }
      let talk = null;
      const tg = g + best.d;
      if (tw != null && tg < tw) {
        poseAt(a, segs, tg);
        a.override = { talk: tg };
        stage.current.model.update(1);
        const px = shoot();
        a.override = null;
        talk = { card: +corr(R, px, REGIONS.card).r.toFixed(4), face: +corr(R, px, REGIONS.face).r.toFixed(4) };
      }
      // &mouth=1: the face score with ParamMouthOpenY forced to each value of a grid (null = the act's own), and the act's
      // own value at this pose: where the client's mouth sits against the act's
      let mouth = null;
      if (params.get('mouth') === '1') {
        poseAt(a, segs, tg);
        a.override = null;
        stage.current.model.update(1);
        const mi = a.pIndex.get('ParamMouthOpenY');
        const own = mi != null ? +a.P.values[mi].toFixed(3) : null;
        const grid = {};
        for (const v of [0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1]) {
          poseAt(a, segs, tg);
          a.override = { set: { ParamMouthOpenY: v } };
          stage.current.model.update(1);
          grid[v] = +corr(R, shoot(), REGIONS.face).r.toFixed(4);
        }
        a.override = null;
        mouth = { own, act: s.face, grid };
      }
      row.moments.push({ k, g: +g.toFixed(3), d: best.d, s, talk, mean, ...(mouth ? { mouth } : {}) });
      const done = shown.get(e.video) || 0;
      if (done < imgs && k === 3) {
        shown.set(e.video, done + 1);
        await composite(`fid_${e.video}_${e.sid}_${k}.png`, R, best.px);
        // &full=1 (with ss=1): the render at the client's own size, for comparing with the original emulator capture
        if (SS && params.get('full') === '1') {
          poseAt(a, segs, g + best.d);
          a.override = null;
          stage.current.model.update(1);
          app.renderer.render(stage.root, { renderTexture: rtFull });
          const blob = await new Promise(r => app.renderer.extract.canvas(rtFull).toBlob(r, 'image/png'));
          await fetch(`/__save?name=fidfull_${e.video}_${e.sid}_${k}.png`, { method: 'POST', body: blob });
          row.full = { k, r: m.r, g: +(g + best.d).toFixed(3) };
        }
      }
    }
    out.push(row);
    if (n % 10 === 9) await fetch(`/__save?name=${params.get('out') || 'fidelity.json'}`, { method: 'POST', body: JSON.stringify({ entries: out }) });
  }
  await fetch(`/__save?name=${params.get('out') || 'fidelity.json'}`, { method: 'POST', body: JSON.stringify({ entries: out }) });
  stage.root.scale.set(...scale0);
  stage.cardFilter.uniforms.screenH = screenH0;
  status('fidelity done');
  return {};
}
