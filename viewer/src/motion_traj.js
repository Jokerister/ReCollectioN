// Motions as trajectories (D6, 2026-11-17).
//
// A scenario motion starts on its line and plays out over the following seconds: the act, at 0.9 of its clip a 0.1 s
// blend into the state the controller names (motion_graph.json), and that state's loop. Detection used to compare one
// frame 1 s of *recording* time into the line with the act at 1 s. Here a hypothesis is a pose as a function of game time,
// compared with the recording at several moments, each at game time = speed x (recording time - line start). Only the
// real-client captures made in the speed mode run at x5 (Time.timeScale 5); straightbet's recordings, taken to be x5
// until 2026-11-20, played at x1 (SPEED off: docs/notes/straightbet-speed.md).
import { loadMotion, nextState } from './live2d_motion.js';

// the recordings played in speed mode (x5): real-client captures made with client_capture.py --speed
// (?sbspeed=5: straightbet read as x5 again, the reading before 2026-11-20, for before/after evaluations)
const SBSPEED = +(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('sbspeed') || 1);
export const speedOf = video => (/_x5$/.test(video || '') ? 5 : /^sb_/.test(video || '') ? SBSPEED : 1);
// the client's framing (background zoomed 1/0.9): straightbet's client and the real client; くりあ's older client is KR
export const clientFramed = video => /^s[bt]_|^cl_/.test(video || '');
export const FPS = 30;                                      // the normalised recordings and the client captures
export const STEP = 0.1;                                    // cache grid, game seconds
export const ACT_SPAN = 3.6;                                // act rows cover 0..ACT_SPAN s of game time; beyond, the loop
export const MOTION_G = [0.3, 0.55, 0.8, 1.1, 1.4, 1.8, 2.3, 3.0];   // game seconds into the line (acts: 0.67-2.33 s)
// later moments, past every act: each act has settled into its own loop (act_x_w), so they separate acts that look alike
// at first; used as a tiebreak on close calls (motion_traj.py, D6 renderer/tiebreak pass)
export const LATE_G = [3.8, 4.8, 6.0, 7.5];
// game seconds the motion has run at a line's reference time, per source (D6, motion_traj.py): the reference time is how
// each source was segmented, so the offset belongs to the source, not only to the speed.
//   x5 real-client captures (bubble appearance): +0.8 (client truth best at 0.8-0.9)
//   straightbet (OCR first sighting, x1): -0.3, fitted 2026-11-20 on the cross-source tuning half (plateau -0.4..-0.2:
//        175-177/212 lines agree with くりあ) and checked on the held-out half: 169/212 (x5 reading: 149/212), both
//        leading by 0.015: 109/109 (x5: 57/60). The same as くりあ's, whose line times are taken the same way
//   real-client captures at x1 (client_lines.py first ink): +0.4 (cal_motions 34/38, mlong_x1 39/45 on the card region)
//   くりあ recordings (OCR first sighting): -0.3, fitted on the cross-source tuning half (+0.4 there agreed on 117/212
//        lines, -0.3 on 146-149/212) and checked on the held-out half (confident pairs 57/60 at lead 0.015)
// (?off5= / ?off1= / ?offkr= / ?offsb= override them, for refitting)
const OQ = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const ofs = (k, d) => (OQ.has(k) ? +OQ.get(k) : d);
const OFFSB = -0.3;
export const offsetOf = video => (speedOf(video) === 5 ? ofs('off5', 0.8) : /^cl_/.test(video || '') ? ofs('off1', 0.4)
  : /^s[bt]_/.test(video || '') ? ofs('offsb', OFFSB) : ofs('offkr', -0.3));
// a card that has just come on: its motion started as the card was set, before the dissolve's fade-in and the wait to
// the text (motion-start.md), so it has run CARD_ON more game seconds at the line's reference time. Fitted 2026-11-20 on
// the cross-source tuning half (+0.2..+0.4: 178-181/212 against 175 without), held-out half 169 -> 178/212
export const CARD_ON = 0.3;
export const LOOP_STEP = 0.2;                               // phase grid of the loops in the production run

const url = (id, state) => `/live2d/${id}/motions/AC_${id}_${state}.motion3.json`;
export const stateOf = (id, motion) => motion.replace(new RegExp(`^ac_${id}_`, 'i'), '').toLowerCase();

// the controller's chain from a state: [{state, m, start, end, blend}], the last one a loop (end Infinity)
export async function chain(id, state) {
  const segs = [];
  let start = 0;
  for (let i = 0; i < 4; i++) {
    const m = await loadMotion(url(id, state));
    if (!m) return segs.length ? segs : null;
    const exit = await nextState(id, `AC_${id}_${state}`);
    if (!exit || i === 3) { segs.push({ state, m, start, end: Infinity }); break; }
    const end = start + m.duration * exit[1];
    segs.push({ state, m, start, end, blend: exit[2] });
    start = end;
    state = exit[0];
  }
  return segs;
}

// sets the Animator to the chain's pose at game time g (deterministic: timeScale 0, no pending transitions)
export function poseAt(a, segs, g) {
  let i = 0;
  while (i < segs.length - 1 && g >= segs[i + 1].start) i++;
  const s = segs[i];
  a.act = s.m; a.actT = Math.max(0, g - s.start); a.actNext = null;
  const p = segs[i - 1];
  a.fade = p && a.actT < p.blend ? { m: p.m, t: g - p.start, el: a.actT, dur: p.blend } : null;
}

// moments of one sighting: recording frames (index / FPS) at game times MOTION_G while the line is up
export function moments(t, end, speed) {
  const out = [];
  for (const g of [...MOTION_G, ...LATE_G]) {
    const idx = Math.floor((t + g / speed) * FPS + 1e-6);
    const r = idx / FPS;
    if (end != null && r > end - 0.1) break;
    out.push({ g: +((r - t) * speed).toFixed(4), r: +(r + 0.5 / FPS).toFixed(4) });     // read mid-frame
  }
  return out;
}
