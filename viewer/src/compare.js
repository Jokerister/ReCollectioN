// Automated playback + comparison against the gameplay recordings.
//
// Plays a section on auto at the recordings' ×5 speed. Each rebuilt line knows
// where it was seen (_src: recording + time). The viewer and the recording are
// compared at several moments into each line (OFFSETS: one frame alone mostly
// measures where a motion happens to be), along with text, speaker and on-screen
// duration.
import { after } from './clock.js';
import { CLIENT_FRAME, KR_FRAME } from './stage.js';
import { storedFrame, frameStats } from './frames.js';

const $ = s => document.querySelector(s);

// regions of the panel (fractions), compared separately
const REGIONS = {
  scene: [0.0, 0.36, 1.0, 0.86],     // background + character
  bubble: [0.0, 0.07, 1.0, 0.34],    // speech bubble
  // the centre card alone (V3: pose, expression, blink and mouth; the scene region is mostly background)
  card: [0.3, 0.32, 0.8, 0.88],
  face: [0.38, 0.33, 0.72, 0.62],
};
// Framing of the recordings' scene (background + character; the UI keeps its place). Some straightbet
// videos show the scene 1/0.9 larger about the panel centre than the viewer and the くりあ set
// (found by fitting scale on kr-vs-sb frame pairs of the same lines: 0.90 for 45 of 49 lines of 1019,
// 1.00 in others; docs/notes/v-baseline-triage.md). Both framings are measured on the part of the scene
// both views contain (viewer [.1,.9] x [.36,.86] against the frame zoomed by each of FIT_ZOOMS about the
// centre): row.fit = { <zoom>: correlation }; compare_summary.py / the triage note read the best one.
const FIT_VIEWER = [0.1, 0.36, 0.9, 0.86];
const FIT_ZOOMS = [0.95, 1, 1.05, 1 / 0.9, 1.18, 1.25];
const zoomed = ([x0, y0, x1, y1], z) => [0.5 + (x0 - 0.5) * z, 0.5 + (y0 - 0.5) * z, 0.5 + (x1 - 0.5) * z, 0.5 + (y1 - 0.5) * z];
const PANEL = { x: 552, w: 814, h: 1080 };   // game panel inside the 1920x1080 recording
const AT = 1.0;                                 // seconds into a clip where its frame is compared
// seconds of game time into a dialogue line where frames are compared (&frames=0.5,1,2 overrides);
// a moment counts only while the line is still up in both the viewer and the recording
const OFFSETS = (new URLSearchParams(location.search).get('frames') || '0.5,1,1.5,2').split(',').map(Number);
// &ref=sb|kr: compare against the sighting of that source (straightbet's sb_* or the くりあ 01_-08_ set)
// listed in a line's _src.copies instead of its main one (the paired experiment, v-baseline-triage);
// &mscale=auto|1: auto divides the moments' offsets by the recording's speed factor (cl_mlong_x5: x5), so that
// the viewer's game time at N s is set against the recording's game time at N s, not 5 N s
const QUERY = new URLSearchParams(location.search);
const PREFER = QUERY.get('ref');
const MSCALE = QUERY.get('mscale') || 'auto';
// &play=1: play at x1 instead of the speed mode (V2 timing: at x5 every frame the player awaits costs 5 frames of game time)
const PLAY_X1 = QUERY.get('play') === '1';
const SPEEDUP = { cl_mlong_x5: 5 };     // the real-client capture played in the speed mode (straightbet: x1, 2026-11-20)
const speedOf = video => (MSCALE === 'auto' ? Object.entries(SPEEDUP).find(([k]) => (video || '').startsWith(k))?.[1] : null) || 1;
const isSb = video => (video || '').startsWith('sb_');
// くりあ's uploads (01_-08_) hold full-range values flagged as limited range, so decoded they come out expanded,
// (y - 16) * 255 / 219: dark backgrounds read about 15 levels under the texture (bg_tone, 2026-11-16, all 8 videos);
// straightbet's and the client captures follow the texture. Absolute levels of a 0N_ frame are mapped back.
const screenLevel = (video, v) => (/^0\d_/.test(video || '') ? v * 219 / 255 + 16 : v);
const sightings = line => [line._src, ...(line._src?.copies || [])].filter(s => s?.video);
const FLAT_VARIANCE = 9;                        // grey levels squared: below this a region is plain

// (the OCR reference reads a scene-title card's leading dash as a dash of any length, 一, or not at all, and the next-page
// sparkle after a line's end as a '.': neither is in the verified text, so neither counts)
const norm = s => (s || '').replace(/[\s　\n]/g, '').replace(/[!！]/g, '！').replace(/[?？]/g, '？').replace(/―+|ー{2,}/g, '―').replace(/^[―ー一]/, '').replace(/\.+$/, '');

function ratio(a, b) {
  a = norm(a); b = norm(b);
  if (!a && !b) return 1;
  const m = a.length, n = b.length;
  let prev = Array(n + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

function grayRegion(src, sw, sh, [x0, y0, x1, y1], w = 48, h = 32) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, x0 * sw, y0 * sh, (x1 - x0) * sw, (y1 - y0) * sh, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const v = new Float32Array(w * h);
  for (let i = 0; i < v.length; i++) v[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return v;
}

function corr(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let s = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; }
  // a plain screen (black between scenes) has nothing to correlate: against it, a region
  // scores by how close its brightness and contrast are (a faint scene in the dark is near)
  const flat = v => v / n < FLAT_VARIANCE;
  if (flat(sa) || flat(sb)) {
    const sd = Math.abs(Math.sqrt(sa / n) - Math.sqrt(sb / n));
    return Math.max(0, 1 - Math.abs(ma - mb) / 16 - sd / 16);
  }
  return s / Math.sqrt(sa * sb);
}

export class Compare {
  constructor(app, player, index) {
    this.app = app;
    this.player = player;
    this.video = $('#ref-video');
    this.refs = new Map();
    $('#export-report').onclick = () => this.export();
  }

  async reference(video) {
    if (!this.refs.has(video)) this.refs.set(video, fetch(`/data/reference/${video}.json`).then(r => r.json()));
    return this.refs.get(video);
  }

  // (an event that never comes - a video that fails to load, a seek the browser merges - used to stop a
  // run silently until its timeout: now an error, which check() turns into a row)
  once(type, ms = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.video.removeEventListener(type, ok); reject(new Error(`recording: no '${type}' in ${ms / 1000} s (${this.video.src})`)); }, ms);
      const ok = () => { clearTimeout(timer); resolve(); };
      this.video.addEventListener(type, ok, { once: true });
      this.video.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`recording: ${this.video.error?.message || 'load error'} (${this.video.src})`)); }, { once: true });
    });
  }

  // the game panel of the recording at t, as a canvas: from the frame store (F4), else by seeking the video
  async panelAt(video, t) {
    const frame = document.createElement('canvas');
    frame.width = PANEL.w; frame.height = PANEL.h;
    const stored = await storedFrame(video, t);
    if (stored) {
      frame.getContext('2d').drawImage(stored.img, PANEL.x - stored.dx, -stored.dy, PANEL.w, PANEL.h, 0, 0, PANEL.w, PANEL.h);
      stored.img.close();
    } else {
      await this.seek(video, t);
      frame.getContext('2d').drawImage(this.video, PANEL.x, 0, PANEL.w, PANEL.h, 0, 0, PANEL.w, PANEL.h);
    }
    return frame;
  }

  async seek(video, t) {
    const src = `/recordings/${video}.mp4`;
    if (!this.video.src.endsWith(src)) {
      const loaded = this.once('loadeddata');
      this.video.src = src;
      await loaded;
    }
    if (Math.abs(this.video.currentTime - t) < 0.02) return;
    const t0 = performance.now();
    const seeked = this.once('seeked');
    this.video.currentTime = t;
    await seeked;
    this.seekMs = (this.seekMs || 0) + performance.now() - t0;
    this.seeks = (this.seeks || 0) + 1;
  }

  // the sighting of a line that serves as its reference (the preferred source when asked)
  sighting(line) {
    if (!PREFER) return line._src;
    return sightings(line).find(s => (PREFER === 'sb') === isSb(s.video));
  }

  // auto mode picks the branch whose next line was seen in the same recording
  chooser(line, branches) {
    if (this.cover) return this.cover(line, branches);
    // the branch that goes on in the reference recording; the reply a recording took, while it
    // does (1029's route choice: straightbet took the short branch, the reference the main one)
    const shown = i => {
      const next = this.player.byId.get(branches[i]?.transition_list?.[0]?.next_scenario_id);
      return next && sightings(next).some(s => s.video === this.recording);
    };
    const taken = line._src?.choice?.taken;
    if (taken != null && (shown(taken) || !branches.some((b, i) => shown(i)))) return taken;
    const i = branches.findIndex((b, i) => shown(i));
    return i >= 0 ? i : taken ?? 0;
  }

  async run(section, lines, videos, movies, startId = null, endId = null) {
    // the recording that shows most of this section is the reference
    const counts = {};
    for (const l of lines) { const v = this.sighting(l)?.video; if (v) counts[v] = (counts[v] || 0) + 1; }
    this.recording = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    this.rows = [];
    this.lines = lines;
    this.partial = startId != null;      // a range of lines: its report keeps the thumbnails
    $('#diffs tbody').innerHTML = '';
    $('#export-report').disabled = true;
    if (!this.recording) {
      $('#summary').textContent = 'This section has no reference recording (server data only).';
      // a batch waits for 'finished': without it the run would hang on this item until the timeout
      this.report = { section: section.id, recording: null, rows: [] };
      setTimeout(() => this.player.dispatchEvent(new CustomEvent('finished', { detail: { section } })), 0);
      return;
    }
    const ref = await this.reference(this.recording);
    $('#summary').textContent = `Reference: ${this.recording} · ${lines.length} lines`;
    const p = this.player;
    // real-client captures (cl_*) are framed as the client frames the scene; the recordings as the viewer was fitted
    // to them (くりあ; straightbet's own zoom is measured by row.fit)
    p.stage.setFraming(this.recording.startsWith('cl_') ? CLIENT_FRAME : KR_FRAME);
    p.chooser = (l, b) => this.chooser(l, b);
    p.setAuto(true);
    p.setSpeed(!PLAY_X1);
    p.afterLine = d => this.check(d, ref);
    // capture the viewer 1 s of game time into each line, the moment compared with the recording
    this.shots = new Map();
    this.textStart = new Map();
    this.runStart = null;
    this.playStart = new Map();
    this.checkMs = 0;
    this.seekMs = 0;                    // time spent seeking the recording (F4: is the seek the cost?)
    Object.assign(frameStats, { hits: 0, misses: 0, ms: 0 });
    this.seeks = 0;
    this.onLine = e => {
      const id = e.detail.line.scenario_id;
      this.textStart.set(id, performance.now());
      this.runStart ??= performance.now();
      this.playStart.set(id, performance.now() - this.checkMs);   // less the time the player waited on checks
      this.currentId = id;
      const shots = new Map();                       // offset (s) -> canvas
      this.shots.set(id, shots);
      const capture = (at = AT) => {
        if (this.currentId !== id) return;           // the line is gone: no frame for this moment
        const c = document.createElement('canvas');
        c.width = PANEL.w; c.height = PANEL.h;
        c.getContext('2d').drawImage(this.app.view, 0, 0, PANEL.w, PANEL.h);
        shots.set(at, c);
      };
      // a clip is caught by its own clock (it may take a moment to load before it plays):
      // once past AT it is held on its frame at AT for the capture
      const v = e.detail.line.video && p.stage.movie;
      if (v) {
        const poll = async () => {
          if (!v.src || v.ended) return capture();
          if (v.currentTime < AT) return after(0, poll);
          const resume = await p.stage.holdMovie(AT);
          capture();
          resume?.();
        };
        poll();
      } else {
        for (const at of OFFSETS) after(at * 1000 / p.timeScale, () => capture(at));
        // the bubble once its text is typed in full: the recordings tapped through by hand (sb_*) show the
        // whole text from the first moments (a tap completes the typing), which the moments above do not
        const chars = (e.detail.line.msg_text || '').replace(/\n/g, '').length;
        after((chars / 10 + 0.4) * 1000 / p.timeScale, () => capture('full'));
      }
    };
    p.addEventListener('textStart', this.onLine);
    p.addEventListener('finished', () => this.finish(section), { once: true });
    p.play(section, lines, videos, movies, startId, endId);
  }

  // (an exception here would end the player's loop without 'finished' and hang a batch: it becomes a row)
  async check(detail, ref) {
    const t0 = performance.now();
    try { await this.checkLine(detail, ref); } catch (e) {
      console.error(`compare: line ${detail.line.scenario_id}: ${e.stack || e}`);
      this.add({ n: detail.n, id: detail.line.scenario_id, text: detail.line.msg_text, name: detail.line.msg_character, checks: { error: { level: 'bad', note: String(e) } } });
    }
    this.checkMs += performance.now() - t0;
  }

  async checkLine({ line, n, elapsed }, ref) {
    this.currentId = null;                           // its time is up (it stays drawn while we check)
    const src = this.sighting(line);
    const row = { n, id: line.scenario_id, text: line.msg_text, name: line.msg_character, video: line.video, checks: {} };
    if (!src?.video || line._src?.kind === 'server_invisible') {
      row.checks.ref = { level: 'warn', note: line._src?.kind === 'server_invisible' ? 'not visible in recordings' : 'no reference' };
      return this.add(row);
    }
    // the reference unit this line came from, in the recording it came from (a section can
    // span recordings: 1001 opens in 07 and continues in 02)
    ref = await this.reference(src.video);
    const u = ref.lines.find(x => Math.abs(x.t - src.t) < 0.01) || ref.lines.reduce((a, b) => (Math.abs(b.t - src.t) < Math.abs(a.t - src.t) ? b : a));
    const nextU = ref.lines.find(x => x.t > u.end + 0.1);
    if (!line.video) {
      const tr = ratio(line.msg_text, u.text);
      row.checks.text = { level: tr >= 0.95 ? 'ok' : tr >= 0.8 ? 'warn' : 'bad', value: +tr.toFixed(2), ref: u.text };
      const nm = (line.msg_character || '').replace('???', '？？？');
      row.checks.speaker = { level: !u.name || nm === u.name ? 'ok' : 'bad', value: nm, ref: u.name };
    }
    // on-screen duration: the recordings run auto at ×1 (speed mode off); the
    // viewer runs ×5 to save time, so its durations are scaled back to game time.
    // Dialogue: how long the text is up (typing starts -> replaced; OCR samples every
    // 1/6 s); what follows a line (title cards, clips, card switches) is not its time.
    // Anime clips: from the clip start to the next text on screen.
    const started = this.textStart.get(line.scenario_id);
    // the text start in game seconds from the run's first line: start-to-start intervals against the reference (V2)
    const played = this.playStart.get(line.scenario_id);
    if (played != null) row.start = +((played - this.runStart) * this.player.timeScale / 1000).toFixed(3);
    row.refStart = u.t;
    // a clip plays at its own speed in the speed mode too (straightbet's x5 recordings: 25.3 s
    // of 10203 up 28.5 s), so its time is not scaled
    const gameMs = line.video ? elapsed : (started == null ? elapsed : performance.now() - started) * this.player.timeScale;
    // (a clip's subtitles are text on screen too: its end is the next line of the section)
    const afterClip = line.video && this.lines.map(x => this.sighting(x))
      .filter(s => s?.video === src.video && s.t > src.t + 0.5).sort((a, b) => a.t - b.t)[0];
    const refDur = (line.video ? (afterClip ? afterClip.t : src.t) - src.t : u.end - u.t + 1 / 6) * 1000;
    const r = gameMs / Math.max(refDur, 1);
    // a choice waits for the player in the recording: no timing to compare; nor do recordings
    // tapped through by hand (sb_*: straightbet8095, normalize_recording.py)
    if (line.branch_list.length < 2 && !src.video.startsWith('sb_')) {
      row.checks.timing = { level: r > 0.75 && r < 1.33 ? 'ok' : r > 0.5 && r < 2 ? 'warn' : 'bad',
                            value: `${(gameMs / 1000).toFixed(1)}s vs ${(refDur / 1000).toFixed(1)}s` };
    }
    // visual: the viewer and the recording at moments into the line (a clip: its frame at AT).
    // A moment counts while the line is up in the recording (OCR end, less a sample) and the
    // viewer captured it; with none, the latest the recording allows, against the live view.
    const shots = this.shots.get(line.scenario_id) || new Map();
    const upTo = u.end - u.t - 0.15;
    const speed = speedOf(src.video);
    let moments = line.video ? [[AT, src.t + AT]] : [...shots.keys()].filter(at => at !== 'full' && at / speed <= upTo).map(at => [at, u.t + at / speed]);
    if (!moments.length) moments = [[null, line.video ? src.t + AT : Math.min(u.t + AT, Math.max(u.t, u.end - 0.15))]];
    const sums = {}, frames = [];
    let thumbs = null;
    for (const [at, t] of moments) {
      const frame = await this.panelAt(src.video, t);
      const cv = (at != null && shots.get(at)) || this.app.view;
      const f = { at };
      for (const [k, reg] of Object.entries(REGIONS)) {
        f[k] = +corr(grayRegion(cv, cv.width, cv.height, reg), grayRegion(frame, PANEL.w, PANEL.h, reg)).toFixed(2);
        sums[k] = (sums[k] || 0) + f[k];
      }
      // the scene's brightness on both sides (0-255): in dark scenes (the black fog closing in) the correlation is noise
      // on a near-uniform frame, the level is what can be compared (V4)
      const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
      f.level = [grayRegion(cv, cv.width, cv.height, REGIONS.scene), grayRegion(frame, PANEL.w, PANEL.h, REGIONS.scene)]
        .map((a, i) => +(i ? screenLevel(src.video, mean(a)) : mean(a)).toFixed(1));
      const mine = grayRegion(cv, cv.width, cv.height, FIT_VIEWER);
      f.fit = Object.fromEntries(FIT_ZOOMS.map(z => [+z.toFixed(3), +corr(mine, grayRegion(frame, PANEL.w, PANEL.h, zoomed(FIT_VIEWER, z))).toFixed(2)]));
      // &keep=1: the card region of both, small, as data URLs (V3: looking at poses side by side)
      if (QUERY.get('keep')) f.img = [cv, frame].map((c, i) => {
        const [x0, y0, x1, y1] = REGIONS.card, w = i ? PANEL.w : c.width, h = i ? PANEL.h : c.height;
        const k = document.createElement('canvas');
        k.width = 125; k.height = 140;
        k.getContext('2d').drawImage(c, x0 * w, y0 * h, (x1 - x0) * w, (y1 - y0) * h, 0, 0, 125, 140);
        return k.toDataURL('image/jpeg', 0.8);
      });
      frames.push(f);
      if (!thumbs || at === AT) thumbs = [this.thumb(cv), this.thumb(frame)];
    }
    for (const k of Object.keys(REGIONS)) {
      const c = sums[k] / frames.length;
      row.checks[k] = { level: c >= 0.7 ? 'ok' : c >= 0.45 ? 'warn' : 'bad', value: +c.toFixed(2) };
    }
    // bubble with the text complete on both sides: the viewer once typed in full, the recording at the end of the line
    if (!line.video && shots.get('full')) {
      const frame = await this.panelAt(src.video, Math.max(u.t, u.end - 0.15));
      const cv = shots.get('full');
      const c = corr(grayRegion(cv, cv.width, cv.height, REGIONS.bubble), grayRegion(frame, PANEL.w, PANEL.h, REGIONS.bubble));
      row.checks.bubble_full = { level: c >= 0.7 ? 'ok' : c >= 0.45 ? 'warn' : 'bad', value: +c.toFixed(2) };
    }
    row.frames = frames;
    row.fit = Object.fromEntries(Object.keys(frames[0].fit).map(z => [z, +(frames.reduce((a, f) => a + f.fit[z], 0) / frames.length).toFixed(2)]));
    row.thumbs = thumbs;
    row.ref = { video: src.video, t: u.t };
    row.speed = speed;
    this.add(row);
  }

  // (a range of lines keeps its thumbnails in the report: twice the size, to inspect)
  thumb(src) {
    const c = document.createElement('canvas'), k = this.partial ? 2 : 1;
    c.width = 108 * k; c.height = 144 * k;
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }

  add(row) {
    this.rows.push(row);
    this.onRow?.(row);
    const tr = document.createElement('tr');
    const chks = Object.entries(row.checks).map(([k, v]) =>
      `<span class="chk ${v.level}" title="${(v.ref ?? v.note ?? '').toString().replace(/"/g, '&quot;')}">${k}${v.value != null ? ' ' + v.value : ''}</span>`).join('');
    tr.innerHTML = `<td class="n">${row.id}</td><td>${row.video ? '🎬 ' + row.video : (row.name ? `<b>${row.name}</b> ` : '') + (row.text || '').slice(0, 60)}`
      + (row.thumbs ? `<div class="thumbs"><img src="${row.thumbs[0]}" title="viewer"><img src="${row.thumbs[1]}" title="recording"></div>` : '')
      + `</td><td>${chks}</td>`;
    if (row.ref) tr.onclick = () => this.seek(row.ref.video, row.ref.t);
    $('#diffs tbody').appendChild(tr);
    tr.scrollIntoView({ block: 'nearest' });
  }

  finish(section) {
    const p = this.player;
    p.afterLine = null; p.chooser = null; p.setSpeed(false); p.setAuto(false);
    p.removeEventListener('textStart', this.onLine);
    const all = this.rows.flatMap(r => Object.entries(r.checks).map(([k, v]) => [k, v.level]));
    const count = lv => all.filter(([, l]) => l === lv).length;
    $('#summary').textContent = `${section.id}: ${this.rows.length} lines · ${count('ok')} ok · ${count('warn')} warn · ${count('bad')} bad`;
    this.report = { section: section.id, recording: this.recording, rows: this.rows.map(({ thumbs, ...r }) => (this.partial ? { ...r, thumbs } : r)),
                    timing: { runMs: Math.round(performance.now() - (this.runStart ?? performance.now())), checkMs: Math.round(this.checkMs),
                              seekMs: Math.round(this.seekMs), seeks: this.seeks, lines: this.rows.length, store: { ...frameStats } } };
    $('#export-report').disabled = false;
  }

  export() {
    const blob = new Blob([JSON.stringify(this.report, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `compare_${this.report.section}.json`;
    a.click();
  }
}
