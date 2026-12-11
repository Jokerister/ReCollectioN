// How close the viewer gets to the recordings where no character is on screen (2026-11-17, `run.mjs detect
// "bgcheck=1&placement=keep&out=bg_check.json"`). Lines whose card reading is a settled empty screen (_src.card null,
// _src.empty_settled) are rendered with nobody on screen, and the recording 1 s into the line is correlated with the
// render, as card detection does, on the card region and on the whole scene between bubble and buttons. Variants:
//   kr      the くりあ recordings' framing for every line (what card detection does)
//   frame   the source's framing: CLIENT_FRAME (background zoom 1/0.9) for straightbet
//   cal     frame + the recording's calibrated crop (archive/detect/motion_calib.json)
//   blur    cal, both images blurred (5x5 box at compare size)
// Output {lines: [{file, scenario_id, video, t, bg, fog, scores: {variant: [card region, scene]}}]}.
import { vec, dot, CARD_REGION } from './detect.js';
import { CLIENT_FRAME, KR_FRAME } from './stage.js';
import { speedOf } from './motion_traj.js';

const SCENE = [0, 0.24, 1, 0.9];
function blur(px, SW, SH) {
  const a = new Float32Array(px.length), out = new Uint8ClampedArray(px.length);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) for (let c = 0; c < 3; c++) {
    let s = 0, n = 0;
    for (let d = -2; d <= 2; d++) { const xx = x + d; if (xx >= 0 && xx < SW) { s += px[(y * SW + xx) * 4 + c]; n++; } }
    a[(y * SW + x) * 4 + c] = s / n;
  }
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let d = -2; d <= 2; d++) { const yy = y + d; if (yy >= 0 && yy < SH) { s += a[(yy * SW + x) * 4 + c]; n++; } }
      out[(y * SW + x) * 4 + c] = s / n;
    }
    out[(y * SW + x) * 4 + 3] = 255;
  }
  return out;
}

export async function bgCheck({ app, stage, rt, rec, status, SW, SH }) {
  const params = new URLSearchParams(location.search);
  const N = +(params.get('n') || 80);                          // lines per source
  const calib = await fetch('/data/motion_calib.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  const index = await (await fetch('/data/index.json')).json();
  const files = index.flatMap(ch => ch.sections).filter(x => x.rebuilt && !x.file.startsWith('cal_')).map(x => x.file);
  const pool = { kr: [], sb: [] };
  for (const file of files) {
    for (const x of await (await fetch(`/data/scenario/${file}`)).json()) {
      const s = x._src || {};
      if (s.card !== null || !s.empty_settled || !s.video || x.video || !x.bg_picture) continue;
      pool[speedOf(s.video) === 5 ? 'sb' : 'kr'].push({ file, scenario_id: x.scenario_id, video: s.video, t: s.t, bg: x.bg_picture, fog: !!s.effect });
    }
  }
  const lines = [];
  for (const k of ['kr', 'sb']) {
    const p = pool[k];
    const n = Math.min(N, p.length);
    for (let i = 0; i < n; i++) lines.push(p[Math.floor(i * p.length / n)]);
  }
  const shot = () => { app.renderer.render(stage.root, { renderTexture: rt }); return app.renderer.extract.pixels(rt); };
  const both = (f, r) => [dot(vec(f, CARD_REGION), vec(r, CARD_REGION)), dot(vec(f, SCENE), vec(r, SCENE))];
  await stage.setCharacter(null);
  for (const [i, l] of lines.entries()) {
    status(`bgcheck ${i + 1}/${lines.length}`);
    const sh = await rec.stored(l.video, l.t + 1.0);
    if (!sh) continue;
    await stage.setBackground(l.bg);
    stage.setFraming(KR_FRAME);
    const rKR = shot();
    const sb = speedOf(l.video) === 5;
    stage.setFraming(sb ? CLIENT_FRAME : KR_FRAME);
    const rF = shot();
    const plain = rec.crop(sh);
    const c = calib[l.video];
    const cal = c ? rec.crop(sh, c.z, c.sx, c.sy) : plain;
    sh.img.close();
    l.scores = {
      kr: both(plain, rKR).map(v => +v.toFixed(4)),
      frame: both(plain, rF).map(v => +v.toFixed(4)),
      cal: both(cal, rF).map(v => +v.toFixed(4)),
      blur: both(blur(cal, SW, SH), blur(rF, SW, SH)).map(v => +v.toFixed(4)),
    };
  }
  await fetch(`/__save?name=${params.get('out') || 'bg_check.json'}`, { method: 'POST', body: JSON.stringify({ lines }) });
  status('bgcheck done');
  return {};
}
