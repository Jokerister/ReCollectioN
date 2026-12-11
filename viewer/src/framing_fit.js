// Measure the framing of each straightbet recording (open the viewer with ?framing).
//
// For lines with a settled background (bg_score >= 0.9, a plain background: no picture, not black) the
// viewer renders the background alone and compares it with the recording's frame sampled from a window
// z times larger about the panel centre, on the two side strips (characters rarely reach them), for z over
// a grid. Per video: the median over lines of each line's best z (refined by a parabola), the quartiles,
// the score at that z and at 1, and the medians per background (a table that varies with the background
// would show a background-dependent rule). Writes archive/detect/framing.json.
import * as PIXI from 'pixi.js';
import { Stage, W, H, KR_FRAME } from './stage.js';
import { Recording, vec, dot, SW, SH, AT } from './detect.js';

const STRIPS = [[0.08, 0.3, 0.24, 0.9], [0.76, 0.3, 0.92, 0.9]];
const GRID = Array.from({ length: 41 }, (_, i) => +(0.94 + i * 0.01).toFixed(2));
const PER_VIDEO = +(new URLSearchParams(location.search).get('n') || 40);

const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };

export async function run(app, status) {
  const stage = new Stage(app);
  stage.setFraming(KR_FRAME);                     // fitted on, and matched against, the recordings: their framing
  await new Promise(r => setTimeout(r, 500));
  stage.root.scale.set(SW / W, SH / H);
  const rt = PIXI.RenderTexture.create({ width: SW, height: SH });
  stage.cardFilter.uniforms.screenH = SH;
  const rec = new Recording();
  const index = await (await fetch('/data/index.json')).json();
  const files = index.flatMap(ch => ch.sections).filter(s => s.rebuilt).map(s => s.file);
  const sights = {};                              // video -> [{ t, bg }]
  for (const f of files) {
    for (const x of await (await fetch(`/data/scenario/${f}`)).json()) {
      const bg = x.bg_picture, src = x._src || {};
      if (!bg || bg.startsWith('adv_pic') || bg.includes('black') || bg.includes('white') || (src.bg_score || 0) < 0.9 || x.video) continue;
      for (const s of [src, ...(src.copies || [])]) if (s?.video && s.t != null) (sights[s.video] ||= []).push({ t: s.t, bg });
    }
  }
  const only = new URLSearchParams(location.search).get('videos');
  const out = { about: 'Framing of the recordings: z = how many times larger the recording shows the scene than the viewer, about the panel centre (viewer/src/framing_fit.js). Fitted per video from backgrounds on the side strips.',
                grid: GRID, strips: STRIPS, videos: {} };
  for (const [video, all] of Object.entries(sights).sort()) {
    if (only && !only.split(',').some(v => video.startsWith(v))) continue;
    const seen = new Set();
    const uniq = all.sort((a, b) => a.t - b.t).filter(s => { const k = s.t.toFixed(1); if (seen.has(k)) return false; seen.add(k); return true; });
    const picks = Array.from({ length: Math.min(PER_VIDEO, uniq.length) }, (_, i) => uniq[Math.floor(i * uniq.length / Math.min(PER_VIDEO, uniq.length))]);
    const best = [];
    for (const [i, s] of picks.entries()) {
      status(`framing ${video} ${i + 1}/${picks.length}`);
      await stage.setBackground(s.bg);
      await stage.setCharacter(null);
      app.renderer.render(stage.root, { renderTexture: rt });
      const mine = app.renderer.extract.pixels(rt);
      const a = STRIPS.map(r => vec(mine, r));
      await rec.seek(video, s.t + AT);
      const sc = GRID.map(z => { const px = rec.grab(z); return STRIPS.reduce((acc, r, k) => acc + dot(a[k], vec(px, r)), 0) / STRIPS.length; });
      let k = sc.indexOf(Math.max(...sc));
      let z = GRID[k];
      if (k > 0 && k < GRID.length - 1) {            // parabola through the best and its neighbours
        const d = sc[k - 1] - 2 * sc[k] + sc[k + 1];
        if (d < 0) z += 0.01 * 0.5 * (sc[k - 1] - sc[k + 1]) / d;
      }
      best.push({ bg: s.bg, t: s.t, z: +z.toFixed(4), s: +sc[k].toFixed(3), s1: +sc[GRID.indexOf(1)].toFixed(3) });
    }
    const zs = best.map(b => b.z);
    const byBg = {};
    for (const b of best) (byBg[b.bg] ||= []).push(b.z);
    const good = best.filter(b => b.s >= 0.5);          // lines where the background matched at all
    out.videos[video] = {
      zoom: +(median(good.map(b => b.z)) ?? 1).toFixed(3), n: best.length, n_good: good.length,
      q25: +quant(good.map(b => b.z), 0.25)?.toFixed(3), q75: +quant(good.map(b => b.z), 0.75)?.toFixed(3),
      score: +(median(good.map(b => b.s)) ?? 0).toFixed(3), score_at_1: +(median(good.map(b => b.s1)) ?? 0).toFixed(3),
      by_bg: Object.fromEntries(Object.entries(byBg).filter(([, v]) => v.length >= 3).map(([k, v]) => [k, { n: v.length, z: +median(v).toFixed(3) }])),
    };
    console.log('framing', video, JSON.stringify({ ...out.videos[video], by_bg: undefined }));
    await fetch(`/__save?name=${new URLSearchParams(location.search).get('out') || 'framing.json'}`, { method: 'POST', body: JSON.stringify(out, null, 1) });
  }
  status('framing done');
  return out;
}
