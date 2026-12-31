import * as PIXI from 'pixi.js';
import { loadUI } from './unityui.js';
import { Stage, W, H, releaseMedia } from './stage.js';
import { playMedia } from './media-lifecycle.js';
import { Player } from './player.js';
import { Backlog } from './backlog.js';
import { Shell } from './shell/shell.js';
import { settings, applyDisplaySettings, getAndroidResolution } from './shell/ui.js';
import { getCharacter } from './shell/characters.js';
import { LANGS, LANG_LABELS, getLang, setLang, initI18n, onLangChange, t, tr, trSpeaker, trRoute, trLine } from './i18n.js';
import { desktopWindow, toggleFullscreen } from './display-window.js';

window.PIXI = PIXI;   // pixi-live2d-display expects it

// Pixi's Ticker.update walks its callbacks with no catch: one that throws ends that frame's walk, so every callback after it
// (each Live2D model's update among them) stops running, and from the animation frame it stops the ticker altogether. A
// callback that throws is logged and skipped for that frame instead; the rest of the frame goes on. It is dropped only once
// it has thrown on DROP_AFTER frames in a row (a tween left on a destroyed object throws every frame): a one-off error (a
// Live2D model's update while the GPU is starved, a motion that failed to load) used to remove the model's update for good,
// and the model froze in its pose. The application's own render is never dropped, or nothing would be drawn again.
{
  const Listener = PIXI.Ticker.shared._head.constructor;
  const emit = Listener.prototype.emit;
  const DROP_AFTER = 60;
  let errorAt = 0;
  Listener.prototype.emit = function (deltaTime) {
    try {
      const next = emit.call(this, deltaTime);
      if (this._errors) this._errors = 0;
      return next;
    } catch (e) {
      const now = performance.now();
      const app = this.context?.renderer && this.context?.stage;
      this._errors = (this._errors || 0) + 1;
      if (!app && this._errors >= DROP_AFTER) {
        console.error(`a ticker callback threw on ${DROP_AFTER} frames in a row and was removed`, e);
        const next = this.next;
        this.destroy(true);
        return next;
      }
      if (now - errorAt > 5000) { errorAt = now; console.error(app ? 'a frame failed to render' : 'a ticker callback threw', e); }
      return this.next;
    }
  };
}
// A sprite whose texture was destroyed (a list freeing its rows' thumbnails while another screen shows the same picture)
// throws in every render, which ends that frame's drawing: it is skipped instead.
{
  const render = PIXI.Sprite.prototype._render;
  PIXI.Sprite.prototype._render = function (renderer) {
    if (!this._texture?._uvs || !this._texture.baseTexture) return;
    render.call(this, renderer);
  };
}

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const android = params.get('platform') === 'android';
if (android) document.body.classList.add('android');
const probe = android ? (window.recollectionProbe ??= { phase: 'module', section: 0, line: 0, taps: 0 }) : null;
// Two faces: the story menu (default), which lists only the sections rebuilt from the recordings and plays them like the
// game; and the developer view (?dev, and every unattended run: ?compare=, ?detect, ?framing) with every section,
// server data and calibration included, and the comparison pane
const dev = document.body.classList.contains('dev');
const opening = $('#opening');
const startup = $('#startup');
let skipOpening = null;
if (android) {
  window.recollectionBack = () => {
    if (opening && opening.isConnected && !opening.hidden) { skipOpening?.(); return true; }
    if (startup && startup.isConnected && !('waiting' in startup.dataset)) {
      startup.dispatchEvent(new CustomEvent('startupskip'));
      return true;
    }
    return false;
  };
}
const openingReady = (opening && !opening.hidden) ? new Promise(resolve => {
  const video = $('#opening-video');
  const skipBtn = $('#opening-skip');
  const unmuteBtn = $('#opening-unmute');
  let settled = false;
  let lastOpenTime = 0, lastOpenProgress = performance.now();
  const openWatchdog = setInterval(() => {
    if (settled || !video) return;
    const cur = video.currentTime || 0;
    if (cur > lastOpenTime + 0.01) {
      lastOpenTime = cur;
      lastOpenProgress = performance.now();
    } else if (document.hidden) {
      lastOpenProgress = performance.now();
    } else if (performance.now() - lastOpenProgress >= 7000) {
      finish();
    }
  }, 250);
  const finish = () => {
    if (settled) return;
    settled = true;
    clearInterval(openWatchdog);
    skipOpening = null;
    window.removeEventListener('keydown', onKey, true);
    window.ReCollectioNAndroid?.setKeepScreenOn?.(false);
    releaseMedia(video);
    if (startup && !('skipped' in startup.dataset)) {
      delete startup.dataset.waiting;
      startup.dataset.started = performance.now();
    }
    const done = () => { opening.remove(); resolve(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
    else opening.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.then(done, done);
  };
  skipOpening = finish;
  const onKey = e => {
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish();
    }
  };
  const enableSound = e => {
    e?.stopPropagation?.();
    if (!video) return;
    video.muted = false;
    video.volume = Math.max(0, Math.min(1, settings.bgm ?? 0.8));
    if (unmuteBtn) unmuteBtn.hidden = true;
    if (video.paused) playMedia(video).catch(finish);
  };
  window.addEventListener('keydown', onKey, true);
  skipBtn?.addEventListener('click', e => { e.stopPropagation(); finish(); }, { once: true });
  unmuteBtn?.addEventListener('click', enableSound);
  video?.addEventListener('click', () => {
    if (video.muted) enableSound();
    else finish();
  });
  if (!video) { finish(); return; }
  video.src = '/movie/opening.webm';
  video.volume = Math.max(0, Math.min(1, settings.bgm ?? 0.8));
  video.addEventListener('ended', finish, { once: true });
  video.addEventListener('error', finish, { once: true });
  window.ReCollectioNAndroid?.setKeepScreenOn?.(true);
  playMedia(video).catch(err => {
    if (settled) return;
    if (err?.name === 'NotAllowedError') {
      video.muted = true;
      if (unmuteBtn) unmuteBtn.hidden = false;
      playMedia(video).catch(finish);
    } else {
      finish();
    }
  });
}) : Promise.resolve();

const startupReady = openingReady.then(() => (startup && !('skipped' in startup.dataset) ? new Promise(resolve => {
  delete startup.dataset.waiting;
  startup.dataset.started = performance.now();
  const advance = () => {
    clearTimeout(timer);
    startup.removeEventListener('startupskip', advance);
    resolve();
  };
  const timer = setTimeout(advance, 2800);
  startup.addEventListener('startupskip', advance, { once: true });
}) : Promise.resolve()));
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clean = t => String(t || '').replace(/\[♪\]/g, '').trim();

async function main() {
  if (probe) probe.phase = 'renderer-starting';
  const app = new PIXI.Application({ width: W, height: H, backgroundColor: 0x000000, preserveDrawingBuffer: !android,
                                     antialias: !android, resolution: android ? getAndroidResolution() : 1, autoDensity: false });
  if (android && app.renderer.textureGC) {
    app.renderer.textureGC.maxIdle = 900;
    app.renderer.textureGC.checkCountMax = 300;
  }
  $('#stage').appendChild(app.view);
  if (probe) probe.phase = 'loading';
  // The GPU dropping the page's WebGL context (a reset under heavy load) stops all drawing until it is restored, and the
  // Live2D models keep no copy of their textures to upload again: logged, so a freeze can be told apart from one
  app.view.addEventListener('webglcontextlost', () => {
    if (probe) probe.contextLost = true;
    if (android) console.info('RECOLLECTION_CONTEXT_LOST');
    else console.warn('WebGL context lost');
  });
  app.view.addEventListener('webglcontextrestored', () => {
    if (probe) probe.contextLost = false;
    if (android) console.info('RECOLLECTION_CONTEXT_RESTORED');
    else console.warn('WebGL context restored');
  });
  // A hidden page gets no animation frames, which would freeze the UI clips and
  // the ticker-driven playback (unattended comparison runs, a covered pane).
  // Keep the ticker going from a MessageChannel loop, which isn't throttled.
  // A covered pane isn't "hidden" but gets about one frame a second, so the pump steps in
  // whenever the ticker has fallen behind, hidden or not.
  // That loop runs without pause and keeps a core busy, so play mode uses a light timer instead: about 30 frames a second
  // whenever the animation frames stop (a covered window, an embedded pane), nothing while they run.
  if (dev) {
    const pump = new MessageChannel();
    pump.port1.onmessage = () => {
      const now = performance.now();
      if (now - PIXI.Ticker.shared.lastTime >= 16) { PIXI.Ticker.shared.update(now); app.render(); }
      pump.port2.postMessage(0);
    };
    pump.port2.postMessage(0);
  } else if (!android) {
    setInterval(() => {
      if (document.body.classList.contains('hd-movie-active')) return;
      const now = performance.now();
      if (now - PIXI.Ticker.shared.lastTime >= 40) { PIXI.Ticker.shared.update(now); app.render(); }
    }, 33);
  }
  // Start-up, all at once: the fonts and sprites, the section index, the stage's tables, and in play mode the home
  // character's model. Play mode shows the home screen as soon as those are in; the story's GUI (player.init), the log and
  // the clip list load behind it (gameReady), and a story waits for them.
  const uiReady = loadUI();
  const i18nReady = initI18n();
  const json = u => fetch(u).then(r => r.json());
  const indexReady = json('/data/index.json');
  const stage = new Stage(app);
  if (!dev) { const c = getCharacter(settings.homeChara); for (const id of c?.pair || [c?.id]) stage.model(id); }
  const ui = new PIXI.Container();
  app.stage.addChild(stage.root, ui);
  const player = new Player(app, stage, ui);
  // play mode: the talk log over the scene (backlog.js) and the history of lines shown (stepping back, the log's content)
  const backlog = new Backlog(app, stage);
  player.backlog = backlog;
  let movies = [];
  const gameReady = (async () => {
    const moviesReady = json('/data/movies.json');
    const subtitlesReady = dev ? {} : fetch('/i18n/movie_subtitles.json')
      .then(response => response.ok ? response.json() : {}).catch(() => ({}));
    const hdMoviesReady = dev ? null : fetch('/movie-hd/index.json')
      .then(response => response.ok ? response.json() : null).catch(() => null);
    await Promise.all([uiReady, i18nReady]);
    await player.init();
    if (!dev) await backlog.init();
    [movies, player.movieSubtitles, player.hdMovies] = await Promise.all([moviesReady, subtitlesReady, hdMoviesReady]);
  })();
  if (dev) await gameReady;
  const history = [];
  const lineHistory = history;
  window.viewer = { app, stage, player, backlog, history };   // for debugging from the console
  player.addEventListener('status', e => { $('#status').textContent = e.detail; });
  player.addEventListener('line', e => {
    const l = e.detail.line;
    $('#status').textContent = `${current?.id ?? ''} · line ${l.scenario_id}` + (l._src?.video ? ` · ref ${l._src.video} @ ${l._src.t?.toFixed?.(1)}s` : '');
  });

  const index = await indexReady;
  // the comparison pane's code loads only in the developer view
  const compare = dev ? new (await import('./compare.js')).Compare(app, player, index) : null;
  let current = null;
  let shell = null;                       // play mode: the game shell (home, story select, menus: shell/shell.js)
  const cache = new Map();

  function fetchSection(section) {
    if (!cache.has(section.file)) {
      cache.set(section.file, (async () => {
        const lines = await (await fetch(`/data/scenario/${section.file}`)).json();
        const videos = section.videos ? await (await fetch(`/data/scenario/${section.file.replace('.json', '.videos.json')}`)).json() : [];
        return { lines, videos };
      })());
    }
    return cache.get(section.file);
  }

  async function load(section) {
    current = section;
    document.querySelectorAll('.section').forEach(el => el.classList.toggle('current', +el.dataset.id === section.id));
    return fetchSection(section);
  }

  async function play(section, startId = null, endId = null, opts = {}) {
    await gameReady;
    const { lines, videos } = await load(section);
    if (dev) location.hash = `s=${section.id}` + (startId ? `&l=${startId}` : '');
    if (mode === 'compare') return compare.run(section, lines, videos, movies, startId, endId);
    player.chooser = null;
    player.afterLine = null;
    // the story menu: choices wait for the player, unlabelled forks are not offered, a section's end leads on (sectionEnd)
    player.askChoices = !dev;
    player.skipUnlabelled = !dev;
    player.ownPoints = !dev;
    player.tapSkips = !dev;                // a tap between lines fast-forwards the transitions
    player.preloadAhead = dev || android ? 0 : 6; // avoid decoding several full-size textures simultaneously on phones
    if (!dev) {
      if (!opts.backStep) { navigating = false; backQueued = 0; }
      hideOverlay();
      backlog.close();
      // a fresh start from the menu begins a new history; continuing, stepping back and going back to a choice keep it
      if (!opts.keepHistory) history.length = 0;
      player.stop();
      if (!opts.resume) player.stage.stopBgm(0.3);       // stepping back keeps the music when the line had the same
      // start from a black screen: the previous section's picture, cards and text bubble would otherwise show between the
      // title card and the first line (its background change waits for the card dissolve). A card swap still running from
      // the old playback is let finish first, so it cannot put the old card back afterwards.
      await player.swapping;
      player.swapping = null;
      player.heldPanel = null;
      for (const p of Object.values(player.panels)) p?.show(false);
      player.stage.clear();
    }
    player.play(section, lines, videos, movies, startId, null, opts).catch(e => console.error(e));
  }

  // ---- story menu (play) ----
  // the story sections: rebuilt from the recordings (index.json `rebuilt`), and server-only chapters build_data.py marks
  // `playable` (新章4: never released, its synopsis as the game data kept it); calibration (chapter 99) left out
  const storyChapters = index.filter(ch => ch.id !== 99)
    .map(ch => {
      const secs = ch.sections.filter(s => (s.playable ?? s.rebuilt) && s.route !== 'calibration');
      return { ...ch, sections: ch.id >= 900 ? secs : secs.sort(byStory) };
    })
    .filter(ch => ch.sections.length);
  const story = storyChapters.flatMap(ch => ch.sections.map(s => ({ ...s, chapter: ch })));
  const storyById = new Map(story.map(s => [s.id, s]));
  // story order inside a chapter: episode (第N話), main route before IF routes, 前編 / - / 後編, 本編 before its Ver. variants
  function byStory(a, b) {
    const key = s => {
      const m = /第(\d+)話(?:-(前編|後編))?/.exec(s.name) || [];
      const route = s.route || '';
      const r = route === '本編' ? 0 : route.startsWith('本編') ? 1 : 2;
      return [m[1] ? +m[1] : 0, r === 2 ? 1 : 0, m[2] === '前編' ? 0 : m[2] === '後編' ? 2 : 1, r, route, s.id];
    };
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    return 0;
  }
  const routeTag = r => (r === '本編' ? '' : r.replace(/^本編：/, ''));
  const label = s => {
    const rt = trRoute(routeTag(s.route));
    return `${s.chapter?.id === 0 ? t('shell_prologue') : tr(clean(s.name))}${rt ? '  ' + rt : ''}`;
  };

  // where each scene starts: the first line of the scene met walking the script from its first line (all branches, breadth first)
  function sceneStarts(lines) {
    const by = new Map(lines.map(x => [x.scenario_id, x]));
    const first = new Map(), seen = new Set(), queue = [lines[0]?.scenario_id];
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id) || !by.has(id)) continue;
      seen.add(id);
      const x = by.get(id), sc = x._src?.scene;
      if (sc != null && !first.has(sc)) first.set(sc, id);
      for (const b of x.branch_list) {
        const t = b.transition_list?.[0];
        if (t && t.next_scenario_label !== 'FINISH') queue.push(t.next_scenario_id);
      }
    }
    for (const x of lines) if (x._src?.scene != null && !first.has(x._src.scene)) first.set(x._src.scene, x.scenario_id);
    return first;
  }

  // a section's panel in the menu: play from the start, from a scene, or from any line
  async function openDetail(el, s) {
    const open = !el.classList.contains('open');
    document.querySelectorAll('.section.open').forEach(x => { x.classList.remove('open'); x.querySelector('.detail')?.remove(); });
    if (!open) return;
    el.classList.add('open');
    const box = document.createElement('div');
    box.className = 'detail';
    box.onclick = e => e.stopPropagation();
    box.innerHTML = '<button class="primary start">▶ Play from the start</button><div class="scenes">loading…</div>';
    el.appendChild(box);
    box.querySelector('.start').onclick = () => play(s, null, null, { titleCard: true });
    const { lines } = await fetchSection(s);
    const starts = sceneStarts(lines);
    const scenes = box.querySelector('.scenes');
    scenes.innerHTML = '';
    for (const sc of s.scenes) {
      const b = document.createElement('button');
      b.className = 'scene';
      b.innerHTML = `<span class="num">${sc.num}</span>${esc(clean(sc.name))}`;
      const at = starts.get(sc.num);
      if (at == null) b.disabled = true;
      else b.onclick = () => play(s, at, null, { titleCard: true });
      scenes.appendChild(b);
    }
    // any line by its scenario id (the status bar shows the current one)
    const byId = new Map(lines.map(x => [x.scenario_id, x]));
    const row = document.createElement('div');
    row.className = 'line-pick';
    row.innerHTML = `<label>Line <input type="number" min="1" max="${Math.max(...byId.keys())}" placeholder="id"></label>`
      + '<button disabled>Go</button><div class="preview"></div>';
    box.appendChild(row);
    const input = row.querySelector('input'), go = row.querySelector('button'), preview = row.querySelector('.preview');
    input.oninput = () => {
      const x = byId.get(+input.value);
      go.disabled = !x;
      preview.textContent = x ? (`${x.msg_character ? x.msg_character + '：' : ''}${x.msg_text.replace(/\n/g, ' ')}`.slice(0, 80) || '(no text)') : '';
    };
    const goLine = () => { if (byId.has(+input.value)) play(s, +input.value); };
    go.onclick = goLine;
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') goLine(); };
  }

  function buildStoryMenu() {
    const list = $('#chapters');
    for (const ch of storyChapters) {
      const det = document.createElement('details');
      det.className = 'chapter';
      det.open = true;
      det.innerHTML = `<summary>${ch.id === 0 ? 'プロローグ' : esc(ch.name)}</summary>`;
      for (const s of ch.sections) {
        const el = document.createElement('div');
        el.className = 'section story';
        el.dataset.id = s.id;
        el.dataset.search = `${s.id} ${s.name} ${s.route} ${ch.name} ${s.scenes.map(x => x.name).join(' ')}`.toLowerCase();
        const tag = routeTag(s.route);
        const scenes = s.scenes.map(x => clean(x.name)).filter(x => x && x !== '???');
        el.innerHTML = `<div class="head"><span class="ep">${esc(ch.id === 0 ? 'プロローグ' : clean(s.name))}</span>`
          + (tag ? `<span class="tag ${/IF/.test(tag) ? 'if' : 'ver'}">${esc(tag)}</span>` : '') + '</div>'
          + `<div class="scenes-line">${esc(scenes.join(' · '))}</div>`;
        el.onclick = () => openDetail(el, s);
        det.appendChild(el);
      }
      list.appendChild(det);
    }
  }

  // ---- the end of a section: on to the next one in story order ----
  const overlay = $('#overlay');
  function hideOverlay() { overlay.hidden = true; overlay.innerHTML = ''; clearTimeout(overlay.timer); }
  function showOverlay(html, buttons, autoMs = 0) {
    hideOverlay();
    overlay.innerHTML = `<div class="card">${html}<div class="buttons"></div></div>`;
    const row = overlay.querySelector('.buttons');
    buttons.forEach(([text, fn, cls], i) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.className = cls || (i === 0 ? 'primary' : '');
      b.onclick = e => { e.stopPropagation(); hideOverlay(); fn(); };
      row.appendChild(b);
    });
    overlay.hidden = false;
    if (autoMs) overlay.timer = setTimeout(() => row.querySelector('button.primary')?.click(), autoMs);
  }
  // play mode: the same card as a game dialog (shell.confirm); buttons [label, fn, cls] with play-mode labels in .jp
  function notice({ kicker = '', title, text = '', jpTitle, jpText }, buttons, autoMs = 0) {
    if (dev || !shell) {
      return showOverlay(`${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ''}<h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ''}`,
        buttons.map(([l, fn, cls]) => [l.en || l, fn, cls]), autoMs);
    }
    const body = [kicker, jpText ?? text.replace(/<[^>]+>/g, '')].filter(Boolean).join('\n');
    shell.confirm(jpTitle || title, body, buttons.map(([l, fn, cls]) => [l.jp || l, fn, cls === 'primary' ? 'purple' : 'white']),
      { autoMs, onCancel: () => shell.goHome({ autosave: false }) });
  }
  // the last choice the player made, to go back to when a path breaks off
  let lastChoice = null;
  // (the event comes before the choice's gain is added, so `points` are the totals to go back to)
  player.addEventListener('choice', e => { lastChoice = { section: current, id: e.detail.line.scenario_id, points: [...player.points] }; });
  // the player's totals go on into the next section, as in the game
  const onward = x => play(x, null, null, { titleCard: true, points: [...player.points], keepHistory: true });

  // ---- history: every line shown since the start (play mode), for stepping back and the backlog ----
  // An entry is pushed when a line starts, with the memory points as they were then (before its choice, if it has one); a
  // choice made on it is attached. Backspace replays the line before, with its points, so a choice's gain is undone.
  player.addEventListener('line', e => {
    if (dev) return;
    history.push({ section: current, id: e.detail.line.scenario_id, line: e.detail.line, points: [...player.points] });
    if (navigating) {
      navigating = false;
      if (backQueued) { backQueued--; setTimeout(stepBack, 0); }
    }
  });
  player.addEventListener('choice', e => {
    const h = history.at(-1);
    if (!dev && h?.id === e.detail.line.scenario_id) h.choice = { pick: e.detail.pick, branch: e.detail.line.branch_list[e.detail.pick] };
  });
  let navigating = false, backQueued = 0;
  function stepBack() {
    if (dev || backlog.isOpen || shell?.screen !== 'game') return;
    if (navigating) { backQueued++; return; }            // presses during a step land one after another
    if (history.length < 2) return;
    history.pop();                                       // the line on screen
    const to = history.pop();                            // the one before: replayed, its 'line' event pushes it again
    navigating = true;
    play(to.section, to.id, null, { points: to.points, keepHistory: true, resume: true, backStep: true })
      .catch(() => { navigating = false; backQueued = 0; });
  }

  // ---- backlog (Stella.Scenes.ADV2.Log): this section's lines so far ----
  function logEntries() {
    const out = [];
    let i = history.length;
    while (i > 0 && history[i - 1].section?.id === current?.id) i--;
    for (const h of history.slice(i)) {
      const x = h.line;
      if (!x.video && x.msg_text) {
        const disp = trLine(x, player.overlay);
        const rawJp = x.msg_text.replace(/\n/g, '');
        const voice = (x.voice || '').split('\n').map(s => s.trim()).find(v => v.includes('advs_'));
        out.push(x.msg_character
          ? { name: disp.speaker, text: disp.text, jp: getLang() !== 'ja' ? rawJp : null, voice: voice ? `/voice/${voice}.ogg` : null }
          : { system: true, text: disp.text, jp: getLang() !== 'ja' ? rawJp : null });
      }
      // the option taken: Subaru's reply (route choices without one: the option's label), in the branch colours
      const b = h.choice?.branch;
      if (b) {
        const disp = trLine(x, player.overlay);
        const br = disp.branches[h.choice.pick];
        const rawB = ((b.msg_quote_subject ? b.msg_quote : '') || b.msg_quote_subject || b.msg_quote || '').replace(/\n/g, '');
        out.push({
          choice: true,
          name: trSpeaker('スバル'),
          text: (b.msg_quote_subject ? (br?.quote || b.msg_quote) : '') || br?.subject || br?.quote || b.msg_quote_subject || b.msg_quote || '',
          jp: getLang() !== 'ja' ? rawB : null,
        });
      }
    }
    return out;
  }
  let autoBeforeLog = false;
  function openLog() {
    if (dev || backlog.isOpen || !current) return;
    autoBeforeLog = player.auto;                         // the story waits while the log is open
    if (player.auto) player.setAuto(false);
    backlog.open(logEntries());
  }
  backlog.onClose = () => { if (autoBeforeLog) player.setAuto(true); };
  player.openLog = openLog;
  // the mouse wheel: up opens the log; in the log it scrolls, and down past the newest line closes it
  app.view.addEventListener('wheel', e => {
    if (dev || shell?.active) return;
    e.preventDefault();
    if (backlog.wheel(e.deltaY)) return;
    if (e.deltaY < 0 && overlay.hidden) openLog();
  }, { passive: false });
  // The next section: master data's next_section_id (index.json `next`), the prologue leading into chapter 1. Where the path
  // leaves for one of a route's versions, the 本編 section whose first scene follows the scene the script ended in (scene numbers
  // run on along the main route and its Ver. sections: 1002 leaves at scene 23 for 1026 ヴィルヘルムVer. (24-27), at 38 for 1027
  // ミミVer. (39-42), at 50 for 1025 ユリウスVer. (51-53)); IF routes number their scenes afresh, so they never match. Several
  // candidates and no match: the player picks (1003 -> 本編 or IFルート：クルシュ).
  function sectionEnd(section, last) {
    const s = storyById.get(section.id);
    if (!s) return;
    let cands = (s.next || []).map(id => storyById.get(id)).filter(Boolean).sort(byStory);
    if (!cands.length && s.chapter.id === 0) cands = story.filter(x => x.chapter.id > 0).slice(0, 1);
    const scene = last?._src?.scene;
    const firstScene = x => Math.min(...x.scenes.map(c => c.num));
    let follows = cands.filter(x => scene != null && x.route.startsWith('本編') && firstScene(x) === scene + 1);
    const lastScene = Math.max(...s.scenes.map(c => c.num));
    const branchNext = last?._src?.next_section != null ? storyById.get(last._src.next_section) : null;
    let pick = branchNext || (follows.length === 1 ? follows[0] : cands.length === 1 ? cands[0] : null);
    // button labels: English on the developer card, localized via i18n in the game shell
    const L = (en, jp) => ({ en, jp, toString: () => en });
    const again = [L('Play this section again', t('notice_play_again')), () => (shell ? shell.startStory(section, null, { titleCard: true }) : play(section, null, null, { titleCard: true })), 'secondary'];
    const menu = [L('Menu', t('notice_menu')), () => (shell ? shell.goHome({ autosave: false }) : document.body.classList.remove('menu-hidden')), 'secondary'];
    // セクション選択へ (as in the in-game menu): back to this section's flowchart (play mode only)
    const chart = shell ? [[L('Section select', t('notice_sections')), () => shell.goHome({ autosave: false, to: 'sections' }), 'secondary']] : [];
    // A FINISH before the section's last scene that no section continues is a gap in the rebuild, not the story's end: no
    // recording carried this path on (27 such ends in chapters 0-1, mostly where a 全選択肢 replay reloaded a choice). The line
    // after it in the file belongs to another path, so there is nothing safe to resume from; offer the last choice again.
    // a FINISH in a scene the master data marks as an END (is_end) is a route's own ending, even when later-numbered
    // scenes follow (3011's 本編 ends in scene 30, its IF：監獄王 is scene 2010; 2026-11-23, as find_dead_ends.py)
    const endSceneObj = s.scenes.find(c => c.num === scene);
    const endScene = endSceneObj?.end;
    const deadIfEnd = Boolean(
      endScene
      && /IF/.test(endSceneObj.route || '')
      && endSceneObj.route !== s.route
      && !cands.some(x => x.route === endSceneObj.route)
      && !(shell ? shell.story : story).some(x => shell?.prog?.conditions(x).some(c => (c.any || []).some(([sid, rr]) => sid === s.id && rr === endSceneObj.route)))
    );
    if (deadIfEnd) { cands = []; follows = []; pick = null; }
    if (scene != null && scene < lastScene && !endScene && !follows.length) {
      const back = lastChoice?.section?.id === section.id ? lastChoice : null;
      notice({ kicker: `${label(s)} · line ${last.scenario_id}`, title: 'The rebuilt script breaks off here',
               text: 'No recording carried this path any further.',
               jpTitle: t('notice_break_title'), jpText: t('notice_break_text') },
        [...(back ? [[L('Back to the last choice', t('notice_back_choice')), () => {
          // the history goes back to before that choice line, which is replayed
          let k = -1;
          for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].section?.id === section.id && history[i].id === back.id) { k = i; break; }
          }
          if (k >= 0) history.length = k;
          play(section, back.id, null, { points: back.points, keepHistory: k >= 0 });
        }, 'primary']] : []),
          ...(pick ? [[L(`Skip to ${label(pick)}`, t('notice_skip_to', label(pick))), () => onward(pick), back ? 'secondary' : 'primary']] : []),
          again, ...chart, menu]);
      return;
    }
    // cleared on the route of the scene it ended in (shell/progress.js: section locks, keys); with the story locks on, only
    // the sections that this opens (or that were open) are offered
    if (shell) {
      // the scenes of this play of the section (the history back to where it entered it): the route it is cleared on
      let k = -1;
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].section?.id !== section.id) { k = i; break; }
      }
      const played = history.slice(k + 1).map(h => h.line?._src?.scene);
      shell.markCleared(s, last, played);
      const open = x => shell.prog.sectionOpen(x);
      cands = cands.filter(open);
      follows = follows.filter(open);
      if (pick && !open(pick)) pick = null;
      // the game offers no choice here: the chart's NEXT is the section the route just ended on leads to
      // (shell/progress.js routeNext). The picker below is left for what that does not decide.
      if (!deadIfEnd && !pick && !follows.length) {
        const next = shell.prog.routeNext(s, last, cands, played);
        if (next && open(next)) pick = next;
      }
      if (!pick) pick = follows.length === 1 ? follows[0] : cands.length === 1 ? cands[0] : null;
    }
    const kicker = label(s);
    if (pick) {
      notice({ kicker, title: 'Section clear', text: `Next: <b>${esc(label(pick))}</b>`, jpTitle: t('notice_section_clear'), jpText: t('notice_next', label(pick)) },
        [[L('Continue ▶', t('notice_continue')), () => onward(pick), 'primary'], again, ...chart, menu], player.auto ? 4000 : 0);
    } else if (cands.length) {
      notice({ kicker, title: 'Section clear', text: 'Where to next?', jpTitle: t('notice_section_clear'), jpText: t('notice_where_next') },
        [...cands.map(x => [label(x), () => onward(x), 'primary']), again, ...chart, menu]);
    } else {
      const endRoute = endSceneObj?.route || s.route;
      const ifEnd = /IF/.test(endRoute);
      const routeEnd = !ifEnd && endRoute && endRoute !== '本編' && endRoute !== '本編ルート';
      notice({ kicker, title: 'Section clear',
               text: ifEnd ? 'End of this IF route.' : routeEnd ? 'End of this route.' : 'End of this chapter.',
               jpTitle: t('notice_section_clear'),
               jpText: t(ifEnd ? 'notice_end_if' : routeEnd ? 'notice_end_route' : 'notice_end_chapter') },
        [[L('Menu', t('notice_menu')), menu[1], 'primary'], again, ...chart]);
    }
  }
  player.addEventListener('finished', e => { if (!dev) sectionEnd(e.detail.section, e.detail.last); });

  // ---- toolbar (story menu) ----
  const textKeys = ['toolbar_text_normal', 'toolbar_text_fast', 'toolbar_text_instant'];
  function syncToolbar() {
    $('#tb-menu').textContent = t('toolbar_menu');
    $('#tb-auto').textContent = t('toolbar_auto');
    $('#tb-speed').textContent = t('toolbar_speed');
    $('#tb-auto').classList.toggle('active', player.auto);
    $('#tb-speed').classList.toggle('active', player.speed);
    $('#tb-text').textContent = `${t('toolbar_text_prefix')}: ${t(textKeys[player.textOption])}`;
    $('#tb-back').textContent = t('toolbar_back');
    $('#tb-log').textContent = t('toolbar_log');
    const langBtn = $('#tb-lang');
    if (langBtn) langBtn.textContent = getLang().toUpperCase();
    const hint = $('#toolbar .hint');
    if (hint) hint.textContent = t('toolbar_hint');
  }
  const refresh = player.refreshButtons.bind(player);
  player.refreshButtons = () => { refresh(); syncToolbar(); };   // the in-game AUTO / SPEED buttons as well
  const toggleMenu = () => document.body.classList.toggle('menu-hidden');
  const cycleText = () => { player.textOption = (player.textOption + 1) % 3; syncToolbar(); };
  const cycleLang = () => setLang(LANGS[(LANGS.indexOf(getLang()) + 1) % LANGS.length]);
  $('#tb-menu').onclick = toggleMenu;
  $('#tb-auto').onclick = () => player.setAuto(!player.auto);
  $('#tb-speed').onclick = () => player.setSpeed(!player.speed);
  $('#tb-text').onclick = cycleText;
  $('#tb-full').onclick = toggleFullscreen;
  $('#tb-back').onclick = () => stepBack();
  $('#tb-log').onclick = () => openLog();
  if ($('#tb-lang')) $('#tb-lang').onclick = cycleLang;
  onLangChange(syncToolbar);
  i18nReady.then(syncToolbar);

  // ---- section browser (developer view: every section, with its data source) ----
  if (!dev) buildStoryMenu();
  const list = $('#chapters');
  for (const ch of dev ? index : []) {
    const det = document.createElement('details');
    det.className = 'chapter';
    det.open = ch.id <= 1;
    det.innerHTML = `<summary>${ch.title} ${ch.name}</summary>`;
    for (const s of ch.sections) {
      const el = document.createElement('div');
      el.className = 'section';
      el.dataset.id = s.id;
      el.dataset.search = `${s.id} ${s.name} ${s.route} ${ch.name}`.toLowerCase();
      el.innerHTML = `<span class="id">${s.id}</span><span>${s.name || '—'}`
        + `<span class="badge ${s.rebuilt ? 'rebuilt' : 'server'}">${s.rebuilt ? 'rebuilt' : 'server'}</span></span>`
        + `<span class="route">${s.route}</span>`;
      el.onclick = () => play(s);
      det.appendChild(el);
    }
    list.appendChild(det);
  }
  $('#filter').onkeydown = e => e.stopPropagation();
  $('#filter').oninput = e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('.section').forEach(el => { el.hidden = !!q && !el.dataset.search.includes(q); });
    document.querySelectorAll('details.chapter').forEach(d => {
      const any = [...d.querySelectorAll('.section')].some(el => !el.hidden);
      d.hidden = !any;
      if (q && any) d.open = true;
    });
  };

  // ---- modes ----
  let mode = 'manual';
  document.querySelectorAll('.modes button').forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    document.querySelectorAll('.modes button').forEach(x => x.classList.toggle('active', x === b));
    $('#compare').hidden = mode !== 'compare';
    document.body.style.gridTemplateColumns = mode === 'compare' ? '300px 1fr 480px' : '300px 1fr';
    player.stop();
  });
  $('#run-compare').onclick = () => current && play(current);
  // 1002~all: every route of a branching section, as legs: the first from line 1, each next from the
  // target of a choice option no leg has taken yet; a leg stops where it meets a line already compared,
  // so shared lines are rendered once. Returns one report holding the rows of all legs.
  async function coverRoutes(section) {
    const { lines } = await load(section);
    const byId = new Map(lines.map(x => [x.scenario_id, x]));
    const visited = new Set(), queued = new Set(), rows = [], legs = [];
    const target = b => b?.transition_list?.[0]?.next_scenario_id;
    compare.cover = (line, branches) => {
      // an untaken option's target joins the queue; this leg takes the first one nobody has reached
      const fresh = branches.map((b, i) => i).filter(i => target(branches[i]) != null && !visited.has(target(branches[i])) && !queued.has(target(branches[i])));
      const take = fresh.length ? fresh[0] : 0;
      branches.forEach((b, i) => { const t = target(b); if (i !== take && t != null && !visited.has(t)) queued.add(t); });
      queued.delete(target(branches[take]));
      return take;
    };
    player.until = line => visited.has(line.scenario_id);
    compare.onRow = row => visited.add(row.id);
    const queue = [lines[0].scenario_id];
    try {
      while (queue.length) {
        const start = queue.shift();
        if (visited.has(start)) continue;
        const before = rows.length;
        const done = new Promise(r => player.addEventListener('finished', r, { once: true }));
        await play(section, start, null);
        await done;
        await new Promise(r => setTimeout(r, 100));
        rows.push(...compare.report.rows);
        legs.push({ start, lines: compare.report.rows.length });
        $('#status').textContent = `${section.id}: ${visited.size}/${lines.length} lines, ${legs.length} legs`;
        queue.push(...[...queued].filter(x => !visited.has(x)));
        queued.clear();
      }
    } finally { compare.cover = null; player.until = null; compare.onRow = null; }
    return { section: section.id, recording: 'all routes', legs, unreached: lines.filter(x => !visited.has(x.scenario_id)).map(x => x.scenario_id), rows };
  }
  // ?compare=1014,1009:170-185,1028@3,...: run the comparison for each section, a range
  // of its lines, or one of its scenes, unattended, and save each report to
  // archive/detect/compare_<item>.json. window.__done is set at the end (tools/run.mjs).
  const batch = new URLSearchParams(location.search).get('compare');
  if (batch) {
    document.querySelector('.modes button[data-mode="compare"]').click();
    (async () => {
      const saved = [];
      const tag = new URLSearchParams(location.search).get('tag');
      const merge = new URLSearchParams(location.search).get('merge');   // one report (compare_<merge>.json) for all items
      const merged = [];
      for (const item of batch.split(',')) {
        const [, sid, sep, a, b] = item.match(/^(\d+)(?:([:@])(\d+)(?:-(\d+))?|(~all))?$/) || [];
        const section = index.flatMap(c => c.sections).find(s => s.id === +sid);
        if (!section) continue;
        let from = sep === ':' ? +a : null, to = sep === ':' ? +b || null : null;
        if (sep === '@') {
          // a scene: its first and last line (file order) bound the run
          const { lines } = await load(section);
          const inScene = lines.filter(x => x._src?.scene === +a);
          if (!inScene.length) continue;
          [from, to] = [inScene[0].scenario_id, inScene.at(-1).scenario_id];
        }
        let report;
        if (item.endsWith('~all')) {
          report = await coverRoutes(section);
        } else {
          const done = new Promise(r => player.addEventListener('finished', r, { once: true }));
          await play(section, from, to);
          await done;
          await new Promise(r => setTimeout(r, 100));      // let Compare.finish build the report
          report = compare.report;
        }
        if (merge) { merged.push(...report.rows.map(r => ({ ...r, section: section.id }))); continue; }
        const name = `compare_${item.replace(/[:@]/, '_').replace('~', '_')}${tag ? '_' + tag : ''}.json`;
        await fetch(`/__save?name=${name}`, { method: 'POST', body: JSON.stringify(report, null, 1) });
        saved.push(name);
      }
      if (merge) {
        const name = `compare_${merge}.json`;
        await fetch(`/__save?name=${name}`, { method: 'POST', body: JSON.stringify({ section: merge, rows: merged }) });
        saved.push(name);
      }
      $('#status').textContent = 'comparison batch done';
      window.__done = { saved };
    })().catch(e => { window.__done = { error: String(e) }; });
    return;
  }
  // ?detect[&files=a.json,b.json]: render-and-match cards/motions against the recordings
  if (new URLSearchParams(location.search).has('detect')) {
    const { run } = await import('./detect.js');
    window.detection = run(app, s => { $('#status').textContent = s; });
    window.detection.then(() => { window.__done = { detect: true }; }, e => { window.__done = { error: String(e) }; });
    return;
  }
  // ?framing: how large each recording shows the scene (archive/detect/framing.json)
  if (new URLSearchParams(location.search).has('framing')) {
    const { run } = await import('./framing_fit.js');
    run(app, s => { $('#status').textContent = s; }).then(() => { window.__done = { framing: true }; }, e => { window.__done = { error: String(e) }; });
    return;
  }
  // deep link (developer view): #s=<section>&l=<line>
  const h = new URLSearchParams(location.hash.slice(1));
  const linked = dev && h.get('s') && index.flatMap(c => c.sections).find(s => s.id === +h.get('s'));
  if (linked) play(linked, h.get('l') ? +h.get('l') : null);

  // ---- play mode: the game shell. The page starts on its home screen; the story plays inside the game frame only ----
  if (!dev) {
    if (location.hash) window.history.replaceState(null, '', location.pathname + location.search);
    // a section's first background (chapter and section thumbnails)
    const sectionBg = async section => (await fetchSection(section)).lines.find(x => x.bg_picture)?.bg_picture?.trim() || null;
    shell = new Shell({
      app, stage, player, story, chapters: index, history: lineHistory, gameReady,
      play: (s, startId, endId, opts = {}) => play(s, startId, endId, opts),
      sectionBg, sectionFile: fetchSection,
      applyDisplay: () => applyDisplaySettings(app, stage, { player, backlog, shell }),
    });
    await Promise.all([uiReady, i18nReady]);
    applyDisplaySettings(app, stage, { player, backlog });
    await shell.init();
    if (android && !dev) {
      let resizeTimer = null;
      const onResize = () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => applyDisplaySettings(app, stage, { player, backlog, shell }), 150);
      };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', onResize);
    }
    shell.history = lineHistory;
    window.viewer.shell = shell;
    if (android) {
      probe.phase = 'ready';
      window.recollectionRendererLost = () => Boolean(app.renderer.gl?.isContextLost());
      player.addEventListener('line', ({ detail }) => {
        probe.section = Number(player.section?.id) || 0;
        probe.line = Number(detail.line.scenario_id) || 0;
        console.info(`RECOLLECTION_LINE ${Number(player.section?.id)} ${Number(detail.line.scenario_id)}`);
      });
      app.stage.on('pointertap', () => { probe.taps++; console.info('RECOLLECTION_TAP'); });
      console.info('RECOLLECTION_VIEWER_READY');
    }
    if (android) window.recollectionBack = () => {
      if (opening && opening.isConnected && !opening.hidden) { skipOpening?.(); return true; }
      const apkNotice = $('#android-apk-notice');
      if (apkNotice) { apkNotice.querySelector('.apk-notice-close')?.click(); return true; }
      if (startup && startup.isConnected && !('waiting' in startup.dataset)) {
        startup.dispatchEvent(new CustomEvent('startupskip'));
        return true;
      }
      if (player.skipActiveHdMovie?.()) return true;
      if (app.renderer.gl?.isContextLost()) return false;
      if (backlog.isOpen) { backlog.close(); return true; }
      if (player.uiMode !== 0) { player.setUiMode(0); return true; }
      if (shell.active || shell.screen !== 'game') {
        if (shell.screen === 'home' && !shell.dialogs.length && !shell.current?.zoomed) return false;
        shell.back();
      } else shell.openMenu();
      return true;
    };
    player.menuAlways = true;                          // the in-game MENU button, prologue included
    player.openMenu = () => shell.openMenu();
    player.blockInput = () => shell.active;            // taps on the shell never reach the story
    gameReady.then(() => { if (shell.screen !== 'game') player.gui.view.visible = false; });
    // the resume point follows the story line by line (its thumbnail is taken when leaving for home)
    player.addEventListener('line', e => {
      if (shell.screen !== 'game') return;
      shell.autosave(false);
      shell.lineShown(current, e.detail.line);        // a line announcing a key earns it
    });
    // choice options that need a key (shell/progress.js): the player shows them locked and does not let them be picked
    player.choiceLock = line => shell.prog.choiceLocks(current, line, player.points);
    const resuming = android && params.get('resume') === '1' && !!shell.saves.auto;
    if (!resuming) await shell.show('home');
    await startupReady;
    if (startup && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await startup.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.catch(() => {});
    }
    startup?.remove();
    $('#stage-wrap').inert = false;
    showLegacyAndroidUpdateNotice();
    if (desktopWindow || window.ReCollectioNAndroid || navigator.userActivation?.hasBeenActive) shell.unlockAudio();
    if (resuming) await shell.loadSave(shell.saves.auto);
    else shell.warm();
  }

  // ---- Ctrl & hold-to-peek JP in the story (play mode) ----
  const HOLD_MS = 300;
  let ctrlTimer = null;
  const storyHasKeys = () => shell && shell.screen === 'game' && !shell.active && !backlog.isOpen && overlay.hidden;
  const ctrlUp = () => { clearTimeout(ctrlTimer); ctrlTimer = null; if (player.holdSkip) player.setHoldSkip(false); };
  if (!dev) {
    window.addEventListener('keyup', e => {
      if (e.key === 'Control') ctrlUp();
      if (e.key === 'j' || e.key === 'J') player.setPeekJa(false);
    });
    window.addEventListener('blur', () => { ctrlUp(); player.setPeekJa(false); });
  }

  const ROW_STEP = 234, PAGE_STEP = 234 * 6;            // the backlog's row (ReuseScroll size) and a page of rows
  // right click, play mode: back in the shell (the open dropdown or dialog, else the screen before; the picture viewer handles
  // its own; on home it shows and hides the menus, the zoomed home); in the story it only closes the log (backlog.js). The
  // browser's menu never opens over the game.
  if (!dev) {
    window.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (shell?.consumeContextMenu?.()) return;
      if (shell?.active && !backlog.isOpen) shell.back({ toggle: true });
    });
  }

  window.addEventListener('keydown', e => {
    // F11 and Alt+Enter: full screen (the page's, so the browser's own F11 mode does not stack on it)
    if (e.key === 'F11' || (e.key === 'Enter' && e.altKey)) { e.preventDefault(); if (!e.repeat) toggleFullscreen(); return; }
    if (!dev && e.key === 'F2') {
      e.preventDefault();
      const next = LANGS[(LANGS.indexOf(getLang()) + 1) % LANGS.length];
      setLang(next).then(() => shell?.toast?.(LANG_LABELS[next]));
      return;
    }
    if (!dev && e.key === 'F5') {
      e.preventDefault();
      if (storyHasKeys()) shell.quickSave();
      return;
    }
    if (!dev && e.key === 'F9') {
      e.preventDefault();
      if (shell && !backlog.isOpen) shell.quickLoad();
      return;
    }
    if (!dev && e.key === 'Control') {
      if (!e.repeat && !ctrlTimer && storyHasKeys()) {
        player.skipNow();
        ctrlTimer = setTimeout(() => { if (storyHasKeys()) player.setHoldSkip(true); }, HOLD_MS);
      }
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (!dev && player.uiHidden && (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter' || e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      player.setUiMode(0);
      return;
    }
    if (!dev && player.uiMode === 1 && e.key === 'Escape' && storyHasKeys()) {
      e.preventDefault();
      player.setUiMode(0);
      return;
    }
    // play mode: the shell's screens and dialogs take the keys; in the story, Esc opens the in-game menu
    if (shell && !backlog.isOpen && (shell.active || e.key === 'Escape')) {
      if (shell.key(e)) { e.preventDefault(); return; }
    }
    // the backlog: arrows / page keys scroll, Esc, L or Backspace close it
    if (!dev && backlog.isOpen) {
      const step = { ArrowUp: -ROW_STEP, ArrowDown: ROW_STEP, PageUp: -PAGE_STEP, PageDown: PAGE_STEP }[e.key];
      if (step) { e.preventDefault(); backlog.scrollBy(step); }
      if (e.key === 'Escape' || e.key === 'l' || e.key === 'Backspace') { e.preventDefault(); backlog.close(); }
      return;
    }
    if (!dev && storyHasKeys()) {
      if (e.key === 'h' || e.key === 'H') { e.preventDefault(); player.cycleUiMode(); return; }
      if (e.key === 'v' || e.key === 'V') { e.preventDefault(); player.replayVoice(); return; }
      if ((e.key === 'j' || e.key === 'J') && !e.repeat) { e.preventDefault(); player.setPeekJa(true); return; }
    }
    // Backspace steps back a line (also from a section's end card)
    if (!dev && e.key === 'Backspace') { e.preventDefault(); stepBack(); return; }
    if (!dev && e.key === 'l') { openLog(); return; }
    if (!overlay.hidden) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); overlay.querySelector('button.primary')?.click(); }
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (dev) player.wake?.('tap'); else player.tap(); }
    if (player.pendingChoice && (e.key === 'ArrowLeft' || e.key === '1')) player.pendingChoice(0);
    if (player.pendingChoice && (e.key === 'ArrowRight' || e.key === '2')) player.pendingChoice(1);
    if (e.key === 'a') player.setAuto(!player.auto);
    if (e.key === 's') player.setSpeed(!player.speed);
    if (!dev && e.key === 't') cycleText();
    if (!dev && e.key === 'f' && !e.repeat) toggleFullscreen();
    if (!dev && e.key === 'Escape') toggleMenu();
  });
}

main().catch(e => {
  if (probe) probe.phase = 'startup-error';
  console.error(e);
  skipOpening?.();
  startup?.remove();
  const error = document.createElement('pre');
  error.id = 'startup-error';
  error.textContent = e.stack || String(e);
  document.body.append(error);
});

function showLegacyAndroidUpdateNotice() {
  if (!android || !window.ReCollectioNAndroid || typeof window.ReCollectioNAndroid.getAppVersion === 'function') return;
  try {
    if (sessionStorage.getItem('recollection.notice.apk.0223') === '1') return;
  } catch {}
  if (document.getElementById('android-apk-notice')) return;
  const RELEASE_URL = 'https://jokerister.github.io/ReCollectioN/';
  const copyText = {
    ru: {
      badge: 'ВАЖНО',
      title: 'Скачайте и установите новый APK (v0.7.3)',
      callout: 'СКАЧАЙТЕ И УСТАНОВИТЕ НОВЫЙ APK ПОВЕРХ ТЕКУЩЕГО (НЕ УДАЛЯЙТЕ ПРИЛОЖЕНИЕ)',
      body: 'Чтобы в игру пришли все исправления (а не только перевод), установите ReCollectioN-Android-0.7.3.apk поверх старого — все сохранения и файлы игры останутся на месте. Следующие обновления будут приходить уже внутри приложения.',
      copy: 'Скопировать ссылку',
      copied: 'Скопировано!',
      close: 'Понятно',
    },
    ja: {
      badge: '重要',
      title: '新しいAPKをダウンロードして上書きインストール（v0.7.3）',
      callout: '現在のアプリを削除せず、新しいAPKを上書きインストールしてください',
      body: '翻訳だけでなくゲーム本体の修正をすべて反映するため、ReCollectioN-Android-0.7.3.apk をそのまま上書きインストールしてください（セーブデータとゲームファイルは保持されます）。次回からはアプリ内で直接アップデートが届きます。',
      copy: 'リンクをコピー',
      copied: 'コピーしました',
      close: '閉じる',
    },
    es: {
      badge: 'IMPORTANTE',
      title: 'Descarga e instala el nuevo APK (v0.7.3)',
      callout: 'DESCARGA E INSTALA EL NUEVO APK ENCIMA DEL ACTUAL (NO DESINSTALES LA APP)',
      body: 'Para recibir todas las correcciones del juego (y no solo la traducción), instala ReCollectioN-Android-0.7.3.apk encima de tu versión actual — tus partidas y archivos se mantendrán intactos. Las próximas actualizaciones llegarán dentro de la aplicación.',
      copy: 'Copiar enlace',
      copied: '¡Copiado!',
      close: 'Entendido',
    },
    fr: {
      badge: 'AVIS IMPORTANT',
      title: 'Télécharge et installe le nouvel APK (v0.7.3)',
      callout: 'TÉLÉCHARGE ET INSTALLE LE NOUVEL APK PAR-DESSUS L\'ACTUEL (NE DÉSINSTALLE PAS L\'APPLI)',
      body: 'Pour recevoir toutes les corrections du jeu (et pas seulement la traduction), installe ReCollectioN-Android-0.7.3.apk par-dessus ta version actuelle — tes sauvegardes et fichiers resteront intacts. Les prochaines mises à jour arriveront directement dans l\'application.',
      copy: 'Copier le lien',
      copied: 'Copié !',
      close: 'Compris',
    },
    pt: {
      badge: 'IMPORTANTE',
      title: 'Baixe e instale o novo APK (v0.7.3)',
      callout: 'BAIXE E INSTALE O NOVO APK SOBRE O ATUAL (NÃO DESINSTALE O APP)',
      body: 'Para receber todas as correções do jogo (e não apenas a tradução), instale o ReCollectioN-Android-0.7.3.apk sobre a sua versão atual — seus saves e arquivos permanecerão intactos. As próximas atualizações chegarão dentro do aplicativo.',
      copy: 'Copiar link',
      copied: 'Copiado!',
      close: 'Entendido',
    },
    vi: {
      badge: 'QUAN TRỌNG',
      title: 'Tải và cài đặt APK mới (v0.7.3)',
      callout: 'TẢI VÀ CÀI ĐẶT APK MỚI ĐÈ LÊN BẢN HIỆN TẠI (KHÔNG GỠ ỨNG DỤNG)',
      body: 'Để cập nhật toàn bộ bản sửa lỗi của game (không chỉ phần dịch), hãy cài ReCollectioN-Android-0.7.3.apk đè lên bản đang có — dữ liệu lưu và tệp game đều được giữ nguyên. Các bản cập nhật sau sẽ tự động có ngay trong ứng dụng.',
      copy: 'Sao chép liên kết',
      copied: 'Đã sao chép!',
      close: 'Đã hiểu',
    },
    en: {
      badge: 'IMPORTANT',
      title: 'Download & Install the New APK (v0.7.3)',
      callout: 'DOWNLOAD & INSTALL THE NEW APK OVER YOUR CURRENT APP (DO NOT UNINSTALL)',
      body: 'To apply all game & engine fixes (not just translations), install ReCollectioN-Android-0.7.3.apk directly over your current version — your saves and game files will stay intact. Future updates will arrive automatically inside the app.',
      copy: 'Copy Releases Link',
      copied: 'Copied!',
      close: 'Got it',
    },
  };
  const msg = copyText[getLang()] || copyText.en;
  const overlayEl = document.createElement('div');
  overlayEl.id = 'android-apk-notice';
  overlayEl.setAttribute('role', 'dialog');
  overlayEl.setAttribute('aria-modal', 'true');
  const card = document.createElement('div');
  card.className = 'apk-notice-card';
  const badge = document.createElement('span');
  badge.className = 'apk-notice-badge';
  badge.textContent = msg.badge;
  const heading = document.createElement('h2');
  heading.textContent = msg.title;
  const callout = document.createElement('div');
  callout.className = 'apk-notice-callout';
  callout.textContent = msg.callout;
  const body = document.createElement('p');
  body.textContent = msg.body;
  const urlBox = document.createElement('div');
  urlBox.className = 'apk-notice-url';
  urlBox.textContent = RELEASE_URL;
  const actions = document.createElement('div');
  actions.className = 'apk-notice-actions';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'apk-notice-copy';
  copyBtn.textContent = msg.copy;
  copyBtn.onclick = () => {
    const done = () => { copyBtn.textContent = msg.copied; };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(RELEASE_URL).then(done, fallbackCopy);
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      const ta = document.createElement('textarea');
      ta.value = RELEASE_URL;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
      done();
    }
  };
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'apk-notice-close';
  closeBtn.textContent = msg.close;
  closeBtn.onclick = () => {
    try { sessionStorage.setItem('recollection.notice.apk.0223', '1'); } catch {}
    overlayEl.remove();
  };
  actions.append(copyBtn, closeBtn);
  card.append(badge, heading, callout, body, urlBox, actions);
  overlayEl.append(card);
  document.body.append(overlayEl);
}
