// Widgets for the game shell (home, story select, menus), drawn the way the client's uGUI prefabs draw them.
//
// Everything is laid out in the client's GUI design frame, 1080 x 1920 (SafeFrame / SetCanvasBounds), fitted into the
// 1080 x 1440 stage: scale 0.75, centred, so 1440 x 1920 frame units are visible (x -180 .. 1260). Sprites, nine-slice
// borders, fonts and text colours come from the dumped prefabs (viewer/tools/extract_shell.py); positions are the
// prefabs' RectTransforms converted to a top-left origin. Where the client has no screen for something (save slots, the
// sound sliders) the widgets reuse its parts: dialog base, common buttons, slider, check box.
import { playMedia } from '../media-lifecycle.js';
import * as PIXI from 'pixi.js';
import { TMPText, loadClip } from '../unityui.js';
import { W, H, releaseMedia, setAmbientBg } from '../stage.js';
import { initI18n, t, hasText, getLang, onLangChange } from '../i18n.js';
import { desktopWindow, isFullscreen } from '../display-window.js';

export { setAmbientBg };

export const FW = 1080, FH = 1920;
export const K = Math.min(W / FW, H / FH);                 // 0.75
export const VIS_X0 = -(W / K - FW) / 2;                   // the left edge of the stage in frame units (-180)
export const VIS_W = W / K;                                // 1440

export function getVis() {
  const inPlay = typeof document !== 'undefined' && document.body.classList.contains('play');
  const wide = inPlay && !!settings.wideStage;
  const narrow = inPlay && isAndroid && settings.portraitFit !== false && !wide
    && typeof window !== 'undefined' && window.innerHeight > window.innerWidth * 1.15;
  const stageW = wide ? 1440 : narrow ? 810 : W;
  const stageX0 = (W - stageW) / 2;
  const w = stageW / K;
  const x0 = -(w - FW) / 2;
  return { wide, narrow, x0, w, stageX0, stageW };
}

let SPRITES = {};
export async function initUI() {
  const json = u => fetch(u).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  [SPRITES] = await Promise.all([json('/ui/sprites.json'), initI18n()]);
}

export { t, hasText };

export const tex = name => PIXI.Texture.from(`/ui/${name}.png`);
const hex = c => (typeof c === 'string' ? parseInt(c.replace('#', ''), 16) : c);

// A uGUI Image: sliced when the sprite has a border (Image.Type.Sliced), simple otherwise
export function img(name, w, h, { tint = 0xffffff, alpha = 1, sliced = true } = {}) {
  const b = SPRITES[name]?.border;
  let g;
  if (sliced && b && (b[0] || b[1] || b[2] || b[3])) {
    g = new PIXI.NineSlicePlane(tex(name), b[0], b[3], b[2], b[1]);
  } else g = new PIXI.Sprite(tex(name));
  g.width = w; g.height = h;
  g.tint = hex(tint);
  g.alpha = alpha;
  return g;
}

// the same, centred on (x, y): uGUI children anchored at the parent's centre
export function imgAt(name, x, y, w, h, opts) {
  const g = img(name, w, h, opts);
  g.position.set(x - w / 2, y - h / 2);
  return g;
}

export function fill(w, h, color = 0x000000, alpha = 1) {
  return new PIXI.Graphics().beginFill(hex(color), alpha).drawRect(0, 0, w, h).endFill();
}

const FONTS = { M: 'SEGA_MatisseN v2-B SDF', DB: 'FOT-NewRodinProN-DB SDF', B: 'FOT-NewRodinProN-B SDF' };
const H_ALIGN = { left: 1, center: 2, right: 4 }, V_ALIGN = { top: 256, middle: 512, bottom: 1024 };

// TextMeshPro text in a w x h box (the client's fonts and colours). Returns { view, set(text), color(c) }.
export function label(text, { size = 40, color = '#51505a', w = 800, h = null, align = 'center', valign = 'middle',
  font = 'M', wrap = false, auto = true, min = null, spacing = 0, alpha = 1, lineSpacing = 0, ellipsis = false } = {}) {
  h ??= Math.ceil(size * 1.35);
  const c = {
    m_fontAsset: { ref: FONTS[font] || font }, m_fontSize: size, m_fontSizeMax: size, m_fontSizeMin: min ?? size * 0.6,
    m_enableAutoSizing: auto, m_textAlignment: (H_ALIGN[align] || 2) | (V_ALIGN[valign] || 512),
    m_enableWordWrapping: wrap, m_characterSpacing: spacing, m_lineSpacing: lineSpacing, m_ellipsis: ellipsis,
    m_fontColor: { r: 1, g: 1, b: 1, a: 1 },
  };
  const tt = new TMPText(c, w, h);
  tt.setColor(hex(color));
  tt.set(String(text ?? ''));
  tt.view.alpha = alpha;
  return {
    view: tt.view, tmp: tt, w, h,
    set(s) { tt.set(String(s ?? '')); return this; },
    color(cl) { tt.setColor(hex(cl)); return this; },
  };
}

// a label centred on (x, y) in its parent
export function labelAt(parent, text, x, y, opts = {}) {
  const l = label(text, opts);
  l.view.position.set(x - l.w / 2, y - l.h / 2);
  parent.addChild(l.view);
  return l;
}

// ---- sounds: the client's UI clicks are not extracted; the ADV page-turn SE stands in, quietly ----
let clickSe = null;
export function click(kind = 'decide') {
  const vol = settings.se * (kind === 'cancel' ? 0.35 : 0.45);
  if (!vol) return;
  try {
    const a = (clickSe ||= new Audio('/se/se_adv_paper01.ogg')).cloneNode();
    a.volume = vol;
    const cleanup = () => releaseMedia(a);
    a.addEventListener('ended', cleanup, { once: true });
    a.addEventListener('error', cleanup, { once: true });
    playMedia(a).catch(cleanup);
  } catch { /* no audio */ }
}

// ---- input ----
// A tap target: pointerdown presses (the Pressed state: the content sinks 6 units and darkens a little), pointerup on it
// taps. `hit` is a hit area in the view's local coordinates. Drags past 12 px (a scroll) do not tap.
export function button(view, onTap, { hit = null, press = view, sound = 'decide', disabled = () => false } = {}) {
  view.interactive = true;
  view.buttonMode = true;
  if (hit) view.hitArea = hit;
  let down = null;
  const baseY = press.y;
  const release = () => { press.y = baseY; press.alpha = 1; };
  view.on('pointerdown', e => {
    if (e.data.button === 2 || disabled()) return;
    down = { x: e.data.global.x, y: e.data.global.y };
    press.y = baseY + 6;
    press.alpha = 0.92;
  });
  view.on('pointermove', e => {
    if (down && Math.hypot(e.data.global.x - down.x, e.data.global.y - down.y) > 12) { down = null; release(); }
  });
  const cancel = () => { if (down) release(); down = null; };
  view.on('pointerupoutside', cancel);
  view.on('pointercancel', cancel);
  view.on('pointerup', e => {
    if (!down) return;
    e.stopPropagation();
    down = null;
    release();
    if (sound) click(sound);
    onTap(e);
  });
  view.on('pointertap', e => e.stopPropagation());
  return view;
}

// btn_common_white_01 / btn_common_purple_01 (ButtonCommon): shadow btn_common_m_03, face btn_common_m_02 (white) or
// _01 (purple) raised 10 units, title 48 (white: #51505a, purple: #ffffff). Centred on (0, 0).
export function commonButton(text, onTap, { kind = 'white', w = 420, h = 92, size = 48, disabled = () => false } = {}) {
  const v = new PIXI.Container();
  const shadow = imgAt('btn_common_m_03', 0, 0, w, h);
  const face = new PIXI.Container();
  face.addChild(imgAt(kind === 'purple' ? 'btn_common_m_01' : 'btn_common_m_02', 0, -10, w, h));
  const l = label(text, { size, w: w - 60, h: 65, color: kind === 'purple' ? '#ffffff' : '#51505a' });
  l.view.position.set(-(w - 60) / 2, -10 - 32.5);
  face.addChild(l.view);
  v.addChild(shadow, face);
  v.label = l;
  v.setDisabled = on => { v.alpha = on ? 0.45 : 1; };
  button(v, onTap, { hit: new PIXI.Rectangle(-w / 2, -h / 2 - 10, w, h + 10), press: face, disabled });
  return v;
}

// the round sub button (btn_common_sub_01 / _02: menu_btn, present_btn): base, icon above, title below
// The prefab's numbers: menu_btn (200: icon 90 at 31.9 up, title 170 wide 44 down, shadow 0.39) and the sub buttons
// (present_btn, 130: icon 24 up, title 156 wide 32 down, shadow 0.31); the shadow sits 10 below. icon: a sprite name or a
// display object (drawn icons).
export function roundButton(text, icon, onTap, { size = 200, base = 'btn_common_sub_02', color = '#eff4f6', font = 40, titleFont = 'M',
  iconSize = size * 0.45, iconY = -size * 0.16, titleY = size * 0.22, titleW = size * 0.85, shadow = 0.25 } = {}) {
  const v = new PIXI.Container();
  v.addChild(imgAt(base, 0, 10, size, size, { tint: 0x000000, alpha: shadow }));      // img_shadow
  const face = new PIXI.Container();
  face.addChild(imgAt(base, 0, 0, size, size));
  if (typeof icon === 'string') face.addChild(imgAt(icon, 0, iconY, iconSize, iconSize));
  else if (icon) { icon.position.set(0, iconY); face.addChild(icon); }
  labelAt(face, text, 0, titleY, { size: font, w: titleW, h: font * 1.2, color, font: titleFont });
  v.addChild(face);
  button(v, onTap, { hit: new PIXI.Circle(0, 0, size / 2), press: face });
  return v;
}

// ---- animation ----
export const ease = {
  out: t => 1 - (1 - t) ** 3,
  inOut: t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: t => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
};

// real-time tween (menus run on real time, never the story's speed mode). A screen can be left while its tweens run: one
// whose target has been destroyed (Pixi throws on its transform) just ends.
export function tween(ms, fn, easing = ease.out) {
  return new Promise(resolve => {
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      try { fn(easing(k)); } catch { PIXI.Ticker.shared.remove(step); resolve(); return; }
      if (k >= 1) { PIXI.Ticker.shared.remove(step); resolve(); }
    };
    PIXI.Ticker.shared.add(step);
    step();
  });
}

// Play a client UI clip (extract_ui_anims.py) onto containers by path: m_Alpha / m_Color.a -> alpha, m_LocalScale -> scale
// (about the target's pivot). targets: { '': root, safe_area: ..., bg_common: ... }. Real time.
export async function clip(name, targets) {
  const c = await loadClip(name);
  if (!c) return;
  const curves = c.curves.map(cv => ({ cv, o: targets[cv.path] })).filter(x => x.o);
  const t0 = performance.now();
  return new Promise(resolve => {
    const step = () => {
      const tt = (performance.now() - t0) / 1000;
      if (curves.some(({ o }) => o.destroyed)) { PIXI.Ticker.shared.remove(step); resolve(); return; }   // the screen was left
      for (const { cv, o } of curves) {
        const v = cv.values[Math.min(cv.values.length - 1, Math.floor(tt * c.fps))];
        // a scale multiplies the target's own (a frame container is already scaled into the stage), about its centre
        if (cv.attr === 'm_Alpha' || cv.attr === 'm_Color.a') o.alpha = v;
        else if (cv.attr === 'm_LocalScale.x') (o.setClipScale ? o.setClipScale(v) : (o.scale.x = (o.__s ||= { x: o.scale.x, y: o.scale.y }).x * v));
        else if (cv.attr === 'm_LocalScale.y' && !o.setClipScale) o.scale.y = (o.__s ||= { x: o.scale.x, y: o.scale.y }).y * v;
        else if (cv.attr === 'm_IsActive') o.visible = v >= 0.5;
      }
      if (tt >= c.duration) { PIXI.Ticker.shared.remove(step); resolve(); }
    };
    PIXI.Ticker.shared.add(step);
    step();
  });
}

// ---- a vertical scroll list (ScrollRect + Scrollbar): drag, wheel, inertia; rows are built lazily as they come into view.
// The scrollbar works as on a PC: drag the handle, or press the track above / below it for a page.
const GRIP = 44;                                           // the scrollbar's hit width beside the list (frame units)
export class ScrollList {
  constructor({ x, y, w, h, rowH, count, build, pad = 0, bar = true }) {
    Object.assign(this, { w, h, rowH, count, build, pad });
    this.view = new PIXI.Container();
    this.view.position.set(x, y);
    this.content = new PIXI.Container();
    const mask = fill(w, h, 0xffffff);
    this.view.addChild(mask, this.content);
    this.content.mask = mask;
    this.rows = new Map();
    this.y = 0; this.v = 0;
    if (bar && count * rowH + pad * 2 > h) this.makeBar();
    this.view.interactive = true;
    this.view.hitArea = new PIXI.Rectangle(0, 0, w + GRIP, h);
    this._drag = null;
    this.view.on('pointerdown', e => {
      if (e.data.button === 2) return;
      e.stopPropagation();
      this._drag = { y: e.data.global.y, t: performance.now() };
      this.v = 0;
    });
    this.view.on('pointermove', e => {
      if (!this._drag) return;
      if (e.data.pointerType === 'mouse' && !(e.data.buttons & 1)) {
        this._drag = null;
        return;
      }
      const dy = (e.data.global.y - this._drag.y) / K;
      const now = performance.now();
      this.v = dy / Math.max(1, now - this._drag.t) * 16;
      this._drag.y = e.data.global.y; this._drag.t = now;
      this.scrollTo(this.y - dy);
    });
    const end = () => { this._drag = null; };
    this._endDrag = end;
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    this.view.on('pointerup', end);
    this.view.on('pointerupoutside', end);
    this.view.on('pointercancel', end);
    this.tick = () => {
      if (this._drag || Math.abs(this.v) < 0.2) return;
      this.scrollTo(this.y - this.v);
      this.v *= 0.92;
    };
    PIXI.Ticker.shared.add(this.tick);
    this.layout();
  }

  makeBar() {
    const { w, h } = this;
    const bar = this.bar = new PIXI.Container();
    this.track = img('img_scroll_02', 5, h - 40, { sliced: false });
    this.track.position.set(w + 14, 20);
    this.handle = img('img_scroll_01', 6, 60, { sliced: false });
    this.handle.x = w + 13.5;
    bar.addChild(this.track, this.handle);
    this.view.addChild(bar);
    bar.interactive = true;
    bar.cursor = 'pointer';
    bar.hitArea = new PIXI.Rectangle(w, 0, GRIP, h);
    let grab = null;
    const at = e => e.data.getLocalPosition(this.view).y;
    const lit = on => { this.handle.tint = on ? 0xd8c8ff : 0xffffff; };
    bar.on('pointerdown', e => {
      if (e.data.button === 2) return;
      e.stopPropagation();                                 // not a drag of the content
      this.v = 0;
      const y = at(e), top = this.handle.y, bottom = top + this.handle.height;
      if (y < top || y > bottom) this.scrollTo(this.y + Math.sign(y - top) * this.h * 0.9);   // the track: a page
      grab = { y0: y, s0: this.y };
      lit(true);
    });
    bar.on('pointermove', e => {
      if (!grab) return;
      const free = Math.max(1, this.h - 40 - this.handle.height);
      this.scrollTo(grab.s0 + (at(e) - grab.y0) * this.max / free);
    });
    const release = () => { grab = null; lit(false); };
    bar.on('pointerup', release);
    bar.on('pointerupoutside', release);
    bar.on('pointercancel', release);
    bar.on('pointertap', e => e.stopPropagation());
  }

  get max() { return Math.max(0, this.count * this.rowH + this.pad * 2 - this.h); }
  scrollTo(y) { this.y = Math.max(0, Math.min(this.max, y)); this.layout(); }
  wheel(dy) { this.v = 0; this.scrollTo(this.y + dy); }
  reveal(i) {
    const top = this.pad + i * this.rowH;
    if (top < this.y) this.scrollTo(top);
    else if (top + this.rowH > this.y + this.h) this.scrollTo(top + this.rowH - this.h);
  }

  layout() {
    this.content.y = -this.y;
    const first = Math.max(0, Math.floor((this.y - this.pad) / this.rowH) - 1);
    const last = Math.min(this.count - 1, Math.ceil((this.y + this.h - this.pad) / this.rowH) + 1);
    for (let i = first; i <= last; i++) {
      if (this.rows.has(i)) continue;
      const r = this.build(i);
      r.y = this.pad + i * this.rowH;
      this.rows.set(i, r);
      this.content.addChild(r);
    }
    for (const [i, r] of this.rows) {
      if (i < first - 3 || i > last + 3) { r.destroy({ children: true }); this.rows.delete(i); }
    }
    if (this.handle) {
      const trackH = this.h - 40, hh = Math.max(50, trackH * this.h / (this.h + this.max));
      this.handle.height = hh;
      this.handle.y = 20 + (this.max ? (trackH - hh) * this.y / this.max : 0);
    }
  }

  refresh() { this._drag = null; this.v = 0; for (const r of this.rows.values()) r.destroy({ children: true }); this.rows.clear(); this.layout(); }
  destroy() {
    window.removeEventListener('pointerup', this._endDrag, true);
    window.removeEventListener('pointercancel', this._endDrag, true);
    window.removeEventListener('blur', this._endDrag);
    PIXI.Ticker.shared.remove(this.tick);
    this.view.destroy({ children: true });
  }
}

export const isAndroid = typeof location !== 'undefined' && new URLSearchParams(location.search).get('platform') === 'android';

export function getAndroidResolution() {
  if (!isAndroid) return 1;
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1.25) : 1.25;
  const table = [0.75, 1, Math.min(dpr, 2)];
  return table[settings.renderQuality ?? 0] ?? 0.75;
}

// ---- settings (persisted per browser) ----
const SETTINGS_KEY = 'rezelos.settings';
export const settings = {
  lang: 'en',
  textSpeed: 0, auto: false, speed: false, bgm: 0.8, se: 0.8, voice: 1, homeBgm: 'bgm_sim_home', homeChara: null,
  homeBg: 'home_bg000', birthday: '',          // birthday: 'MM-DD', the player's (the home character's home_birthday greeting)
  // progression locks (shell/progress.js): sections and choice options as in the game; chapters off (their condition was a
  // main-quest battle, which the viewer has none of)
  storyLocks: true, chapterLocks: false,
  // visual, VN QoL, and localization enhancements
  ambientBg: !isAndroid, wideStage: false, portraitFit: isAndroid, largeBubble: true, classicHomeLayout: !desktopWindow,
  autoWaitVoice: true, autoDelay: 1, dualBacklog: true, renderQuality: 0, homePoses: {},
  hdMovies: true, hdMovieCrop: false, winterSnow: true,
};
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* private window */ }
settings.lang = getLang();
onLangChange(l => { settings.lang = l; saveSettings(); });
export function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* full or blocked */ }
}

export function applyDisplaySettings(app, stage, { player = null, backlog = null, shell = null } = {}) {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('ambient-off', settings.ambientBg === false);
  const { wide, narrow, stageW } = getVis();
  const prevWide = !!stage?.wideStage;
  const prevNarrow = !!stage?.narrowStage;
  document.body.classList.toggle('wide-stage', wide);
  document.body.classList.toggle('narrow-stage', narrow);
  if (stage) {
    stage.wideStage = wide;
    stage.narrowStage = narrow;
  }
  if (app && document.body.classList.contains('play')) {
    const targetRes = isAndroid ? getAndroidResolution() : 1;
    if (Math.abs(app.renderer.screen.width - stageW) > 1 || Math.abs(app.renderer.screen.height - H) > 1 || Math.abs(app.renderer.resolution - targetRes) > 0.001) {
      app.renderer.resolution = targetRes;
      if (app.renderer.plugins?.interaction) app.renderer.plugins.interaction.resolution = targetRes;
      app.renderer.resize(stageW, H);
    }
    app.stage.x = (stageW - W) / 2;
    stage?.refreshWideLayout?.();
  }
  player?.applyWideLayout?.();
  player?.applyBubbleLayout?.();
  backlog?.applyWideLayout?.();
  if (wide !== prevWide || narrow !== prevNarrow) shell?.rebuildScreen?.();
  if (wide && !prevWide && window.innerWidth < window.innerHeight * 0.95 && !desktopWindow && !isFullscreen()) {
    try {
      const targetW = Math.min(window.screen.availWidth - 40, Math.max(window.outerWidth, Math.round(window.outerHeight * 1.05)));
      if (targetW > window.outerWidth + 20) window.resizeTo(targetW, window.outerHeight);
    } catch {}
  }
}
