// The game shell (play mode): home, story select, home-character setting, options, save / load and the in-game menu, built
// from the client's own screens (docs/notes/launcher.md):
//
//   home            Stella.Scenes.Home2 / home_ui: the home character (live2d_root) over the home background, tapped through
//                   tap_collider; main buttons (home_main_btn diamonds), the MENU button, the mission banner (here: resume)
//   story           Stella.Scenes.ADVSelect / adv_select_ui + adv_select_cell: chapters, caption on the left
//   sections        Stella.Scenes.ADVSectionSelect / adv_section_select_ui + adv_section_part_ui_01
//   home character  Stella.Scenes.Menu.HomeCharacter / menu_home_chara_ui + menu_home_chara_cell (everything unlocked)
//   options         Stella.Scenes.Menu.AdvOption / menu_option_drama_dialog_ui (text speed), plus sound and home music
//   in-game menu    menu_dialog_ui with the ADV menu entries (adv_menu_*)
//   save / load     not in the client (it keeps one resume point: 保存してホームへ); slots drawn with its dialog parts
//
// The home character uses the game's actual Live2D models (viewer/public/live2d/<id>); characters are listed on the
// home-character screen. The text table and the sprites come from the extraction (extract_shell.py).
import { playMedia } from '../media-lifecycle.js';
import * as PIXI from 'pixi.js';
import { CHARACTERS, DEFAULT_CHARACTER, getCharacter } from './characters.js';
import { Progression } from './progress.js';
import { W, H, family, talkTime, releaseMedia } from '../stage.js';
import { nextState } from '../live2d_motion.js';
import {
  FW, FH, K, VIS_X0, VIS_W, getVis, isAndroid, initUI, t, img, imgAt, fill, label, labelAt, button, commonButton, roundButton, tween, ease,
  clip, ScrollList, settings, saveSettings, click, setAmbientBg,
} from './ui.js';
import { LANGS, LANG_LABELS, getLang, setLang, onLangChange, tr, trRoute, trSpeaker, trLine, loadScenarioOverlay } from '../i18n.js';
import { desktopWindow, isFullscreen, onFullscreenChange, toggleFullscreen } from '../display-window.js';

const SETTINGS_KEY = 'rezelos.settings';

const SAVE_KEY = 'rezelos.saves', PROGRESS_KEY = 'rezelos.progress';
// the story select's and the section select's background (the client's memory door, as in its story screens)
const STORY_BG = 'home_bg002a_memory_door';
const SLOTS = 12;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};

// a frame-space container (1080 x 1920, scaled into the stage)
function frame() {
  const f = new PIXI.Container();
  // UI clips scale the SafeArea about its centre
  f.setClipScale = s => { f.scale.set(K * s); f.position.set((W - FW * K * s) / 2, (H - FH * K * s) / 2); };
  f.setClipScale(1);
  return f;
}

// Cached snow textures shared across Home screen instances (never destroyed on screen leave).
let snowPuffTex = null;
let snowCrystalTex = null;
function getSnowTextures() {
  if (!snowPuffTex || snowPuffTex.destroyed || !snowPuffTex.baseTexture || snowPuffTex.baseTexture.destroyed) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.38, 'rgba(242, 250, 255, 0.92)');
    g.addColorStop(0.66, 'rgba(206, 234, 255, 0.45)');
    g.addColorStop(1, 'rgba(206, 234, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    snowPuffTex = PIXI.Texture.from(c);
  }
  if (!snowCrystalTex || snowCrystalTex.destroyed || !snowCrystalTex.baseTexture || snowCrystalTex.baseTexture.destroyed) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    g.addColorStop(0.55, 'rgba(215, 238, 255, 0.18)');
    g.addColorStop(1, 'rgba(215, 238, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    ctx.save();
    ctx.translate(32, 32);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    for (let k = 0; k < 6; k++) {
      ctx.save();
      ctx.rotate((k * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -24);
      ctx.moveTo(0, -14);
      ctx.lineTo(-6, -20);
      ctx.moveTo(0, -14);
      ctx.lineTo(6, -20);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    snowCrystalTex = PIXI.Texture.from(c);
  }
  return { puff: snowPuffTex, crystal: snowCrystalTex };
}

function createHomeSnow({ x0, w, narrow, enabled }) {
  const { puff, crystal } = getSnowTextures();
  const back = new PIXI.Container();
  back.name = 'homeSnowBack';
  back.interactive = false;
  back.interactiveChildren = false;
  const front = new PIXI.Container();
  front.name = 'homeSnowFront';
  front.interactive = false;
  front.interactiveChildren = false;

  const spanX = w + 120;
  const minX = x0 - 60;
  const minY = -60;
  const maxY = FH + 60;
  const flakes = [];
  const spawn = (container, count, cfg) => {
    for (let i = 0; i < count; i++) {
      const isCrystal = cfg.crystalEvery && (i % cfg.crystalEvery === 0);
      const sp = new PIXI.Sprite(isCrystal ? crystal : puff);
      sp.anchor.set(0.5);
      sp.interactive = false;
      const sc = (isCrystal ? cfg.crystalScaleMin : cfg.scaleMin)
        + Math.random() * ((isCrystal ? cfg.crystalScaleMax : cfg.scaleMax) - (isCrystal ? cfg.crystalScaleMin : cfg.scaleMin));
      sp.scale.set(sc);
      sp.alpha = cfg.alphaMin + Math.random() * (cfg.alphaMax - cfg.alphaMin);
      sp.tint = cfg.goldCount && i < cfg.goldCount ? 0xffe9b5 : (i % 3 === 0 ? 0xddf2ff : 0xffffff);
      const bx = minX + Math.random() * spanX;
      const y = minY + Math.random() * (maxY - minY);
      sp.position.set(bx, y);
      if (isCrystal) sp.rotation = Math.random() * Math.PI * 2;
      container.addChild(sp);
      flakes.push({
        sp,
        baseX: bx,
        y,
        vy: cfg.vyMin + Math.random() * (cfg.vyMax - cfg.vyMin),
        vx: cfg.vxMin + Math.random() * (cfg.vxMax - cfg.vxMin),
        amp: cfg.ampMin + Math.random() * (cfg.ampMax - cfg.ampMin),
        freq: 0.45 + Math.random() * 0.75,
        phase: Math.random() * Math.PI * 2,
        rotSpeed: isCrystal ? (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.45) : 0,
      });
    }
  };

  spawn(back, narrow ? 30 : 48, {
    scaleMin: 0.24, scaleMax: 0.48, crystalEvery: 6, crystalScaleMin: 0.36, crystalScaleMax: 0.54,
    alphaMin: 0.48, alphaMax: 0.86,
    vyMin: 55, vyMax: 118, vxMin: -14, vxMax: 14, ampMin: 16, ampMax: 38, goldCount: 0,
  });
  spawn(front, narrow ? 14 : 22, {
    scaleMin: 0.34, scaleMax: 0.64, crystalEvery: 3, crystalScaleMin: 0.46, crystalScaleMax: 0.74,
    alphaMin: 0.42, alphaMax: 0.74,
    vyMin: 82, vyMax: 152, vxMin: -20, vxMax: 20, ampMin: 22, ampMax: 50, goldCount: 3,
  });

  let elapsed = 0;
  let ticking = false;
  const snowTick = () => {
    const dt = Math.min(0.05, (PIXI.Ticker.shared.deltaMS || 16.67) / 1000);
    elapsed += dt;
    for (let i = 0; i < flakes.length; i++) {
      const fl = flakes[i];
      fl.y += fl.vy * dt;
      fl.baseX += fl.vx * dt;
      if (fl.y > maxY) {
        fl.y = minY - Math.random() * 32;
        fl.baseX = minX + Math.random() * spanX;
      }
      if (fl.baseX < minX) fl.baseX += spanX;
      else if (fl.baseX > minX + spanX) fl.baseX -= spanX;
      fl.sp.position.set(fl.baseX + Math.sin(elapsed * fl.freq + fl.phase) * fl.amp, fl.y);
      if (fl.rotSpeed) fl.sp.rotation += fl.rotSpeed * dt;
    }
  };

  const setEnabled = on => {
    const active = Boolean(on);
    back.visible = active;
    front.visible = active;
    if (active && !ticking) {
      PIXI.Ticker.shared.add(snowTick);
      ticking = true;
    } else if (!active && ticking) {
      PIXI.Ticker.shared.remove(snowTick);
      ticking = false;
    }
  };

  const destroy = () => {
    if (ticking) {
      PIXI.Ticker.shared.remove(snowTick);
      ticking = false;
    }
  };

  setEnabled(enabled);
  return { back, front, setEnabled, destroy };
}

// a picture covering the whole stage (works in both 3:4 and expanded 1:1 stage modes)
function cover(url, { dim = 0 } = {}) {
  setAmbientBg(url);
  const c = new PIXI.Container();
  const s = PIXI.Sprite.from(url);
  const fit = () => {
    if (!s.texture.valid) return;
    const k = Math.max(1440 / s.texture.width, H / s.texture.height);
    s.scale.set(k);
    s.position.set((W - s.texture.width * k) / 2, (H - s.texture.height * k) / 2);
  };
  if (s.texture.valid) fit(); else s.texture.once('update', fit);
  c.addChild(s);
  if (dim) {
    const d = fill(1440, H, 0x000000, dim);
    d.x = -(1440 - W) / 2;
    c.addChild(d);
  }
  c.sprite = s;
  return c;
}

// a card face (gallery/thumb, 200 x 200) in a diamond of half-diagonal r, for the list icons. The icons have their own
// textures (?icon): the gallery's grid frees its rows' textures, which a list showing the same face would lose.
function faceDiamond(url, r) {
  const c = new PIXI.Container();
  const mask = new PIXI.Graphics().beginFill(0xffffff).drawPolygon([0, -r, r, 0, 0, r, -r, 0]).endFill();
  const sp = PIXI.Sprite.from(url.includes('?') ? url : `${url}?icon`);
  sp.anchor.set(0.5);
  sp.width = sp.height = r * 2;
  c.addChild(sp, mask);
  sp.mask = mask;
  return c;
}

// the gallery's icon (the client has none for it): a framed picture, a sun and two hills, in one tint
function pictureIcon(tint) {
  const g = new PIXI.Graphics();
  g.lineStyle(6, tint, 1).drawRoundedRect(-30, -24, 60, 48, 7);
  g.lineStyle(0).beginFill(tint).drawCircle(13, -8, 6).endFill();
  g.beginFill(tint).drawPolygon([-24, 18, -8, -2, 4, 10, 12, 3, 24, 18]).endFill();
  return g;
}

// UI非表示 (adv_menu_hide_ui): a frame with its corners, the menus cleared away (drawn: the client's zoom button was not found)
function hideIcon(tint) {
  const g = new PIXI.Graphics();
  g.lineStyle(6, tint, 1);
  for (const [x, y, dx, dy] of [[-30, -24, 1, 1], [30, -24, -1, 1], [-30, 24, 1, -1], [30, 24, -1, -1]]) {
    g.moveTo(x, y + dy * 14).lineTo(x, y).lineTo(x + dx * 16, y);
  }
  g.lineStyle(0).beginFill(tint).drawCircle(0, 0, 9).endFill();
  return g;
}

function globeIcon(tint) {
  const g = new PIXI.Graphics();
  g.lineStyle(4.5, tint, 1).drawCircle(0, 0, 24);
  g.drawEllipse(0, 0, 11, 24);
  g.moveTo(-24, 0).lineTo(24, 0);
  g.moveTo(-19, -11).lineTo(19, -11);
  g.moveTo(-19, 11).lineTo(19, 11);
  return g;
}

function musicNoteIcon(tint) {
  const g = new PIXI.Graphics();
  g.beginFill(tint).drawEllipse(-10, 12, 9, 6.5).drawEllipse(12, 8, 9, 6.5).endFill();
  g.lineStyle(4, tint, 1).moveTo(-2, 12).lineTo(-2, -16).lineTo(20, -20).lineTo(20, 8);
  g.moveTo(-2, -9).lineTo(20, -13);
  return g;
}

// The dated home greetings (home_<kind> cues: every card's bank has newyear, valentine, christmas and birthday, about half
// of them the rest), on their day in Japan; home_birthday on the player's birthday (settings.birthday, 'MM-DD'), as the
// client's profile birthday
const DATED = {
  '01-01': 'newyear', '01-02': 'newyear', '01-03': 'newyear', '02-03': 'setsubun', '02-14': 'valentine', '03-14': 'whiteday',
  '04-01': 'aprilfool', '07-07': 'tanabata', '10-31': 'halloween', '12-24': 'christmas', '12-25': 'christmas',
  '12-31': 'newyeareve',
};
// the greeting cues to try in order when arriving home: the day's, then the hour's (morning 5-11, noon 11-18, night)
function greetKinds(now = new Date()) {
  const md = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const h = now.getHours();
  return [md === settings.birthday ? 'birthday' : null, DATED[md], h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 18 ? 'noon' : 'night']
    .filter(Boolean);
}

// the home-character screen: the preview window (the top half of the frame) and the model's scale in it
const PREVIEW_TOP = 160, PREVIEW_H = 800, PREVIEW_K = 0.8;
// a pair card's models (home_ui fix_root: live2d_root2_left / _right at -200 / 200 from live2d_root)
const PAIR_DX = 200;
const pairDx = slot => (slot < 0 ? 0 : slot ? PAIR_DX : -PAIR_DX);
const pad2 = n => String(n).padStart(2, '0');
const stamp = ms => { const d = new Date(ms); return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const clean = s => String(s || '').replace(/\[♪\]/g, '').trim();
const saveText = ({ speaker, text }) => (speaker ? `${speaker}: ${text}` : text).replace(/\n/g, ' ');

export class Shell {
  // host: { app, stage, player, story (sections in story order, with .chapter), chapters (index.json), play(section, id, opts),
  //         sectionBg(section) -> Promise<bg name>, sectionFile(section) -> Promise<{lines}> }
  constructor(host) {
    Object.assign(this, host);
    this.layer = new PIXI.Container();          // over the story and its GUI
    this.layer.sortableChildren = true;
    this.screen = null;                         // the current full screen ('home' | 'story' | 'sections' | 'chara') or null in game
    this.dialogs = [];
    this._showSeq = 0;
    this.saves = store.get(SAVE_KEY, {});
    this.progress = store.get(PROGRESS_KEY, { cleared: {}, seen: {} });
  }

  async init() {
    await Promise.all([initUI(), this.stage.ready]);
    const json = u => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);
    let progression;
    [this.bgmList, this.homeBgs, this.homeVoices, this.sectionBgs, progression] = await Promise.all([json('/data/bgm_list.json'),
      json('/data/home_bgs.json'), json('/data/home_voices.json'), json('/data/section_bgs.json'), json('/data/progression.json')]);
    // the progression locks (progress.js): sections, choice keys, chapters, kept in the progress store
    this.prog = new Progression(progression, this.story, this.chapters, this.progress, () => store.set(PROGRESS_KEY, this.progress));
    this.sectionBgs ||= {};
    // the story select's pictures and the scene grid (extract_story_ui.py)
    this.chartReady = json('/data/scene_chart.json').then(c => {
      this.chart = c ? { sections: c.sections || {}, thumbs: new Set(c.thumbs || []), chapters: new Set(c.chapters || []),
                         scripted: c.scripted || {} } : null;
    });
    this.manifestReady = json('/i18n/manifest.json').then(m => { this.i18nManifest = m || {}; });
    // each home look's card face (extract_thumbs.py: model_faces.json -> gallery/thumb); fetched with the list's first use
    this.modelFaces = json('/data/model_faces.json').then(x => x || {});
    this.bgmList ||= [settings.homeBgm];
    // the home backgrounds (extract_gallery.py): home_bg000's flat picture first, the client's default
    this.homeBgs ||= [{ id: 'home_bg000', bg: 'adv_bg169a_memory' }];
    if (!this.homeBgs.some(b => b.id === settings.homeBg)) settings.homeBg = this.homeBgs[0].id;
    // extract_thumbs.py writes section_bgs.json and a thumbnail of each background in it and of each home background
    this.thumbs = Object.keys(this.sectionBgs).length ? new Set([...Object.values(this.sectionBgs), ...this.homeBgs.map(b => b.bg)]) : new Set();
    if (!CHARACTERS.some(c => c.id === settings.homeChara)) settings.homeChara = DEFAULT_CHARACTER;
    this.app.stage.addChild(this.layer);
    this.applyAudioSettings();
    // The desktop host and Android WebView enable audio automatically when the title screen ends. Browsers wait for a gesture,
    // and we still attach a one-shot gesture listener on non-desktop hosts as a safety net for strict OEM WebViews.
    if (!desktopWindow) {
      const unlock = () => {
        if (document.getElementById('opening') || document.getElementById('startup')) return;
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        this.unlockAudio();
        if (this.stage.audioCtx?.state === 'suspended') this.stage.audioCtx.resume().catch(() => {});
        if (this.screen && this.screen !== 'game' && (!this.stage.bgm || this.stage.bgm.paused)) {
          this.homeMusic();
        }
      };
      if (navigator.userActivation?.hasBeenActive && !window.ReCollectioNAndroid &&
          !document.getElementById('opening') && !document.getElementById('startup')) unlock();
      else {
        window.addEventListener('pointerdown', unlock, true);
        window.addEventListener('keydown', unlock, true);
      }
    }
    onLangChange(() => {
      if (!this.screen || this.screen === 'game') return;
      const lang = getLang();
      const refresh = async () => {
        if (lang !== getLang() || !this.screen || this.screen === 'game') return;
        if (this.dialogs.length) {
          await this.rebuildScreen();
          return;
        }
        const s = this.screen, ch = this.current?.chapter, sec = this.current?.section;
        if (s === 'sections' && ch) await this.show('sections', ch);
        else if (s === 'chart' && sec) await this.show('chart', sec);
        else await this.show(s);
      };
      this.localeRefresh = (this.localeRefresh || Promise.resolve()).then(refresh, refresh);
      return this.localeRefresh;
    });
    this.app.view.addEventListener('wheel', e => {
      if (!this.active) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      (this.dialogs.at(-1)?.list || this.wheelTarget)?.wheel(e.deltaY * 1.4, e);
    }, { passive: false, capture: true });
  }

  // the shell (a screen or a dialog) has the input; the story does not
  get active() { return this.screen !== 'game' || this.dialogs.length > 0; }

  // The dialogs' sprites, loaded and put on the GPU while the home screen idles: the first settings dialog stalled one frame
  // (about 150 ms) fetching and uploading them
  async warm() {
    if (document.body.classList.contains('android')) return;
    const names = ['img_base_dialog_01', 'img_dialog_deco_02', 'img_dialog_deco_03', 'img_line_01', 'img_slider_01', 'btn_slider_01',
      'btn_slider_02', 'ic_check_on', 'ic_check_off', 'btn_common_m_01', 'btn_common_m_02', 'btn_common_m_03', 'img_scroll_01',
      'img_scroll_02', 'menu_home_chara_base', 'img_base_common_01', 'img_section_frame', 'img_base_title_01', 'btn_back_home'];
    const texs = await Promise.all(names.map(n => PIXI.Texture.fromURL(`/ui/${n}.png`).catch(() => null)));
    const bts = texs.filter(Boolean).map(tx => tx.baseTexture);
    // the fonts' 4096 x 4096 pages: one the home screen does not use (Rodin B) otherwise goes up on its first dialog
    for (const font of Object.values(PIXI.BitmapFont.available)) for (const pt of Object.values(font.pageTextures)) bts.push(pt.baseTexture);
    this.pin(bts);
    await this.upload(bts);
    // and one draw of the parts (sliced images, the three fonts) off screen: the first one also built their GPU programs
    const c = new PIXI.Container();
    names.forEach((n, i) => { const g = img(n, 60, 60); g.position.set((i % 8) * 64, Math.floor(i / 8) * 64); c.addChild(g); });
    for (const font of ['M', 'DB', 'B']) c.addChild(label('設定', { font, size: 30, w: 100 }).view);
    const rt = PIXI.RenderTexture.create({ width: 64, height: 64 });
    c.scale.set(0.1);
    this.app.renderer.render(c, { renderTexture: rt });
    c.destroy({ children: true });
    rt.destroy(true);
    await this.warmStory();
  }

  // The chapter select's pictures, put on the GPU ahead: its first open drew 13 chapter thumbnails (512 x 512) and the
  // focused chapter's background (2048 x 2048) in one frame, a 56 ms stall. Called again on each return home (the chapter
  // it opens on follows the progress).
  async warmStory() {
    if (document.body.classList.contains('android')) return;
    const chapters = this.chapters.filter(c => c.id !== 99);
    const focus = chapters.find(c => c.id === (this.progress.last?.chapter ?? 1)) || chapters[0];
    const thumbs = await Promise.all(chapters.map(ch => this.chapterPic(ch) || this.chapterBg(ch).then(n => this.thumbUrl(n))));
    const ui = ['img_adv_quest_caption_base', 'img_adv_quest_base_01', 'img_adv_quest_base_02', 'img_adv_quest_base_03',
      'img_adv_quest_label', 'ic_lock_01', 'ic_back', 'ic_home', 'img_section_base_01', 'img_section_base_02', 'ic_anim_tag',
      'ic_chart', 'img_end_line', 'img_base_title_02', 'menu_home_chara_selecting'].map(n => `/ui/${n}.png`);
    const bg = focus ? `/bg/${STORY_BG}.png` : null;
    const load = u => PIXI.Texture.fromURL(u).then(tx => tx.baseTexture).catch(() => null);
    const bts = (await Promise.all([...thumbs, ...ui].map(load))).filter(Boolean);
    const bgBt = bg && await load(bg);
    if (this.pinnedBg && this.pinnedBg !== bgBt) this.pinned.delete(this.pinnedBg);     // one big background held, not 13
    this.pinnedBg = bgBt;
    this.pin(bgBt ? [...bts, bgBt] : bts);
    await this.upload(this.pinned);
  }

  // BaseTextures onto the GPU, two a frame. (renderer.plugins.prepare queued none of them: its hooks take a Texture or a
  // display object, item.baseTexture, never a bare BaseTexture; so the dialogs' warm-up only ever got its textures up
  // through the off-screen draw that follows.)
  upload(bts) {
    const r = this.app.renderer, uid = r.CONTEXT_UID;
    const todo = [...bts].filter(bt => bt.valid && !bt._glTextures[uid]);
    return new Promise(done => {
      const step = () => {
        for (let n = 0; n < 2 && todo.length; n++) { const bt = todo.shift(); if (!bt.destroyed) r.texture.bind(bt); }
        if (!todo.length) { PIXI.Ticker.shared.remove(step); done(); }
      };
      PIXI.Ticker.shared.add(step);
    });
  }

  // Pixi's texture GC (auto, maxIdle 3600 frames) frees a texture's GPU copy after a minute unused: what the warm-ups put up
  // was gone again after a minute on the home screen, and the next dialog or chapter select stalled as on the first. The
  // shell's own textures are kept: its sprites, the font pages, the chapter thumbnails and one background.
  pin(bts) {
    if (document.body.classList.contains('android')) return;
    const gc = this.app.renderer.textureGC;
    if (!this.pinned) {
      this.pinned = new Set();
      const run = gc.run.bind(gc);
      gc.run = () => {
        for (const bt of this.pinned) if (bt.destroyed) this.pinned.delete(bt); else bt.touched = gc.count;
        run();
      };
    }
    for (const bt of bts) this.pinned.add(bt);
  }

  // ---- audio settings: volume gains on every element the stage hands out (the stage keeps its own levels and fades) ----
  applyAudioSettings() {
    const st = this.stage;
    if (!st.__gain) {
      st.__gain = true;
      const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
      const live = this.liveAudio = new Set();
      const wrap = (a, url) => {
        if (!a || a.__kind) return a;
        a.__kind = url.includes('/bgm/') ? 'bgm' : url.includes('/voice/') ? 'voice' : 'se';
        let base = desc.get.call(a);
        Object.defineProperty(a, 'volume', {
          configurable: true,
          get: () => base,
          set: v => { base = v; desc.set.call(a, Math.max(0, Math.min(1, v * settings[a.__kind]))); },
        });
        a.volume = base;
        live.add(a);
        const prevRelease = a.__release;
        a.__release = () => { live.delete(a); prevRelease?.(); };
        if (a.__kind !== 'bgm') a.addEventListener('ended', () => live.delete(a), { once: true });
        a.addEventListener('error', () => live.delete(a), { once: true });
        return a;
      };
      const take = st.takeAudio.bind(st);
      st.takeAudio = url => wrap(take(url), url);
    }
    for (const a of this.liveAudio) a.volume = a.volume;          // re-apply the gain
    this.player.textOption = settings.textSpeed;
  }

  unlockAudio() {
    if (this.stage.audioCtx?.state === 'suspended') this.stage.audioCtx.resume().catch(() => {});
    this.stage.retryPendingBgm?.();
    if (this.unlocked) return;
    this.unlocked = true;
    const greet = this.pendingGreet;
    this.pendingGreet = null;
    if (greet) setTimeout(greet, 50);
    if (this.screen && this.screen !== 'game') this.homeMusic();
  }

  homeMusic() {
    if (!this.unlocked) return;
    if (this.stage.bgmName !== settings.homeBgm) this.stage.playBgm(settings.homeBgm);
    else if (this.stage.bgm?.paused) playMedia(this.stage.bgm).catch(() => {});
  }

  disposeScreen(s) {
    if (!s) return;
    s.leave?.();
    this.detachModel(s);
    if (s.view && !s.view.destroyed) s.view.destroy({ children: true });
  }

  // ---- screens ----
  async show(name, ...args) {
    const seq = (this._showSeq = (this._showSeq || 0) + 1);
    const old = this.current;
    this.closeDialogs();
    const build = { home: () => this.buildHome(), story: () => this.buildStory(...args), sections: () => this.buildSections(...args),
                    chart: () => this.buildChart(...args),
                    chara: () => this.buildChara(), gallery: () => this.buildGallery() }[name];
    const next = await build();
    if (seq !== this._showSeq) { this.disposeScreen(next); return; }
    if (old) {
      old.leave?.();
      await tween(140, k => { if (!old.view.destroyed) old.view.alpha = 1 - k; });
      if (seq !== this._showSeq) {
        if (this.current !== old) this.disposeScreen(old);
        this.disposeScreen(next);
        return;
      }
      this.detachModel(old);
      if (!old.view.destroyed) old.view.destroy({ children: true });
    }
    this.current = next;
    this.screen = name;
    this.layer.addChild(next.view);
    this.wheelTarget = next.list || null;
    next.view.alpha = 0;
    await Promise.all([tween(200, k => { if (!next.view.destroyed) next.view.alpha = k; }), next.enter?.()]);
    if (seq !== this._showSeq) return;
    if (name !== 'gallery' || !this.stage.bgm) this.homeMusic();
    if (name === 'home' && this.pinned) this.warmStory();     // (the first time, warm() does it)
  }

  // leave the shell for the story
  hide() {
    this._showSeq = (this._showSeq || 0) + 1;
    this.closeDialogs();
    const old = this.current;
    this.current = null;
    this.screen = 'game';
    this.disposeScreen(old);
  }

  async rebuildScreen() {
    const s = this.screen;
    if (!s || s === 'game' || this._rebuilding) return;
    this._rebuilding = true;
    try {
      const ch = this.current?.chapter, sec = this.current?.section;
      const builders = {
        home: () => this.buildHome(),
        story: () => this.buildStory(),
        sections: () => (ch ? this.buildSections(ch) : this.buildStory()),
        chart: () => (sec ? this.buildChart(sec) : this.buildStory()),
        chara: () => this.buildChara(),
        gallery: () => this.buildGallery(),
      };
      const build = builders[s];
      if (!build) return;
      const old = this.current;
      const next = await build();
      if (this.screen !== s) { this.disposeScreen(next); return; }
      this.disposeScreen(old);
      this.current = next;
      this.layer.addChildAt(next.view, 0);
      this.wheelTarget = next.list || null;
    } finally {
      this._rebuilding = false;
    }
  }

  // back to the home screen from the story (保存してホームへ: the resume point is kept)
  async goHome({ autosave = true, to = 'home' } = {}) {
    // セクション選択へ: the flowchart of the section being played (its back button leads on to the section select)
    const sec = to === 'sections' ? this.story.find(x => x.id === this.player.section?.id) : null;
    if (this.screen === 'game' && autosave) this.autosave(true);
    this.closeDialogs();
    this.player.stop();
    this.player.backlog?.close();
    for (const p of Object.values(this.player.panels || {})) p?.show(false);
    this.stage.stopBgm(0.4);
    this.stage.clear();
    this.player.setSpeed(false);                 // x5 scales the shared ticker: the home character would run at x5
    this.player.gui.view.visible = false;
    await (!sec ? this.show('home') : sec.scenes?.length ? this.show('chart', sec) : this.show('sections', sec.chapter));
  }

  async startStory(section, startId = null, opts = {}) {
    this.remember(section);
    await this.gameReady;                        // the story's GUI, log and clip list load behind the home screen
    this.hide();
    this.player.setUiMode(0);
    this.player.setAuto(settings.auto);
    this.player.setSpeed(settings.speed);
    this.player.textOption = settings.textSpeed;
    return this.play(section, startId, null, opts);
  }

  // The chapter and section last opened or played (kept with the progress): the chapter select opens on that chapter and
  // the section select scrolls to that section and marks it
  remember(section, chapterId = section?.chapter?.id) {
    const last = this.progress.last ||= {};
    if (chapterId != null) last.chapter = chapterId;
    if (section) last.section = section.id;
    store.set(PROGRESS_KEY, this.progress);
  }

  // a section's first background: from section_bgs.json (extract_thumbs.py), else from its file
  bgOf(section) {
    const b = this.sectionBgs[section.id];
    return b ? Promise.resolve(b) : this.sectionBg(section);
  }

  // a background's small picture (bg_thumb, extract_thumbs.py) where there is one, else the full one
  thumbUrl(name) { return this.thumbs?.has(name) ? `/bg_thumb/${name}.jpg` : `/bg/${name}.png`; }

  // the client's story pictures (extract_story_ui.py): a chapter's diamond (ADV_CH_NN), a scene's thumbnail (adv_sc_<id>);
  // null where the bundles have none (the caller falls back to a background)
  chapterPic(ch) { return this.chart?.chapters?.has(ch.id) ? `/ui/story/ch/${ch.id}.jpg` : null; }
  scenePic(id) { return this.chart?.thumbs?.has(id) ? `/ui/story/sc/${id}.jpg` : null; }
  // a section's picture: its root scene's thumbnail (the first one it has), else its first background
  sectionPic(s) {
    const pos = this.chart?.sections?.[s.id] || {};
    const scenes = [...(s.scenes || [])].sort((a, b) => (pos[b.id]?.[2] || 0) - (pos[a.id]?.[2] || 0));
    for (const x of scenes) { const u = this.scenePic(x.id); if (u) return Promise.resolve(u); }
    return this.bgOf(s).then(n => (n ? this.thumbUrl(n) : null));
  }
  // the event chapters (910-): no chapter picture, no scene thumbnails, no scenes or grid in the master data; they keep
  // the screens they had before the redesign (their own background, a column of sections, the section dialog)
  isEvent(ch) { return ch.id >= 900; }
  // a section's screen: event chapters start straight away (no synopsis/chart data); others open their flowchart or dialog
  openSectionView(s) {
    if (this.isEvent(s.chapter)) return this.startStory(s, null, { titleCard: true });
    return s.scenes?.length ? this.show('chart', s) : this.openSection(s);
  }
  // the scenes of a section seen in play (progress.scenes[sid]: scene numbers)
  seenScenes(s) { return new Set(this.progress.scenes?.[s.id] || []); }

  // ---- the home character: actual Live2D models from the story viewer ----
  // slot: -1 a single look at live2d_root; 0 / 1 a pair card's left / right model (live2d_root2_left / _right, PAIR_DX
  // either side of live2d_root, same height and scale)
  placeHomeModel(m, id, slot, classic) {
    const c = this.stage.placementClient[id] || this.stage.placement[family(id)] || this.stage.card;
    const origH = m.internalModel?.originalHeight || 2048;
    const baseScale = c.height / origH;
    const scale = classic ? 1 : 0.85;
    m.scale.set(baseScale * scale);
    m.anchor.set(0.5, 0);
    m.position.set(FW / 2 + (c.centerX - 540) * scale + pairDx(slot), c.top / K + (classic ? 30 : -75));
  }

  placeStoryModel(m, id, slot = -1) {
    const c = this.stage.placementClient[id] || this.stage.placement[family(id)] || this.stage.card;
    const origH = m.internalModel?.originalHeight || 2048;
    const baseScale = c.height / origH;
    m.scale.set(baseScale * 0.8);
    m.anchor.set(0.5, 0);
    // (a pair a little closer than at home: the left one would be cut by the frame's edge)
    m.position.set(FW / 2 - 220 + (c.centerX - 540) * 0.8 + pairDx(slot) * 0.65, c.top / K + 60);
  }

  placePreviewModel(m, id, slot = -1) {
    const c = this.stage.placementClient[id] || this.stage.placement[family(id)] || this.stage.card;
    const origH = m.internalModel?.originalHeight || 2048;
    const baseScale = c.height / origH;
    m.scale.set(baseScale * PREVIEW_K);
    m.anchor.set(0.5, 0);
    m.position.set(FW / 2 + ((c.centerX - 540) + pairDx(slot)) * PREVIEW_K, 190);
  }

  // the home character's models: a look's own, or a pair card's two (left, right); [{ id, m, slot }]
  async homeModels(chara) {
    const ids = chara.pair || [chara.id];
    const ms = await Promise.all(ids.map(id => this.stage.model(id)));
    return ids.map((id, i) => ({ id, m: ms[i], slot: chara.pair ? i : -1 })).filter(x => x.m);
  }

  // a gesture for one of the home models (the look's tap motions, not the one just played)
  homeGesture(x, chara, state) {
    if (!x?.m?.animator) return;
    const motions = chara.tapMotions?.length ? chara.tapMotions : ['act_egao', 'act_hohoemu', 'act_bikkuri'];
    let mo;
    do mo = motions[Math.floor(Math.random() * motions.length)]; while (motions.length > 1 && mo === state.lastMotion);
    state.lastMotion = mo;
    x.m.animator.play('AC_' + x.id + '_' + mo);
  }

  // The first tap on the home character waited on what it plays: the gesture's motions (the act, the state it goes on
  // to, the talk face; each fetched and parsed on first use) and the clip (an element made on the spot, its file not yet
  // fetched). Loaded ahead when home is built: the look's tap motions and its touch and idle clips (a pair's parts too).
  async warmHomeLines(models, chara, voices) {
    const motions = chara.tapMotions?.length ? chara.tapMotions : ['act_egao', 'act_hohoemu', 'act_bikkuri'];
    for (const kind of ['touch', 'idle']) {
      for (const x of voices?.[kind] || []) for (const v of x.parts ? x.parts.map(p => p.v) : [x.v]) this.stage.preloadAudio(`/voice/home/${v}.ogg`);
    }
    for (const x of models) {
      const an = x.m?.animator;
      if (!an) continue;
      const names = [`AC_${an.id}_face_talk_normal`];       // (an.id: the model whose motions it plays, MOTION_DONOR)
      for (const mo of motions) {
        names.push(`AC_${an.id}_${mo}`);
        const exit = await nextState(an.id, `AC_${an.id}_${mo}`).catch(() => null);
        if (exit) names.push(`AC_${an.id}_${exit[0]}`);
      }
      await Promise.all(names.map(n => an.motion(n)));
    }
  }

  // A home line: a single clip, or a pair card's parts said in turn (Home2.Serif.PairVoiceControl: each part by its
  // speaker, with its motion, its text in the same balloon, 0.5 s between parts). Resolves when it ends or is cut.
  async homeLine(models, chara, x, balloon, state, motion = true) {
    if (!x.parts) {
      if (motion) this.homeGesture(models[0], chara, state);
      return this.homeVoice(models[0]?.m, x, balloon);
    }
    const seq = this.homeSeq = (this.homeSeq || 0) + 1;
    for (const [i, p] of x.parts.entries()) {
      if (this.homeSeq !== seq) return;
      const sp = models[p.who] || models[0];
      if (motion) this.homeGesture(sp, chara, state);
      await this.homeVoice(sp?.m, p, balloon, true, p.who);
      if (this.homeSeq !== seq) return;
      if (i < x.parts.length - 1) await new Promise(r => setTimeout(r, 500));
    }
  }

  // Models are shared (Stage.model caches one per id), so the next screen may already have taken this screen's model: it is
  // detached only while it is still inside this screen. (Detaching it unconditionally took the home character off the
  // freshly built home screen when coming back from the home-character screen, which shows the same model.)
  detachModel(screen) {
    for (const key of ['charaModel', 'charaModel2', 'prevModel', 'prevModel2']) {
      const m = screen?.[key];
      if (!m) continue;
      screen[key] = null;
      let inside = false;
      for (let p = m.parent; p; p = p.parent) if (p === screen.view) { inside = true; break; }
      if (!inside) continue;
      if (m.animator) m.animator.override = null;
      m.parent.removeChild(m);
    }
  }

  // the home background's picture (settings.homeBg: a home_bgs.json id)
  homeBgName(id = settings.homeBg) { return (this.homeBgs.find(b => b.id === id) || this.homeBgs[0]).bg; }

  // The home balloon: the small cell (root_balloon), or the large one (root_balloon_l, balloon.large) while the home is
  // zoomed, its tail on the speaker's side (who: 1 right, else left: Serif.View.Show's is_right). A voiced line holds it
  // until the voice ends (Serif.Control: the voice's end calls Out); a line with no voice fades after 2.6 s.
  say(balloon, text, who = -1, hold = false) {
    const b = balloon.zoomed?.() ? balloon.large : balloon;
    for (const o of [balloon, balloon.large]) {
      if (!o || o === b) continue;
      clearTimeout(o.timer); o.fadeSeq = (o.fadeSeq || 0) + 1; o.visible = false;
    }
    b.text.set(text);
    b.side?.(who);
    clearTimeout(b.timer);
    b.fadeSeq = (b.fadeSeq || 0) + 1;
    const shown = b.visible && b.alpha > 0.5;
    b.visible = true;
    // (the screen can be left, and the balloon destroyed, while these run)
    if (!shown) tween(180, k => { if (!b.destroyed) { b.alpha = k; b.scale.set(0.9 + 0.1 * k); } }, ease.back);
    else { b.alpha = 1; b.scale.set(1); }
    if (!hold) b.timer = setTimeout(() => this.unsay(balloon), 2600);
  }

  // the balloon fades out (after `delay` ms; a line said meanwhile keeps it)
  unsay(balloon, delay = 0) {
    for (const b of [balloon, balloon?.large]) {
      if (!b || b.destroyed) continue;
      clearTimeout(b.timer);
      b.timer = setTimeout(() => {
        if (b.destroyed || !b.visible) return;
        const seq = b.fadeSeq = (b.fadeSeq || 0) + 1;
        tween(300, k => { if (!b.destroyed && b.fadeSeq === seq) b.alpha = 1 - k; })
          .then(() => { if (!b.destroyed && b.fadeSeq === seq) b.visible = false; });
      }, delay);
    }
  }

  // ======================================================================================================================
  // HOME (home_ui)
  async buildHome() {
    const { wide, narrow, x0, w } = getVis();
    const classic = settings.classicHomeLayout;
    const view = new PIXI.Container();
    view.addChild(cover(`/bg/${this.homeBgName()}.png`));
    const f = frame();
    view.addChild(f);
    const screen = { view };

    // live2d_root: the home character using actual game Live2D model (a pair card: both, live2d_root2_left / _right)
    const chara = getCharacter(settings.homeChara);
    const models = await this.homeModels(chara);
    const PIVOT_X = FW / 2, PIVOT_Y = 760;
    const POSE_MIN_XY = -2200, POSE_MAX_XY = 2200, POSE_MIN_SCALE = 0.2, POSE_MAX_SCALE = 4.5;
    const clampNum = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fallback);
    const clampPose = p => ({
      x: clampNum(p?.x, POSE_MIN_XY, POSE_MAX_XY, 0),
      y: clampNum(p?.y, POSE_MIN_XY, POSE_MAX_XY, 0),
      scale: clampNum(p?.scale, POSE_MIN_SCALE, POSE_MAX_SCALE, 1),
    });
    const pose = clampPose(settings.homePoses?.[chara.id]);
    const charaStage = new PIXI.Container();
    charaStage.pivot.set(PIVOT_X, PIVOT_Y);
    for (const x of models) {
      this.placeHomeModel(x.m, x.id, x.slot, classic);
      charaStage.addChild(x.m);
      x.m.animator?.idle();
    }
    const snow = createHomeSnow({ x0, w, narrow, enabled: settings.winterSnow !== false });
    f.addChild(snow.back);
    f.addChild(charaStage);
    f.addChild(snow.front);
    screen.snow = snow;
    screen.setSnowVisible = on => snow.setEnabled(on);
    const m = models[0]?.m || null;
    screen.charaModel = m;
    screen.charaModel2 = models[1]?.m || null;
    screen.charaStage = charaStage;
    screen.pose = pose;

    let resetPill = null;
    let persistTimer = null;
    const isDefaultPose = () => Math.abs(pose.x) < 0.5 && Math.abs(pose.y) < 0.5 && Math.abs(pose.scale - 1) < 0.005;
    const applyPose = () => {
      charaStage.position.set(PIVOT_X + pose.x, PIVOT_Y + pose.y);
      charaStage.scale.set(pose.scale);
      if (resetPill && !resetPill.destroyed) resetPill.alpha = isDefaultPose() ? 0.55 : 1;
    };
    const persistPose = (showToast = false) => {
      clearTimeout(persistTimer);
      persistTimer = null;
      settings.homePoses = { ...(settings.homePoses || {}) };
      if (isDefaultPose()) {
        delete settings.homePoses[chara.id];
      } else {
        settings.homePoses[chara.id] = {
          x: Math.round(pose.x),
          y: Math.round(pose.y),
          scale: Math.round(pose.scale * 1000) / 1000,
        };
      }
      saveSettings();
      if (showToast) this.toast(t('shell_home_pos_saved'));
    };
    const schedulePersist = () => {
      clearTimeout(persistTimer);
      persistTimer = setTimeout(() => persistPose(false), 250);
    };
    const resetPose = () => {
      clearTimeout(persistTimer);
      persistTimer = null;
      const from = { x: pose.x, y: pose.y, scale: pose.scale };
      settings.homePoses = { ...(settings.homePoses || {}) };
      delete settings.homePoses[chara.id];
      saveSettings();
      this.toast(t('shell_home_pos_reset'));
      tween(180, k => {
        if (view.destroyed) return;
        pose.x = from.x * (1 - k);
        pose.y = from.y * (1 - k);
        pose.scale = from.scale + (1 - from.scale) * k;
        applyPose();
      });
    };
    screen.resetPose = resetPose;
    screen.savePose = () => persistPose(true);
    applyPose();

    // The balloon (home_ui fix_root/root_balloon, top-centre anchor, pivot at its left edge: 540 x 223 at -556.7, -315.3,
    // with home_balloon_cell, base_balloon_01 sliced to 457 x 181, centred in it). It does not move (Serif.View.Show only
    // fills it) and has no left/right form: with a pair it stays as it is. (The large balloon with a tail turned to the
    // speaker, root_balloon_l / parts_l / parts_r, belongs to the zoomed home, home_ui_balloon: the menus faded out, the
    // balloon low on the screen; normal home fades it to nothing.) txt_talk: Matisse 36 in 367 x 99, 24 above the
    // centre, wrapped; the client cut longer text off (ellipsis), here it shrinks to its 20 minimum first (the lines are
    // transcripts of the voices, most 20-60 characters: the cell was laid out for 20).
    const nonJa = getLang() !== 'ja';
    const menuCol = narrow ? 365 : 410;
    const mainRight = x0 + 28 + menuCol;
    const rightLeft = x0 + w - 213;
    const BW = !classic && narrow ? (nonJa ? 900 : 580) : nonJa ? (wide ? 800 : narrow ? 580 : 680) : 457;
    const BH = !classic && narrow ? (nonJa ? 270 : 195) : nonJa ? (wide ? 290 : 270) : 181;
    let bx = nonJa ? (wide ? 140 : narrow ? 240 : 200) : (wide ? 235 : 253);
    bx = Math.max(bx, x0 + BW / 2 + 16);
    const by = nonJa ? (wide ? 500 : 510) : 555;
    const balloon = new PIXI.Container();
    const balloonX = narrow ? FW / 2 : wide ? 520 : Math.round((mainRight + rightLeft) / 2);
    const balloonY = narrow ? FH - 386 : by - 70;
    balloon.position.set(classic ? bx : balloonX, classic ? by : balloonY);
    balloon.addChild(imgAt('base_balloon_01', 0, 0, BW, BH));
    const tw = nonJa ? BW - 132 : 380;
    const th = nonJa ? Math.round(BH * 0.72 - 32) : 112;
    const ty = nonJa ? Math.round(-BH * 0.127) : -23;
    balloon.text = labelAt(balloon, '', nonJa ? 0 : -4, ty, {
      size: nonJa ? (wide ? 36 : 34) : 36,
      min: nonJa ? 19 : 20,
      color: '#51505a',
      w: tw,
      h: th,
      wrap: true,
      lineSpacing: nonJa ? 4 : 10,
    });
    balloon.interactiveChildren = false;
    balloon.visible = false;
    // root_balloon_l, the zoomed home's balloon (home_balloon_l): home_big_balloon sliced to 1050 wide and 237 high (its
    // minimum: padding 40 around txt_tell), its centre 386 above the bottom, the sprite twice (img_base and its inner
    // copy), the blur behind it 600 x 300 larger; txt_tell Matisse 40 (auto 18-40) in 880, left-aligned, line spacing 9;
    // the tail above the top edge, parts_l 241 in from the left or parts_r (mirrored) 241 in from the right
    const LW = wide ? 1380 : narrow ? 960 : 1050, LH = nonJa ? 275 : 237;
    const large = new PIXI.Container();
    large.position.set(FW / 2, FH - 386);
    const blur = img('home_big_balloon_blur', LW + 600, LH + 300);
    blur.position.set(-(LW + 600) / 2, -(LH + 300) / 2);
    large.addChild(blur);
    for (let i = 0; i < 2; i++) large.addChild(imgAt('home_big_balloon', 0, 0, LW, LH));
    const tails = [1, -1].map(sx => {
      const s = img('home_big_balloon_parts', 64, 87);
      s.anchor.set(0.5);
      s.scale.x *= sx;
      s.position.set(-sx * (LW / 2 - (narrow ? 210 : 241)), -LH / 2 - 43.5);
      large.addChild(s);
      return s;
    });
    large.text = labelAt(large, '', 0, 0, { size: 40, min: nonJa ? 20 : 18, color: '#51505a', w: wide ? 1200 : narrow ? 800 : 880, h: LH - 80, align: 'left', wrap: true, lineSpacing: 9 });
    large.side = who => { tails[0].visible = who !== 1; tails[1].visible = who === 1; };
    large.interactiveChildren = false;
    large.visible = false;
    balloon.large = large;
    balloon.zoomed = () => !!screen.zoomed;

    // the zoomed home: a tap away from the characters brings the menus back
    let suppressTapUntil = 0;
    const exit = new PIXI.Container();
    exit.hitArea = new PIXI.Rectangle(x0, 0, w, FH);
    exit.on('pointertap', e => {
      if (performance.now() < suppressTapUntil) return;
      if (e.data.button !== 2) setZoom(false);
    });
    f.addChild(exit);

    // The client's colliders (home_ui fix_root, in the 1080 x 1920 frame): tap_collider, 680 x 570 around the upper body
    // (x 200-880, y 250-820), and tap_collider_2, the whole width below y 757; the buttons over them take their own taps.
    const tap = new PIXI.Container();
    const upper = classic ? new PIXI.Rectangle(200, 250, 680, 570) : new PIXI.Rectangle(200, 150, 680, 670);
    const lower = new PIXI.Rectangle(x0, 757, w, FH - 757);
    const bodyRect = models.length > 1 ? new PIXI.Rectangle(40, 150, 1000, 1600) : new PIXI.Rectangle(180, 150, 720, 1600);
    tap.hitArea = {
      contains: (x, y) => {
        const lx = (x - charaStage.x) / charaStage.scale.x + PIVOT_X;
        const ly = (y - charaStage.y) / charaStage.scale.y + PIVOT_Y;
        return screen.zoomed ? bodyRect.contains(lx, ly) : (upper.contains(lx, ly) || lower.contains(x, y));
      },
    };
    tap.interactive = true;
    tap.cursor = 'pointer';
    // Stella.Scenes.Home2.Voice: a touch plays one of the card's home_nrm cues, not the one just played, with a gesture
    const voices = this.homeVoices?.models?.[chara.id];
    const react = (kind, motion = true) => {
      const list = voices?.[kind];
      if (list?.length) {
        let x;
        do x = list[Math.floor(Math.random() * list.length)]; while (list.length > 1 && x === screen.lastVoice);
        screen.lastVoice = x;
        this.homeLine(models, chara, x, balloon, screen, motion);
        return;
      }
      if (motion) this.homeGesture(models[0], chara, screen);
      if (voices) return;                       // a card with no such cue: silent, as in the client
      // no voice bank for this look (2 of 126): the look's quote, mouthed
      const line = tr(chara.quote);
      if (line) { this.say(balloon, line); m?.animator?.startTalk(talkTime(line.length)); }
    };
    tap.on('pointertap', e => {
      if (e.data.button === 2 || performance.now() < suppressTapUntil) return;
      e.stopPropagation();
      idleAt = performance.now();
      react('touch');
    });
    this.warmHomeLines(models, chara, voices);
    f.addChild(tap);
    // IdleTime: left alone for 30 s (Control.IDLE_INTERVAL), the card's home_ignore cue, then again 30 s later
    let idleAt = performance.now();
    const onInput = () => { idleAt = performance.now(); };
    window.addEventListener('pointerdown', onInput, true);
    window.addEventListener('keydown', onInput, true);
    const idleTick = () => {
      if (this.screen !== 'home' || this.dialogs.length || !this.unlocked) { idleAt = performance.now(); return; }
      if (performance.now() - idleAt > 30000) { idleAt = performance.now(); react('idle', false); }
    };
    PIXI.Ticker.shared.add(idleTick);

    // its eyes follow the pointer (each of a pair from where it stands)
    const look = e => {
      if (this.screen !== 'home' || this.dialogs.length) return;
      const p = charaStage.toLocal(e.data.global);
      for (const x of models) {
        if (x.m.destroyed || !x.m.animator) continue;
        const dx = Math.max(-1, Math.min(1, (p.x - FW / 2 - pairDx(x.slot)) / 320));
        const dy = Math.max(-1, Math.min(1, (p.y - (classic ? 540 : 435)) / 320));
        x.m.animator.override = {
          add: {
            ParamEyeBallX: dx,
            ParamEyeBallY: -dy,
            ParamAngleX: dx * 14,
            ParamAngleY: -dy * 10,
          },
        };
      }
    };
    this.app.stage.on('pointermove', look);

    // Interactive pose controls in Hide UI mode:
    // - Desktop: right-click drag pans, mouse wheel zooms, R resets
    // - Touch: 1-finger drag pans, 2-finger pinch zooms
    const canvas = this.app.view;
    const frameScale = () => {
      const rect = canvas.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? { rect, sx: getVis().w / rect.width, sy: FH / rect.height } : null;
    };
    const panBy = (dxClient, dyClient, scale) => {
      pose.x = Math.max(POSE_MIN_XY, Math.min(POSE_MAX_XY, pose.x + dxClient * scale.sx));
      pose.y = Math.max(POSE_MIN_XY, Math.min(POSE_MAX_XY, pose.y + dyClient * scale.sy));
    };
    let rmbDrag = null;
    const touches = new Map();
    let pinchPrev = null;
    let touchMoved = false;
    const pinchMetrics = () => {
      const pts = [...touches.values()];
      if (pts.length < 2) return null;
      return {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        mx: (pts[0].x + pts[1].x) / 2,
        my: (pts[0].y + pts[1].y) / 2,
      };
    };
    const onViewPointerDown = e => {
      if (!screen.zoomed || this.screen !== 'home' || this.dialogs.length) return;
      if (e.pointerType === 'mouse' && e.button === 2) {
        rmbDrag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false };
      } else if (e.pointerType === 'touch') {
        const sc = frameScale();
        if (sc && (e.clientY - sc.rect.top) * sc.sy < 135) return;
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
        if (touches.size === 1) touchMoved = false;
        pinchPrev = touches.size === 2 ? pinchMetrics() : null;
      }
    };
    const onWinPointerMove = e => {
      if (!screen.zoomed || this.screen !== 'home' || this.dialogs.length) return;
      if (rmbDrag && e.pointerType === 'mouse') {
        if (!(e.buttons & 2)) {
          if (rmbDrag.moved) { this.suppressContextMenu(); persistPose(false); }
          rmbDrag = null;
          return;
        }
        const sc = frameScale();
        if (!sc) return;
        if (!rmbDrag.moved && Math.hypot(e.clientX - rmbDrag.startX, e.clientY - rmbDrag.startY) > 5) {
          rmbDrag.moved = true;
          this.suppressContextMenu();
        }
        if (rmbDrag.moved) {
          this.suppressContextMenu();
          panBy(e.clientX - rmbDrag.x, e.clientY - rmbDrag.y, sc);
          applyPose();
        }
        rmbDrag.x = e.clientX;
        rmbDrag.y = e.clientY;
        return;
      }
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        const entry = touches.get(e.pointerId);
        const dx = e.clientX - entry.x, dy = e.clientY - entry.y;
        entry.x = e.clientX;
        entry.y = e.clientY;
        const sc = frameScale();
        if (!sc) return;
        if (touches.size >= 2) {
          const cur = pinchMetrics();
          if (cur && pinchPrev && pinchPrev.dist > 10) {
            const ratio = cur.dist / pinchPrev.dist;
            pose.scale = Math.max(POSE_MIN_SCALE, Math.min(POSE_MAX_SCALE, pose.scale * ratio));
            panBy(cur.mx - pinchPrev.mx, cur.my - pinchPrev.my, sc);
            touchMoved = true;
            suppressTapUntil = performance.now() + 300;
            applyPose();
          }
          pinchPrev = cur;
        } else if (touches.size === 1) {
          if (!touchMoved && Math.hypot(e.clientX - entry.startX, e.clientY - entry.startY) > 14) {
            touchMoved = true;
          }
          if (touchMoved) {
            panBy(dx, dy, sc);
            suppressTapUntil = performance.now() + 300;
            applyPose();
          }
        }
      }
    };
    const onWinPointerEnd = e => {
      if (rmbDrag && e.pointerType === 'mouse' && (e.button === 2 || !(e.buttons & 2))) {
        if (rmbDrag.moved) {
          this.suppressContextMenu();
          persistPose(false);
        }
        rmbDrag = null;
      }
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.delete(e.pointerId);
        pinchPrev = touches.size === 2 ? pinchMetrics() : null;
        if (touchMoved) {
          suppressTapUntil = performance.now() + 300;
          if (touches.size === 0) persistPose(false);
        }
        if (touches.size === 0) touchMoved = false;
      }
    };
    canvas.addEventListener('pointerdown', onViewPointerDown);
    window.addEventListener('pointermove', onWinPointerMove);
    window.addEventListener('pointerup', onWinPointerEnd);
    window.addEventListener('pointercancel', onWinPointerEnd);

    screen.list = {
      wheel: dy => {
        if (!screen.zoomed || this.dialogs.length || !dy) return;
        const factor = dy < 0 ? 1.1 : 1 / 1.1;
        pose.scale = Math.max(POSE_MIN_SCALE, Math.min(POSE_MAX_SCALE, pose.scale * factor));
        applyPose();
        schedulePersist();
      },
    };
    screen.keys = e => {
      if (screen.zoomed && (e.key === 'r' || e.key === 'R')) { resetPose(); return true; }
      return false;
    };

    screen.leave = () => {
      if (persistTimer) persistPose(false);
      clearTimeout(persistTimer);
      persistTimer = null;
      this.pendingGreet = null;
      this.app.stage.off('pointermove', look);
      canvas.removeEventListener('pointerdown', onViewPointerDown);
      window.removeEventListener('pointermove', onWinPointerMove);
      window.removeEventListener('pointerup', onWinPointerEnd);
      window.removeEventListener('pointercancel', onWinPointerEnd);
      window.removeEventListener('pointerdown', onInput, true);
      window.removeEventListener('keydown', onInput, true);
      PIXI.Ticker.shared.remove(idleTick);
      snow.destroy();
      clearTimeout(balloon.timer);
      this.stopHomeVoice();
      for (const x of models) if (x.m.animator) x.m.animator.override = null;
    };

    // root_menu_btn (menu_btn: btn_common_sub_02 200, shadow 0.39 10 below, icon 90 31.9 up, title Matisse 40 #eff4f6
    // 44 down): the settings, with the gear (ic_setting_01) in the icon slot
    const btnX = classic && !wide ? FW - 123 : x0 + w - (classic ? 135 : 150);
    const titleFont = classic ? 'M' : 'DB';
    const opt = roundButton(t('adv_menu_setting'), 'ic_setting_01', () => this.openSettings(), {
      size: 200, iconSize: 90, iconY: -31.9, titleY: 44, titleW: classic ? 170 : 182,
      font: classic ? 40 : 46, titleFont, shadow: 0.39,
    });
    opt.position.set(btnX, 309);
    f.addChild(opt);
    // root_sub_btn's first slot (present_btn: btn_common_sub_01 130 at 960, 499; icon tinted #8e889a 24 up, title Matisse
    // 32 #4a4953 32 down): the gallery, with a drawn picture icon
    // (150 rather than 130, so that ギャラリー fits inside the base: the client's sub titles have a light underlay instead)
    const homeSubStyle = {
      size: classic ? 150 : 168, base: 'btn_common_sub_01', color: classic ? '#4a4953' : '#312b3d',
      font: classic ? 24 : 33, titleFont, iconY: -20, titleY: 34, titleW: classic ? 118 : 146, shadow: 0.31,
    };
    const gal = roundButton(t('gallery_title_label'), pictureIcon(0x8e889a), () => this.show('gallery'),
      homeSubStyle);
    gal.position.set(btnX, 499 + 30);
    f.addChild(gal);
    // UI非表示: the zoomed home (Home2.View.mZoomInButton, onClick_ZoomLive2dButton; where the client put the button was
    // not found, so it takes the next sub-button slot, in the gallery's style)
    const zoomBtn = roundButton(t('adv_menu_hide_ui'), hideIcon(0x8e889a), () => setZoom(true),
      homeSubStyle);
    zoomBtn.position.set(btnX, 499 + 30 + 180);
    f.addChild(zoomBtn);
    const langBtn = roundButton(t('shell_lang_btn'), globeIcon(0x8e889a), async () => {
      const i = LANGS.indexOf(getLang());
      await setLang(LANGS[(i + 1) % LANGS.length]);
    }, homeSubStyle);
    langBtn.position.set(btnX, 499 + 30 + 360);
    f.addChild(langBtn);

    const main = new PIXI.Container();
    f.addChild(main);
    const story = this.mainButton({ base: 'btn_home_main_01', title: t(classic ? 'home_btn_title_adv' : 'shell_home_chapters'), deco: classic ? 'story' : null, small: !classic, homeTitle: !classic }, () => this.show('story'));
    const load = this.mainButton({ base: 'btn_home_main_02', title: t('shell_load'), deco: classic ? 'load' : null, small: !classic, homeTitle: !classic }, () => this.openSaves('load'));
    const charaBtn = this.mainButton({ base: 'btn_home_main_02', title: t('menu_home_character_set_title'), deco: classic ? 'character' : null, small: true, homeTitle: !classic }, () => this.show('chara'));
    const banner = classic ? this.resumeBanner() : null;
    if (classic) {
      main.position.set(FW / 2, FH - 936 + 60);
      story.position.set(wide ? -370 : -246, wide ? 35 : 0);
      load.position.set(wide ? 370 : 246, wide ? 35 : 0);
      charaBtn.position.set(0, 215);
      main.addChild(charaBtn, story, load);
      banner.position.set(FW / 2, FH - 370 + 60);
      f.addChild(banner);
    } else {
      const auto = this.saves.auto;
      const col = narrow ? 365 : 410;
      const left = x0 + col / 2 + 28;
      const menuBtn = (txt, iconKind, fn, width = col) => {
        const v = new PIXI.Container();
        const face = new PIXI.Container();
        const bw = width - 34;
        const bar = facet(bw, 88, false);
        bar.position.set(17, 0);
        face.addChild(bar);
        const dia = diamond(-width / 2 + 44, 0, 46);
        face.addChild(dia);
        const ic = new PIXI.Graphics().lineStyle(3.5, 0xf7f0ff, 0.96);
        if (iconKind === 'book') {
          ic.drawRoundedRect(-17, -13, 16, 26, 2).drawRoundedRect(1, -13, 16, 26, 2);
        } else if (iconKind === 'load') {
          ic.drawPolygon([-18, -12, -5, -12, 0, -7, 18, -7, 18, 13, -18, 13]);
        } else if (iconKind === 'chara') {
          ic.drawCircle(0, -8, 8).arc(0, 16, 15, Math.PI * 1.15, Math.PI * 1.85);
        } else if (iconKind === 'exit') {
          ic.moveTo(4, -14).lineTo(-14, -14).lineTo(-14, 14).lineTo(4, 14)
            .moveTo(-4, 0).lineTo(15, 0).moveTo(8, -7).lineTo(15, 0).lineTo(8, 7);
        }
        ic.position.set(-width / 2 + 44, 0);
        face.addChild(ic);
        labelAt(face, txt, 36, -1, { size: 34, color: '#ffffff', w: bw - 108, align: 'left', font: 'DB', min: 18, ellipsis: true });
        v.addChild(face);
        button(v, fn, { press: face, hit: new PIXI.Rectangle(-width / 2, -48, width, 96) });
        main.addChild(v);
        return v;
      };
      // Top-left: Continue header + autosave card fused directly underneath
      const resumeY = 174;
      const resumeV = new PIXI.Container();
      const resumeFace = crystal(new PIXI.Container(), col, 86, '', 34, true);
      const tri = new PIXI.Graphics().beginFill(0xffffff).drawPolygon([-col / 2 + 28, -14, -col / 2 + 52, 0, -col / 2 + 28, 14]).endFill();
      resumeFace.addChild(tri);
      labelAt(resumeFace, t('adv_resume_decide_btn'), 14, -1, { size: 34, color: '#ffffff', w: col - 120, align: 'left', font: 'DB', min: 20 });
      labelAt(resumeFace, '›', col / 2 - 28, -2, { size: 36, color: '#f4e8ff', w: 32, font: 'DB' });
      resumeV.position.set(left, resumeY);
      resumeV.alpha = auto ? 1 : 0.48;
      resumeV.addChild(resumeFace);
      button(resumeV, () => { if (auto) this.loadSave(auto); }, { press: resumeFace, hit: new PIXI.Rectangle(-col / 2, -43, col, 86) });
      main.addChild(resumeV);

      const primaryBtns = [
        menuBtn(t('shell_home_chapters'), 'book', () => this.show('story')),
        menuBtn(t('shell_load'), 'load', () => this.openSaves('load')),
        menuBtn(localLabel('Персонаж', 'Character', 'キャラ', 'Personaje','Personnage','Personagem','Nhân vật'), 'chara', () => this.show('chara')),
      ];
      let exitBtn = null;
      if (desktopWindow) {
        exitBtn = menuBtn(t('shell_exit_game'), 'exit', () => desktopWindow.close());
        exitBtn.position.set(left, FH - 122);
      }
      const cardY = resumeY + 46;
      const cardScale = col / 500;
      const placeUnderCard = previewHeight => {
        const baseY = previewHeight ? cardY + previewHeight * cardScale + 74 : resumeY + 114;
        const maxBottom = exitBtn ? FH - 270 : FH - 100;
        const step = Math.min(126, Math.max(98, (maxBottom - baseY) / Math.max(1, primaryBtns.length - 1)));
        primaryBtns.forEach((b, i) => b.position.set(left, baseY + i * step));
      };
      if (auto) {
        const card = this.homeSavePreview(auto, placeUnderCard);
        card.scale.set(cardScale);
        card.position.set(left, cardY);
        main.addChild(card);
        placeUnderCard(320);
      } else {
        placeUnderCard(0);
      }
      const right = x0 + w - 130;
      [opt, gal, zoomBtn, langBtn].forEach((v, i) => { v.scale.set(0.83); v.position.set(right, 180 + 159 * i); });
    }
    // Keep speech balloons above menu chrome and below dialogs/zoom HUD
    f.addChild(balloon, large);

    // Floating Hide-UI controls (always above character & tap colliders)
    const zoomHud = new PIXI.Container();
    const hudPill = (text, onTap, { w = 210, accent = false } = {}) => {
      const p = new PIXI.Container();
      const face = new PIXI.Container();
      const bg = new PIXI.Graphics()
        .lineStyle(2, accent ? 0xf3b9dd : 0xb399e3, accent ? 0.9 : 0.72)
        .beginFill(0x1d142d, 0.78)
        .drawRoundedRect(-w / 2, -33, w, 66, 33)
        .endFill();
      face.addChild(bg);
      labelAt(face, text, 0, -1, { size: 28, color: '#ffffff', w: w - 34, min: 18, font: 'DB' });
      p.addChild(face);
      button(p, onTap, { hit: new PIXI.Rectangle(-w / 2, -33, w, 66), press: face });
      return p;
    };
    const savePill = hudPill(t('shell_home_save_pos'), () => persistPose(true), { w: 220 });
    savePill.position.set(FW / 2 - 245, 68);
    resetPill = hudPill(t('shell_home_reset_pos'), () => resetPose(), { w: 200 });
    resetPill.position.set(FW / 2 - 15, 68);
    resetPill.alpha = isDefaultPose() ? 0.55 : 1;
    const showUiPill = hudPill(t('shell_home_show_ui'), () => setZoom(false), { w: 240, accent: true });
    showUiPill.position.set(FW / 2 + 225, 68);
    const hintPill = new PIXI.Container();
    hintPill.position.set(FW / 2, FH - 68);
    hintPill.addChild(new PIXI.Graphics()
      .lineStyle(1.5, 0xb399e3, 0.45)
      .beginFill(0x1d142d, 0.72)
      .drawRoundedRect(-280, -23, 560, 46, 23)
      .endFill());
    const poseHint = labelAt(hintPill, isAndroid ? t('shell_home_pose_hint_mobile') : t('shell_home_pose_hint_pc'),
      0, -1, { size: 24, min: 16, color: '#e8dff5', w: 520, font: 'DB' });
    poseHint.view.alpha = 0.88;
    zoomHud.addChild(savePill, resetPill, showUiPill, hintPill);
    zoomHud.visible = false;
    zoomHud.alpha = 0;
    zoomHud.interactiveChildren = false;
    f.addChild(zoomHud);
    screen.zoomHud = zoomHud;

    // The zoomed home (View.ZoomLive2D: the home animator's balloon_entry / balloon_out, home_ui_balloon_*, 1/3 s): the
    // menus, mission and small balloon fade out (the client also takes the common header and footer away) and the large
    // balloon takes the lines; tap_collider_2 is on, so the characters still answer a tap. A tap anywhere else, right
    // click or Esc fades the menus back (how the client left it was not read).
    const chrome = [opt, gal, zoomBtn, langBtn, main];
    if (banner) chrome.push(banner);
    screen.zoomed = false;
    const setZoom = on => {
      if (screen.zoomed === on || this.current !== screen) return;
      screen.zoomed = on;
      if (!on) {
        rmbDrag = null;
        touches.clear();
        pinchPrev = null;
        touchMoved = false;
      }
      click(on ? 'decide' : 'cancel');
      this.unsay(balloon);
      exit.interactive = on;
      const from = chrome.map(c => c.alpha);
      const hudFrom = zoomHud.alpha;
      for (const c of chrome) {
        c.visible = true;
        c.interactiveChildren = !on;
        if (c !== main && c !== banner) c.interactive = !on;
      }
      zoomHud.visible = true;
      zoomHud.interactiveChildren = on;
      tween(333, k => {
        chrome.forEach((c, i) => { if (!c.destroyed) c.alpha = on ? from[i] * (1 - k) : from[i] + (1 - from[i]) * k; });
        if (!zoomHud.destroyed) zoomHud.alpha = on ? hudFrom + (1 - hudFrom) * k : hudFrom * (1 - k);
      }).then(() => {
        if (screen.zoomed === on) {
          for (const c of chrome) if (!c.destroyed) c.visible = !on;
          if (!zoomHud.destroyed) zoomHud.visible = on;
        }
      });
    };
    screen.zoomBack = () => { if (!screen.zoomed) return false; setZoom(false); return true; };
    screen.zoomToggle = () => setZoom(!screen.zoomed);

    screen.enter = async () => {
      // home_ui_entry: the whole UI scales up and fades in; the buttons follow (btn_home_main_entry)
      main.alpha = 0;
      if (banner) banner.alpha = 0;
      await tween(330, k => { if (!view.destroyed) f.setClipScale(0.97 + 0.03 * k); });
      if (view.destroyed) return;
      const y0 = main.y;
      await tween(220, k => {
        if (view.destroyed) return;
        main.alpha = k;
        if (banner) banner.alpha = k;
        main.y = y0 + 20 * (1 - k);
      });
      if (view.destroyed) return;
      // The character's greeting waits until audio is enabled and plays only if this home screen is still open.
      if (!this.greeted || this.lastChara !== settings.homeChara) {
        const greet = () => {
          if (this.current !== screen) return;
          this.greeted = true;
          this.lastChara = settings.homeChara;
          const kinds = greetKinds();
          react(kinds.find(k => voices?.[k]?.length) || kinds.at(-1), false);
        };
        if (this.unlocked) greet();
        else this.pendingGreet = greet;
      }
    };
    this.homeView = screen;
    return screen;
  }

  // A home voice clip (extract_home_voices.py: voice/home/<bank>__<cue>.ogg) with the card mouthing it by its level, as the
  // story's voices are (Stage.playVoice); its line in the balloon when the data has one (a transcript; the client's text
  // came with the server's home data, which was not kept)
  // (inLine: a part of a pair line, which must not end the line it belongs to.) Resolves when the clip ends or is cut.
  homeVoice(m, x, balloon, inLine = false, who = -1) {
    if (inLine) this.stopHomeAudio(); else this.stopHomeVoice();
    let finished;
    const ended = new Promise(r => { finished = r; });
    const a = this.stage.takeAudio(`/voice/home/${x.v}.ogg`);
    this.homeAudio = a;
    // the element plays as it is; the level is read off a copy of its sound (Stage.voiceMeter)
    const meter = this.stage.voiceMeter(a);
    const level = meter && (() => (this.homeAudio !== a ? 0 : meter()));
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      if (this.homeAudio === a) this.homeAudio = null;
      // (a clip cut short too: with a pair the other model is not given a new voice that would replace this one)
      if (level && m?.animator?.voiceLevel === level) m.animator.stopTalk();
      if (balloon) this.unsay(balloon, 800);       // (the next part of a pair line, 0.5 s on, keeps it)
      releaseMedia(a);
      finished();
    };
    a.onended = done;
    a.onerror = done;
    playMedia(a).then(() => { if (!settled && this.homeAudio === a && level && m?.animator) m.animator.startTalk(null, level); }).catch(done);
    if (balloon) {
      if (x.t) this.say(balloon, tr(x.t), who, true);
      else this.unsay(balloon);
    }
    return ended;
  }

  // ends the clip playing and any pair line in progress
  stopHomeVoice() {
    this.homeSeq = (this.homeSeq || 0) + 1;
    this.stopHomeAudio();
  }

  stopHomeAudio() {
    const a = this.homeAudio;
    this.homeAudio = null;
    if (a) {
      if (a.onended) a.onended();
      else releaseMedia(a);
    }
  }

  // home_main_btn: diamond base with a banner (adv_btn) or a plain base (the upgrade page's buttons), title and deco text
  mainButton({ banner = null, base = null, title, deco, small = false, disabled = false, homeTitle = false }, onTap) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    if (banner) {
      face.addChild(imgAt('img_home_main_base_02', 0, -8, 325, 325, { tint: 0x000000, alpha: 0.35 }));
      face.addChild(imgAt(banner, 0, -8, 376, 376));
      face.addChild(imgAt('img_home_main_base_01', -6, -2, 406, 392));
      labelAt(face, deco, 0, 4, { size: 22, color: '#cec8ff', w: 200, spacing: 4 });
      labelAt(face, title, 0, 38, { size: 44, color: '#f0eeff', w: 240, h: 96 });
    } else {
      const s = homeTitle ? 392 : small ? 360 : 401;
      face.addChild(imgAt(base, 0, 0, s, s, { tint: homeTitle ? 0xd8c8ec : 0xffffff }));
      const wrappedClassic = !homeTitle && title.includes(' ');
      const textStyle = homeTitle
        ? { size: 46, min: 24, color: '#ffffff', font: 'DB', w: 244, h: 106, wrap: title.includes(' '), lineSpacing: -30 }
        : { size: small ? 36 : 42, min: 20, color: '#f0eeff', font: wrappedClassic ? 'DB' : 'M', w: small ? 216 : 230, h: wrappedClassic ? 78 : 60, wrap: wrappedClassic, lineSpacing: wrappedClassic ? -30 : 0 };
      const titleY = homeTitle ? -5 : small && deco ? (wrappedClassic ? -12 : 6) : 0;
      labelAt(face, title, 0, titleY, textStyle);
      if (deco) labelAt(face, deco, 0, small ? (wrappedClassic ? 54 : 52) : 74, { size: 22, color: '#cec8ff', w: 200, spacing: 4 });
    }
    // a diamond hit area (img_collision)
    const r = homeTitle ? 163 : small ? 150 : 175;
    button(v, onTap, { hit: new PIXI.Polygon([0, -r, r, 0, 0, r, -r, 0]), press: face, disabled: () => disabled });
    if (disabled) {
      v.alpha = 0.62;
      v.buttonMode = false;
    }
    return v;
  }

  homeSavePreview(save, placeUnderResume) {
    const v = new PIXI.Container();
    const section = this.story.find(x => x.id === save.section);
    const backing = new PIXI.Graphics();
    v.addChild(backing);
    const width = 500, padding = 20, maxHeight = 404;
    const hit = new PIXI.Rectangle(-width / 2, 0, width, 112);
    const textWidth = width - 2 * padding;
    labelAt(v, t('shell_autosave'), hit.x + padding + 104, 25, {
      size: 27, color: '#f0e3ff', w: 208, align: 'left', font: 'DB',
    });
    if (save.time && Number.isFinite(new Date(save.time).getTime())) {
      labelAt(v, stamp(save.time), width / 2 - padding - 103, 25, {
        size: 26, color: '#eee3f9', w: 206, align: 'right', font: 'DB',
      });
    }

    const block = (size, color, font = 'DB', lineSpacing = -15) => labelAt(v, '', 0, 0, {
      size, color, font, w: textWidth, h: maxHeight, align: 'left', valign: 'top',
      wrap: true, auto: false, lineSpacing,
    });
    const position = block(33, '#ffffff', 'B');
    const sceneName = block(28, '#f0e3ff');
    const speaker = block(25, '#f0e3ff');
    const body = block(29, '#faf6ff', 'DB', -27);
    const rule = fill(textWidth, 1, 0xcabae4, 0.48);
    rule.x = hit.x + padding;
    v.addChild(rule);

    const placeText = (label, text, y, limit) => {
      label.view.y = y;
      label.set(text);
      if (!text) return y;
      const { lines, size, lh } = label.tmp.lay;
      const capacity = Math.max(1, 1 + Math.floor((limit - size) / lh));
      if (lines.length > capacity) {
        const visible = lines.slice(0, capacity);
        const last = [...visible.at(-1)];
        while (last.length && label.tmp.measure(last.join('') + '…', size) > label.w) last.pop();
        visible[capacity - 1] = last.join('').trimEnd() + '…';
        label.set(visible.join('\n'));
      }
      return y + size + (Math.min(lines.length, capacity) - 1) * lh;
    };

    const synopsis = section && !/^\?+$/.test(section.summary)
      ? tr(clean(section.summary).replace(/\r?\n/g, '')) : '';
    this.bindSavePreview(body, section, save, (_, line, row) => {
      const dialogue = clean(line?.text).replace(/\s+/g, ' ');
      const details = dialogue || synopsis;
      const scene = section?.scenes?.find(s => s.num === Number(row?._src?.scene));
      const sceneTitle = clean(scene?.name);
      let y = placeText(position, section ? this.sectionLabel(section) : `#${save.section}`, 48, 85);
      y = placeText(sceneName, sceneTitle && !/^\?+$/.test(sceneTitle) ? tr(sceneTitle) : '', y + 6, 76);
      rule.visible = !!details;
      rule.y = y + 9;
      y = placeText(speaker, dialogue ? line.speaker : '', y + 18, 30);
      if (dialogue && line.speaker) y += 5;
      hit.height = placeText(body, details, y, maxHeight - y - padding) + padding;
      placeUnderResume(hit.height);
      backing.clear().lineStyle(1.5, 0xc2acd8, 0.6).beginFill(0x1a1328, 0.88)
        .drawPolygon([hit.x,18,hit.x+18,0,-hit.x-18,0,-hit.x,18,-hit.x,hit.height-18,-hit.x-18,hit.height,hit.x+18,hit.height,hit.x,hit.height-18]).endFill();
      return body.tmp.full;
    });
    button(v, () => this.loadSave(save), { hit });
    return v;
  }

  resumeBanner() {
    const v = new PIXI.Container();
    const auto = this.saves.auto;
    v.addChild(imgAt('base_main_mission_01', 0, 0, 1039, 246));
    labelAt(v, t('adv_resume_decide_btn').toUpperCase(), -70, -74, { size: 30, color: '#eee2ff', w: 456, align: 'left', spacing: 2 });
    if (auto) {
      const s = this.story.find(x => x.id === auto.section);
      labelAt(v, s ? this.sectionLabel(s) : `#${auto.section}`, -76, -35, { size: 40, color: '#ffffff', w: 456, align: 'left', min: 22, ellipsis: true });
      const date = stamp(auto.time);
      const preview = labelAt(v, date, -69, 40, { size: 28, color: '#efdfff', w: 467, h: 76, align: 'left', valign: 'top', font: 'DB', wrap: true });
      this.bindSavePreview(preview, s, auto, text => text ? `${date}　${text.slice(0, 40)}` : date);
    } else {
      labelAt(v, t('shell_no_continue'), -76, -35, { size: 40, color: '#ffffff', w: 456, align: 'left' });
      labelAt(v, t('shell_continue_hint'), -69, 30, { size: 28, color: '#efdfff', w: 467, align: 'left', font: 'DB' });
    }
    const btn = commonButton(t('adv_resume_decide_btn'), () => auto && this.loadSave(auto), { kind: 'purple', w: 260, h: 93, size: 44, disabled: () => !auto });
    btn.position.set(1039 / 2 - 173, 10);
    if (!auto) btn.setDisabled(true);
    v.addChild(btn);
    return v;
  }

  // ======================================================================================================================
  // STORY: chapter select (adv_select_ui, adv_select_cell)
  charaTitle(c) {
    if (!c) return '';
    if (getLang() === 'ja') return c.title;
    const name = trSpeaker(c.name);
    return c.outfit && c.outfit !== '標準' ? `${name} (${tr(c.outfit)})` : name;
  }
  chapterLabel(ch) {
    if (ch.id === 0) return t('shell_prologue_short');
    if (getLang() !== 'ja' && ch.name && tr(ch.name) !== ch.name) {
      const title = tr(ch.name).replace(/\s*\([^)]*\)$/, '');
      return this.isEvent(ch) ? title : title.split(/\s*:\s*/)[0];
    }
    if (this.isEvent(ch)) return tr(ch.name.replace(/\s*\([^)]*\)$/, ''));
    return t('adv_select_cell_title', ch.id) || tr(ch.title);
  }
  // the chapter's full title: 第N章 and its name, or the name as it is for chapters that are not numbered (新章4 名探偵スバル)
  chapterTitle(ch) {
    if (ch.id === 0) return t('shell_prologue');
    if (getLang() !== 'ja' && tr(ch.name) !== ch.name) return tr(ch.name);
    return /^第\d+章/.test(ch.name) ? `${this.chapterLabel(ch)}  ${tr(ch.name.replace(/^第\d+章\s*/, ''))}` : tr(ch.name);
  }
  sectionLabel(s) {
    const route = s.route && s.route !== '本編' ? `  ${trRoute(s.route.replace(/^本編：/, ''))}` : '';
    return `${s.chapter.id === 0 ? t('shell_prologue') : `${this.chapterLabel(s.chapter)} ${tr(clean(s.name))}`}${route}`;
  }
  playable(ch) { return this.story.some(s => s.chapter.id === ch.id); }

  async buildStory(focusId = null) {
    await Promise.all([this.chartReady, this.manifestReady]);
    const { wide, narrow, x0, w } = getVis();
    const chapters = this.chapters.filter(c => c.id !== 99);
    let focus = Math.max(0, chapters.findIndex(c => c.id === (focusId ?? this.progress.last?.chapter ?? 1)));
    const view = new PIXI.Container();
    view.addChild(cover(`/bg/${STORY_BG}.png`, { dim: 0.12 }));
    const bgHolder = new PIXI.Container();         // an event chapter's own background over the door, faded in on focus
    view.addChild(bgHolder);
    const f = frame();
    view.addChild(f);
    const screen = { view };
    // the home character on the left (live2D_chara: -162, 337 from the centre)
    const chara = getCharacter(settings.homeChara);
    const models = await this.homeModels(chara);
    for (const x of models) {
      this.placeStoryModel(x.m, x.id, x.slot);
      if (wide) x.m.x -= 160;
      f.addChild(x.m);
      x.m.animator?.idle();
    }
    screen.charaModel = models[0]?.m || null;
    screen.charaModel2 = models[1]?.m || null;
    // chapter caption (img_chapter_title_base, 279 high, 124 below the centre, across the screen)
    const cap = new PIXI.Container();
    cap.position.set(0, FH / 2 + 252);
    cap.addChild(imgAt('img_adv_quest_caption_base', FW / 2, 0, Math.max(1720, w + 80), 279));
    const capOff = wide ? -150 : 0;
    const capW = wide ? 840 : 689, capExW = wide ? 840 : 721;
    const catTxt = labelAt(cap, 'story', 0, -37 + 0, { size: 180, color: '#ffffff', alpha: 0.12, w: 1040, h: 206, spacing: 6 });
    catTxt.view.x = -20 + capOff;
    const capTitle = labelAt(cap, '', 25 + capOff + capW / 2, -100, { size: 43, color: '#eef3f5', w: capW, align: 'left' });
    const capEx = labelAt(cap, '', 27 + capOff + capExW / 2, 11, { size: 31, color: '#bee3f2', w: capExW, h: 117, align: 'left', font: 'DB', wrap: true });
    // 章END到達ルート数 and its count, a crown before it once every END is reached (adv_select_cell: ic_complete)
    const capClear = labelAt(cap, '', 28 + capOff + 420 / 2, 110, { size: 32, color: '#7fbdd6', w: 420, align: 'left', font: 'B' });
    const capCrown = imgAt('ic_complete', 470 + capOff, 108, 48, 33);
    cap.addChild(capCrown);
    const capCount = labelAt(cap, '', 500 + capOff + 200 / 2, 110, { size: 32, color: '#ffffff', w: 200, align: 'left', font: 'B' });
    f.addChild(cap);
    // the title bar (root_title: img_base_title_01, 257 down)
    const bar = new PIXI.Container();
    bar.addChild(imgAt('img_base_title_01', FW / 2, 150, Math.max(1476, w + 40), 99));
    labelAt(bar, t('adv_select_root_title'), FW / 2, 150, { size: 44, color: '#ffffff', w: 724 });
    f.addChild(bar);

    // the chapter cells: a column on the right, 360 apart, the focused one centred
    const list = new PIXI.Container();
    f.addChild(list);
    const openChapter = i => {
      const ch = chapters[i];
      if (!ch) return;
      if (i !== focus) { setFocus(i); return; }
      if (!this.playable(ch)) { this.toast(t('adv_select_root_locked')); return; }
      if (!this.prog.chapterOpen(ch)) { this.openCondition(null, { chapter: ch }); return; }
      if (this.progress.last?.chapter !== ch.id) this.remember(null, ch.id);
      this.show('sections', ch);
    };
    const cells = chapters.map((ch, i) => {
      const c = this.chapterCell(ch, () => openChapter(i));
      list.addChild(c);
      return c;
    });
    let y = 0, target = 0;
    const CY = 760, STEP = 380, cellX = wide ? 1080 : 840;
    const layout = () => {
      cells.forEach((c, i) => {
        const d = i - y;
        c.position.set(cellX + Math.abs(d) * 40, CY + d * STEP);
        const s = Math.max(0.6, 1 - Math.abs(d) * 0.22);
        c.scale.set(s);
        c.alpha = Math.max(0, 1 - Math.abs(d) * 0.35);
        c.zIndex = -Math.abs(d);
      });
      list.sortableChildren = true;
    };
    const setFocus = (i, instant = false) => {
      focus = Math.max(0, Math.min(chapters.length - 1, i));
      target = focus;
      const ch = chapters[focus];
      capTitle.set(this.chapterTitle(ch));
      const secs = this.story.filter(s => s.chapter.id === ch.id);
      const locked = this.playable(ch) && !this.prog.chapterOpen(ch);
      capEx.set(!this.playable(ch) ? t('shell_chapter_unrecorded')
        : locked ? `${t('adv_select_cell_lock_condition')}: ${this.prog.chapterLockTexts(ch).join(' ')}`
        : tr(clean(ch.sections?.[0]?.summary || '').replace(/\n/g, '')));
      const ends = secs.filter(s => s.end), reached = ends.filter(s => this.progress.cleared[s.id]).length;
      const event = this.isEvent(ch);
      const shown = this.playable(ch) && ends.length && !event;
      const cleared = secs.filter(s => this.progress.cleared[s.id]).length;
      capClear.set(shown ? t('shell_chapter_end_routes') : event && this.playable(ch) ? t('shell_cleared_sections', cleared, secs.length) : '');
      capCount.set(shown ? `${reached}/${ends.length}` : '');
      capCrown.visible = !!shown;
      capCrown.alpha = shown && reached === ends.length ? 1 : 0.35;
      const fadeTo = nb => {
        if (nb) { nb.alpha = 0; bgHolder.addChild(nb); }
        const old = bgHolder.children.filter(c => c !== nb);
        tween(300, k => { if (nb) nb.alpha = k; else for (const c of old) c.alpha = Math.min(c.alpha, 1 - k); })
          .then(() => { for (const c of old) if (!c.destroyed) { bgHolder.removeChild(c); c.destroy({ children: true }); } });
      };
      if (event) this.chapterBg(ch).then(name => {
        if (focus !== chapters.indexOf(ch) || view.destroyed) return;
        fadeTo(cover(`/bg/${name}.png`, { dim: 0.25 }));
      });
      else if (bgHolder.children.length) fadeTo(null);
      if (instant) { y = target; layout(); }
    };
    const tick = () => { if (Math.abs(target - y) > 0.001) { y += (target - y) * 0.2; layout(); } };
    PIXI.Ticker.shared.add(tick);
    // drag / wheel move the focus
    let drag = null;
    const hit = new PIXI.Container();
    hit.hitArea = new PIXI.Rectangle(wide ? 680 : 560, 260, 920, 1500);
    hit.interactive = true;
    f.addChildAt(hit, f.getChildIndex(list));
    list.interactive = true;
    const startDrag = e => { if (e.data.button !== 2) drag = { y0: e.data.global.y, f0: y }; };
    const moveDrag = e => { if (drag) { y = target = Math.max(-0.3, Math.min(chapters.length - 0.7, drag.f0 - (e.data.global.y - drag.y0) / K / STEP)); layout(); } };
    const endDrag = () => { if (drag) { drag = null; setFocus(Math.round(y)); } };
    for (const targetHit of [hit, list]) {
      targetHit.on('pointerdown', startDrag);
      targetHit.on('pointermove', moveDrag);
      targetHit.on('pointerup', endDrag);
      targetHit.on('pointerupoutside', endDrag);
      targetHit.on('pointercancel', endDrag);
    }
    screen.list = { wheel: dy => setFocus(focus + Math.sign(dy)) };
    setFocus(focus, true);
    this.backButtons(f, () => this.show('home'));
    screen.leave = () => {
      PIXI.Ticker.shared.remove(tick);
      for (const x of models) if (x.m.animator) x.m.animator.override = null;
    };
    screen.enter = () => clip('adv_select_ui_entry', { SafeArea: f });
    screen.keys = e => {
      if (e.key === 'ArrowUp') setFocus(focus - 1);
      else if (e.key === 'ArrowDown') setFocus(focus + 1);
      else if (e.key === 'Enter' || e.key === ' ') openChapter(focus);
      else return false;
      return true;
    };
    return screen;
  }

  // a chapter's picture: the first background its first section shows
  chapterBg(ch) {
    this.bgCache ??= new Map();
    if (!this.bgCache.has(ch.id)) {
      const s = this.story.find(x => x.chapter.id === ch.id) || ch.sections?.[0];
      this.bgCache.set(ch.id, s ? this.bgOf(s).catch(() => null).then(n => n || 'adv_bg169a_memory') : Promise.resolve('adv_bg169a_memory'));
    }
    return this.bgCache.get(ch.id);
  }

  chapterCell(ch, onTap) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    face.addChild(imgAt('img_adv_quest_base_01', 0, 0, 430, 443));
    // root_thumbnail: the chapter's picture inside the diamond (PolygonalImage2D mask, 368)
    const thumb = new PIXI.Container();
    const mask = new PIXI.Graphics().beginFill(0xffffff).drawPolygon([0, -178, 178, 0, 0, 178, -178, 0]).endFill();
    thumb.addChild(mask);
    thumb.mask = mask;
    face.addChild(thumb);
    const pic = this.chapterPic(ch);
    (pic ? Promise.resolve(pic) : this.chapterBg(ch).then(name => this.thumbUrl(name))).then(url => {
      if (v.destroyed) return;
      const s = PIXI.Sprite.from(url);
      const fit = () => { if (s.destroyed) return; const k = 360 / Math.min(s.texture.width, s.texture.height); s.scale.set(k); s.anchor.set(0.5); };
      if (s.texture.valid) fit(); else s.texture.once('update', fit);
      thumb.addChild(s);
    });
    face.addChild(imgAt('img_adv_quest_base_03', 0, 116, 368, 185));
    labelAt(face, this.chapterLabel(ch), 0, 66, { size: 40, color: '#eefeff', w: 220 });
    labelAt(face, 'story', 0, 109, { size: 22, color: '#ffffff', w: 144, spacing: 3 });
    if (!this.playable(ch) || !this.prog.chapterOpen(ch)) {
      // 未収録, or locked by its condition (adv_select_cell: the lock and 開放条件)
      face.addChild(imgAt('img_adv_quest_base_02', 0, -6, 431, 431, { alpha: 0.92 }));
      face.addChild(imgAt('ic_lock_01', 0, -43, 54, 63));
      labelAt(face, this.playable(ch) ? t('adv_select_cell_lock_condition') : t('shell_unrecorded'), 0, 24, { size: 36, color: '#eaeaea', w: 250, font: 'DB' });
    } else {
      const secs = this.story.filter(s => s.chapter.id === ch.id);
      const n = secs.filter(s => this.progress.cleared[s.id]).length;
      if (n) {
        face.addChild(imgAt('img_adv_quest_label', 0, 151, 200, 52));
        labelAt(face, n === secs.length ? 'Complete' : 'Clear', 0, 158, { size: 28, color: '#ffffff', w: 149 });
      }
      if (this.i18nManifest) {
        const parts = [];
        for (const l of LANGS.filter(code => code !== 'ja')) {
          const st = this.i18nManifest[l]?.[String(ch.id)];
          if (st && st[0] > 0) parts.push(st[0] >= st[1] ? l.toUpperCase() : `${l.toUpperCase()} ${Math.round(100 * st[0] / st[1])}%`);
        }
        if (parts.length) {
          const b = new PIXI.Container();
          b.position.set(0, -108);
          const lbl = labelAt(b, parts.join('  '), 0, -1, { size: 20, color: '#f0eaff', w: 358, min: 14, font: 'B' });
          const textW = lbl.tmp.rows.reduce((m, r) => Math.max(m, r.width || 0), 0);
          const pw = Math.min(390, Math.max(220, Math.ceil(textW + 32)));
          const pill = new PIXI.Graphics().beginFill(0x281e46, 0.88).lineStyle(2, 0xb8a2ff, 0.85).drawRoundedRect(-pw / 2, -16, pw, 32, 16).endFill();
          b.addChildAt(pill, 0);
          face.addChild(b);
        }
      }
    }
    button(v, onTap, { hit: new PIXI.Polygon([0, -200, 200, 0, 0, 200, -200, 0]), press: face });
    return v;
  }

  // btn_back_home: back bottom left, home bottom right (btn_bottom, 35 up, 213 x 141)
  backButtons(f, onBack, home = true) {
    const mk = (icon, x, fn, sound) => {
      const b = new PIXI.Container();
      const face = new PIXI.Container();
      const base = img('btn_back_home', 213, 141);
      base.position.set(-106.5, -70.5 - 15);
      if (x > FW / 2) { base.scale.x = -1; base.x += 213; }
      face.addChild(base);
      face.addChild(imgAt(icon, x > FW / 2 ? 40 : -40, -10 - 15 + 15, 75, 75));
      b.addChild(face);
      b.position.set(x, FH - 35 - 70.5);
      button(b, fn, { hit: new PIXI.Rectangle(-106, -100, 213, 160), press: face, sound });
      f.addChild(b);
      return b;
    };
    const { x0, w } = getVis();
    mk('ic_back', x0 + 106.5 + 0, onBack, 'cancel');
    if (home) mk('ic_home', x0 + w - 106.5, () => this.show('home'), 'cancel');
  }

  // Panning and zoom over a chart map (the section select, the flowchart): drag (DOM pointer events, so a drag that starts
  // on a cell pans too; past 12 px the cell's tap is cancelled), two fingers pinch, the wheel scrolls (Shift: across),
  // Ctrl + wheel or + / - zoom, arrows pan.
  // bounds: the map's extent in its own units; opts: top, viewH (the window in frame units), zoom, start(map, zoom, top, viewH)
  // places the map before the first clamp. Returns { list, keys, leave, zoom(), focus(x, y) }
  mapControls(f, map, bounds, opts) {
    const { top: TOP, viewH: VIEW_H } = opts;
    let zoom = opts.zoom ?? 1.15;
    const clamp = () => {
      zoom = Math.max(0.3, Math.min(1.5, zoom));
      map.scale.set(zoom);
      const { x0, w: vw } = getVis();
      const w = (bounds.x1 - bounds.x0) * zoom, h = (bounds.y1 - bounds.y0) * zoom;
      const left = x0, right = x0 + vw;
      map.x = w <= vw ? (left + right) / 2 - (bounds.x0 + bounds.x1) / 2 * zoom
        : Math.min(left - bounds.x0 * zoom, Math.max(right - bounds.x1 * zoom, map.x));
      map.y = h <= VIEW_H ? TOP + VIEW_H / 2 - (bounds.y0 + bounds.y1) / 2 * zoom
        : Math.min(TOP - bounds.y0 * zoom, Math.max(TOP + VIEW_H - bounds.y1 * zoom, map.y));
    };
    const zoomAt = (k, fx = FW / 2, fy = TOP + VIEW_H / 2) => {
      const mx = (fx - map.x) / zoom, my = (fy - map.y) / zoom;
      zoom *= k;
      zoom = Math.max(0.3, Math.min(1.5, zoom));
      map.x = fx - mx * zoom; map.y = fy - my * zoom;
      clamp();
    };
    opts.start?.(map, zoom, TOP, VIEW_H);
    clamp();
    const canvas = this.app.view;
    const toFrame = e => {
      const r = canvas.getBoundingClientRect();
      const cx = (e.clientX - r.left) / r.width * this.app.renderer.screen.width - this.app.stage.x;
      const cy = (e.clientY - r.top) / r.height * H - this.app.stage.y;
      return { x: (cx - f.x) / f.scale.x, y: (cy - f.y) / f.scale.y };
    };
    const ptrs = new Map();
    let pinch = null, vel = { x: 0, y: 0 }, last = 0;
    const down = e => {
      if (this.dialogs.length || e.button === 2) return;
      ptrs.set(e.pointerId, toFrame(e));
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom }; }
      vel = { x: 0, y: 0 };
    };
    const move = e => {
      if (!ptrs.has(e.pointerId)) return;
      const p = toFrame(e), o = ptrs.get(e.pointerId);
      ptrs.set(e.pointerId, p);
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const k = pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d) / zoom;
        zoomAt(k, (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      map.x += p.x - o.x; map.y += p.y - o.y;
      const now = performance.now();
      vel = { x: (p.x - o.x) / Math.max(1, now - last) * 16, y: (p.y - o.y) / Math.max(1, now - last) * 16 };
      last = now;
      clamp();
    };
    const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    const tick = () => {
      if (ptrs.size || (Math.abs(vel.x) < 0.2 && Math.abs(vel.y) < 0.2)) return;
      map.x += vel.x; map.y += vel.y; vel.x *= 0.92; vel.y *= 0.92;
      clamp();
    };
    PIXI.Ticker.shared.add(tick);
    const screen = {};
    screen.list = { wheel: (dy, e) => {
      if (e?.ctrlKey) { zoomAt(dy > 0 ? 1 / 1.1 : 1.1); return; }
      if (e?.shiftKey) map.x -= dy; else map.y -= dy;
      clamp();
    } };
    screen.keys = e => {
      const step = 160;
      if (e.key === '+' || e.key === '=') zoomAt(1.15);
      else if (e.key === '-') zoomAt(1 / 1.15);
      else if (e.key === 'ArrowUp') map.y += step;
      else if (e.key === 'ArrowDown') map.y -= step;
      else if (e.key === 'ArrowLeft') map.x += step;
      else if (e.key === 'ArrowRight') map.x -= step;
      else return false;
      clamp();
      return true;
    };
    screen.leave = () => {
      PIXI.Ticker.shared.remove(tick);
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    screen.zoom = () => zoom;
    // centre a point of the map in the window (glides there)
    screen.focus = (x, y) => {
      const tx = FW / 2 - x * zoom, ty = TOP + VIEW_H / 2 - y * zoom, x0 = map.x, y0 = map.y;
      vel = { x: 0, y: 0 };
      tween(260, k => { map.x = x0 + (tx - x0) * k; map.y = y0 + (ty - y0) * k; clamp(); });
    };
    return screen;
  }

  // ======================================================================================================================
  // SECTIONS: the chapter's chart (adv_section_select_ui: ScrollViewSections, cells adv_section_part_ui_01 / _02 for IF routes)
  //
  // Read from the client: a section's cell sits on the grid of Settings.SectionParam (start (0, -100), width 290, height -325:
  // x = 290 sec_pos_x, y = 100 + 325 sec_pos_y down from the top, SceneNode.CalcPos); next_section_id joins cells with route
  // lines (ScrollViewBase, RouteChip: chart_map_line_* chips 30 units with an 8-unit bar, #dbe1ef, #34ffdb on a route passed);
  // the map opens at scale 1.15 (mapScaleStart; 0.2-1.5), SCROLL_MARGIN 300 x 240. A locked cell (SectionIcon.SetLockView)
  // covers its thumbnail (#3a383f) with ? when its condition is the episode before (types 1, 2), else the lock and 開放条件;
  // a tap on it opens the condition (ShowSectionCondition). An END cell has the end line, 章：END and its route below.
  async buildSections(ch) {
    await this.chartReady;
    const { wide, narrow, x0, w } = getVis();
    const SX = 290, SY = 325, Y0 = 100, CW = 525, CH = 262, END_Y = 264;
    const view = new PIXI.Container();
    view.addChild(this.isEvent(ch) ? cover(`/bg/${await this.chapterBg(ch)}.png`, { dim: 0.45 }) : cover(`/bg/${STORY_BG}.png`, { dim: 0.12 }));
    const f = frame();
    view.addChild(f);
    const P = this.prog;
    const playable = new Map(this.story.filter(s => s.chapter.id === ch.id).map(s => [s.id, s]));
    // the chapter's cells: every section of the chapter (未収録 ones covered); the prologue's tutorial sections share cells,
    // so it shows its playable section only
    let nodes = (ch.id === 0 ? [...playable.values()] : (ch.sections || []).map(s => playable.get(s.id) || { ...s, chapter: ch }))
      .filter(s => s.pos);
    // the event chapters' sections have no grid (every one at 0, 0): one column in story order
    if (nodes.length > 1 && nodes.every(s => s.pos[0] === nodes[0].pos[0] && s.pos[1] === nodes[0].pos[1]))
      nodes = nodes.map((s, i) => ({ ...s, pos: [0, i] }));
    const byId = new Map(nodes.map(s => [s.id, s]));
    const at = s => ({ x: SX * s.pos[0], y: Y0 + SY * s.pos[1] });
    const cleared = s => !!this.progress.cleared[s.id];

    const map = new PIXI.Container();
    const lines = new PIXI.Graphics(), cells = new PIXI.Container();
    map.addChild(lines, cells);
    f.addChild(map);
    // the map shows from the header's top edge down (the client's scroll view fills the screen under the header; above it
    // the phone's status area)
    const clipMask = fill(w, FH - 204, 0xffffff);
    clipMask.position.set(x0, 204);
    f.addChild(clipMask);
    map.mask = clipMask;
    // route lines: down from the parent to the gap below its row, across, down into the child (the chips meet in T and +)
    const W8 = 8, GREY = 0xdbe1ef, PASSED = 0x34ffdb;
    const seg = (x0, y0, x1, y1, c) => {
      lines.beginFill(c);
      if (x0 === x1) lines.drawRect(x0 - W8 / 2, Math.min(y0, y1) - W8 / 2, W8, Math.abs(y1 - y0) + W8);
      else lines.drawRect(Math.min(x0, x1) - W8 / 2, y0 - W8 / 2, Math.abs(x1 - x0) + W8, W8);
      lines.endFill();
    };
    const edges = [];
    for (const s of nodes) for (const n of s.next || []) if (byId.has(n)) edges.push([s, byId.get(n)]);
    // grey first, the passed routes over them
    for (const pass of [false, true]) {
      for (const [a, b] of edges) {
        const passed = cleared(a) && cleared(b);
        if (passed !== pass) continue;
        const p = at(a), c = at(b), ym = p.y + SY / 2, col = passed ? PASSED : GREY;
        if (p.x === c.x) seg(p.x, p.y, c.x, c.y, col);
        else { seg(p.x, p.y, p.x, ym, col); seg(p.x, ym, c.x, ym, col); seg(c.x, ym, c.x, c.y, col); }
      }
      for (const s of nodes) if (s.end && cleared(s) === pass) seg(at(s).x, at(s).y, at(s).x, at(s).y + END_Y, pass ? PASSED : GREY);
    }
    const lastId = this.progress.last?.section;
    const openDetail = s => {
      if (!playable.has(s.id)) { this.toast(t('shell_section_unrecorded')); return; }
      if (!P.sectionOpen(s)) { this.openCondition(s); return; }
      this.remember(s);
      this.openSectionView(s);
    };
    for (const s of nodes) {
      const p = at(s);
      const cell = this.sectionCell(s, { playable: playable.has(s.id), open: !playable.has(s.id) || P.sectionOpen(s),
        lock: playable.has(s.id) ? P.lockView(s) : null, last: s.id === lastId }, () => openDetail(s));
      cell.position.set(p.x, p.y);
      cells.addChild(cell);
      if (s.end) {
        // root_chapter_end: img_end_line 362 x 22, 章：END above, the route below
        const e = new PIXI.Container();
        e.position.set(p.x, p.y + END_Y);
        e.addChild(imgAt('img_end_line', 0, -3.6, 362, 22));
        labelAt(e, t('adv_section_chart_txt_chapter_end_route'), 0, -27, { size: 28, color: '#ffffff', w: 330 });
        labelAt(e, trRoute(s.route), 0, 24, { size: 28, color: '#ffffff', w: 450 });
        cells.addChild(e);
      }
    }

    // the header (img_base_title_02, 296 down): title, 章END到達ルート and コンプ済み話数 over the chapter's playable sections
    const secs = [...playable.values()];
    const ends = secs.filter(s => s.end);
    const head = new PIXI.Container();
    head.position.set(FW / 2, 296);
    head.addChild(imgAt('img_base_title_02', 0, 0, wide ? 1160 : 1010, 184));
    head.addChild(imgAt('fill', 0, -10, wide ? 1100 : 956, 2, { tint: 0x888692 }));
    labelAt(head, this.chapterTitle(ch), 0, -50, { size: 40, color: '#eff4f6', w: wide ? 1060 : 920 });
    // each count with a crown once it is full (ic_complete)
    const row = (title, n, max, y) => {
      labelAt(head, title, -449 + 180, y, { size: 32, color: '#b6adbc', w: 360, align: 'left', font: 'DB' });
      labelAt(head, `${n}/${max}`, -72 + 90, y, { size: 32, color: n === max && max ? '#34ffdb' : '#b6adbc', w: 180, align: 'left', font: 'DB' });
      if (max && n === max) head.addChild(imgAt('ic_complete', 120, y - 2, 42, 29));
    };
    row(t('adv_section_chart_txt_chapter_end'), ends.filter(cleared).length, ends.length, 22);
    row(t('adv_section_chart_txt_complete_num'), secs.filter(cleared).length, secs.length, 61);
    f.addChild(head);
    this.backButtons(f, () => this.show('story', ch.id));

    // ---- panning and zoom (mapControls)
    const xs = nodes.map(s => at(s).x), ys = nodes.map(s => at(s).y);
    const bounds = { x0: Math.min(...xs, 0) - CW / 2 - 300, x1: Math.max(...xs, 0) + CW / 2 + 300,
                     y0: Math.min(...ys, Y0) - CH / 2 - 240, y1: Math.max(...ys, Y0) + END_Y + 240 };
    const TOP = 400, VIEW_H = FH - TOP - 200;                 // the map's window under the header, above the back buttons
    const screen = this.mapControls(f, map, bounds, { top: TOP, viewH: VIEW_H, zoom: 1.15, start: (map, zoom) => {
      // open on the section last played, else the root (firstRootPosY: near the top)
      const focus = byId.get(lastId) || nodes.find(s => s.root) || nodes[0];
      if (focus) { const p = at(focus); map.x = FW / 2 - p.x * zoom; map.y = TOP + (byId.has(lastId) ? VIEW_H * 0.4 : CH / 2 * zoom + 32) - p.y * zoom; }
    } });
    screen.view = view;
    screen.chapter = ch;
    screen.map = map;
    screen.enter = () => clip('adv_section_select_ui_entry', { safe_area: f });
    return screen;
  }

  // a chart cell (adv_section_part_ui_01, _02 for an IF route): route and title above, the thumbnail (or its lock cover), the
  // anime tag, the チャート button where root_btn_reward sits, the Clear badge
  sectionCell(s, { playable, open, lock, last }, onTap) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    if (last) {
      const glow = new PIXI.Graphics();
      for (let k = 0; k < 4; k++) glow.lineStyle(14 - k * 3, 0xffdb8e, 0.22 + k * 0.16).drawRoundedRect(-268 + k * 2, -137 + k * 2, 536 - k * 4, 274 - k * 4, 22);
      face.addChild(glow);
    }
    face.addChild(imgAt(s.if ? 'img_section_base_02' : 'img_section_base_01', 0, 0, 525, 262));
    if (last) {
      const tag = new PIXI.Container();
      tag.position.set(196, -97);
      tag.addChild(imgAt('menu_home_chara_selecting', 0, 0, 120, 40));
      labelAt(tag, t('shell_prev_tag'), 0, -1, { size: 24, color: '#ffffff', w: 110 });
      face.addChild(tag);
    }
    if (this.isEvent(s.chapter)) {
      // event chapters have no IF routes: use the full dark header bar so long titles wrap and stay readable on the card
      labelAt(face, tr(clean(s.name)), 0, -91, { size: 30, color: '#ffffff', w: last ? 340 : 480, h: 74, min: 18, wrap: true });
    } else {
      const route = s.route === '本編' ? t('shell_main_route_full') : trRoute(s.route);
      labelAt(face, route, 0, -114, { size: 24, color: s.if ? '#beae86' : '#b8afbe', w: 370 });
      labelAt(face, s.chapter.id === 0 ? t('shell_prologue') : tr(clean(s.name)), 0, -79, { size: 32, color: '#ffffff', w: last ? 340 : 460, min: 22, ellipsis: true });
    }
    // img_thumbnail_mask (324 x 136 at -74, 30) and its cover
    const th = new PIXI.Container();
    th.position.set(-74, 30);
    const mask = fill(324, 136, 0xffffff);
    mask.position.set(-162, -68);
    th.addChild(mask);
    th.mask = mask;
    face.addChild(th);
    const covered = !playable || !open;
    if (!covered) {
      this.sectionPic(s).then(url => {
        if (v.destroyed || !url) return;
        const sp = PIXI.Sprite.from(url);
        const fit = () => { if (sp.destroyed) return; const k = Math.max(324 / sp.texture.width, 136 / sp.texture.height); sp.scale.set(k); sp.anchor.set(0.5); };
        if (sp.texture.valid) fit(); else sp.texture.once('update', fit);
        th.addChildAt(sp, 1);
      }).catch(() => {});
    } else {
      // adv_section_lock_cover_01: lock_base #3a383f; ??? (an unknown section) or the condition (ic_lock_01, 開放条件)
      const c = fill(324, 136, 0x3a383f);
      c.position.set(-162, -68);
      th.addChild(c);
      if (!playable) labelAt(th, t('shell_unrecorded'), 0, 0, { size: 32, color: '#bebebe', w: 270 });
      else if (lock?.unknown) labelAt(th, t('adv_section_chart_txt_unknown_section'), 0, 0, { size: 32, color: '#bebebe', w: 270 });
      else {
        th.addChild(imgAt('ic_lock_01', 0, -20, 54, 63));
        labelAt(th, lock?.texts?.[0] || t('adv_section_chart_txt_open_condition'), 0, 31, { size: 24, color: '#fff1ce', w: 292, h:58, wrap:true, min:16, ellipsis:true });
      }
    }
    face.addChild(imgAt('img_section_frame', -74, 30, 324, 136));
    if (!covered && s.scenes?.some(x => x.anime)) face.addChild(imgAt('ic_anim_tag', -74 - 131, 30 + 50, 50, 24));
    // root_btn_reward's button (btn_common_sub_01 130, ic_chart 74 x 36 #a89dbf, チャート 31.2 #4a4953): the scene list here
    const btn = new PIXI.Container();
    btn.position.set(175, 56);
    btn.addChild(imgAt('btn_common_sub_01', 3, 10, 130, 130, { tint: 0x000000, alpha: 0.31 }));
    const bf = new PIXI.Container();
    bf.addChild(imgAt('btn_common_sub_01', 0, 0, 130, 130));
    if (this.isEvent(s.chapter)) {
      const tri = new PIXI.Graphics().beginFill(0xa89dbf).drawPolygon([-14, -22, 22, 0, -14, 22]).endFill();
      tri.position.set(0, -23);
      bf.addChild(tri);
      labelAt(bf, t('shell_start'), 0, 22, { size: 31.2, color: '#4a4953', w: 156 });
    } else {
      bf.addChild(imgAt('ic_chart', 0, -25, 74, 36, { tint: 0xa89dbf }));
      labelAt(bf, t('adv_section_detail_btn_root_txt_title'), 0, 20, { size: 31.2, color: '#4a4953', w: 156 });
    }
    btn.addChild(bf);
    if (covered) btn.alpha = 0.5;
    face.addChild(btn);
    if (playable && this.progress.cleared[s.id]) {
      // Complete (every scene seen) in gold over the thumbnail's corner, as the client's section cells; else the Clear badge
      const seen = this.seenScenes(s);
      const nums = this.chart?.scripted?.[s.id] || s.scenes?.map(x => x.num) || [];
      if (nums.length && nums.every(n => seen.has(n))) completeMark(face, -170, -26);
      else {
        const b = new PIXI.Container();
        b.position.set(-196, -40);
        b.addChild(imgAt('img_adv_quest_label', 0, 0, 150, 40));
        labelAt(b, 'Clear', 0, -2, { size: 26, color: '#5b4f86', w: 140 });
        face.addChild(b);
      }
    }
    if (!playable) face.alpha = 0.75;
    button(v, onTap, { hit: new PIXI.Rectangle(-262, -131, 525, 262), press: face });
    return v;
  }

  // a locked section's or chapter's conditions (ShowSectionCondition / adv_condition_ui): what each asks for, 達成 / 未達成
  openCondition(s, { chapter = null } = {}) {
    const P = this.prog;
    const conds = chapter
      ? P.chapterConditions(chapter).map(c => ({ text: tr(c.text), met: P.chapterReached(c.after) }))
      : P.conditions(s).map(c => ({ text: tr(c.text), met: P.condMet(c) }));
    const sc = chapter && P.data.chapters[chapter.id]?.shortcut;
    if (sc) conds.push({ text: t('shell_obtain_key_quoted', tr(sc.name)), met: false, or: true });
    const rowH = 150;
    const h = 190 + 150 + conds.length * rowH + 200;
    const d = this.dialog(t('adv_condition__title'), { height: Math.min(1700, h) });
    labelAt(d.body, chapter ? this.chapterLabel(chapter) : this.sectionLabel(s), 0, 30, { size: 36, color: '#51505a', w: 760, font: 'B' });
    labelAt(d.body, t(chapter ? 'adv_condition__ex_Battle' : 'adv_condition__ex_Section'), 0, 90, { size: 30, color: '#6c6878', w: 760, font: 'DB' });
    d.body.addChild(imgAt('img_line_01', 0, 130, 790, 4));
    conds.forEach((c, i) => {
      const y = 150 + i * rowH;
      d.body.addChild(imgAt('menu_home_chara_base', 0, y + rowH / 2 - 6, 800, rowH - 16));
      labelAt(d.body, `${c.or ? t('shell_or_prefix') : ''}${c.text}`, -60, y + rowH / 2 - 6, { size: 30, color: '#51505a', w: 620, h: rowH - 30, align: 'left', font: 'DB', wrap: true });
      const tag = new PIXI.Container();
      tag.position.set(320, y + rowH / 2 - 6);
      tag.addChild(imgAt(c.met ? 'btn_common_m_01' : 'btn_common_m_02', 0, 0, 130, 56));
      labelAt(tag, t(c.met ? 'adv_condition__achieved' : 'adv_condition__not_achieved'), 0, -2, { size: 28, color: c.met ? '#ffffff' : '#8a84a0', w: 120 });
      d.body.addChild(tag);
    });
    const close = commonButton(t('gallery_bg_select_close'), () => this.closeDialog(d), { w: 400 });
    close.position.set(0, 150 + conds.length * rowH + 80);
    d.body.addChild(close);
    d.primary = () => this.closeDialog(d);
  }

  sectionCard(s, onTap, last = false) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    if (last) {
      // the section last opened: a soft violet glow round the card (the selecting colour of the client's cells)
      const glow = new PIXI.Graphics();
      for (let k = 0; k < 4; k++) glow.lineStyle(14 - k * 3, 0xffdb8e, 0.22 + k * 0.16).drawRoundedRect(-268 + k * 2, -137 + k * 2, 536 - k * 4, 274 - k * 4, 22);
      face.addChild(glow);
    }
    face.addChild(imgAt('img_section_base_01', 0, 0, 525, 262));
    if (last) {
      const tag = new PIXI.Container();
      tag.position.set(196, -97);
      tag.addChild(imgAt('menu_home_chara_selecting', 0, 0, 120, 40));
      labelAt(tag, t('shell_prev_tag'), 0, -1, { size: 24, color: '#ffffff', w: 110 });
      face.addChild(tag);
    }
    const route = s.route === '本編' ? t('shell_main_route_full') : trRoute(s.route.replace(/^本編：/, ''));
    labelAt(face, route, 0, -114, { size: 24, color: /IF/.test(s.route) ? '#ffb3d1' : '#b8afbe', w: 470 });
    labelAt(face, s.chapter.id === 0 ? t('shell_prologue') : tr(clean(s.name)), 0, -79, { size: 32, color: '#ffffff', w: last ? 340 : 470, min: 22, ellipsis: true });
    // the thumbnail (324 x 136 at -74, 30) and its frame
    const th = new PIXI.Container();
    th.position.set(-74, 30);
    const mask = fill(324, 136, 0xffffff);
    mask.position.set(-162, -68);
    th.addChild(mask);
    th.mask = mask;
    face.addChild(th);
    this.bgOf(s).then(name => {
      if (v.destroyed || !name) return;
      const sp = PIXI.Sprite.from(this.thumbUrl(name));
      const fit = () => { if (sp.destroyed) return; const k = Math.max(324 / sp.texture.width, 136 / sp.texture.height); sp.scale.set(k); sp.anchor.set(0.5); };
      if (sp.texture.valid) fit(); else sp.texture.once('update', fit);
      th.addChild(sp);
    }).catch(() => {});
    face.addChild(imgAt('img_section_frame', -74, 30, 324, 136));
    // scenes and clear state where the reward button sits (root_btn_reward: 175, 56 down)
    labelAt(face, `${s.scenes.length}`, 175, 10, { size: 64, color: '#ffffff', w: 150, font: 'B' });
    labelAt(face, t('shell_scene'), 175, 62, { size: 26, color: '#d8d0e0', w: 150, font: 'DB' });
    if (this.progress.cleared[s.id]) {
      const b = new PIXI.Container();
      b.position.set(-226 + 30, -28 - 12);
      b.addChild(imgAt('img_adv_quest_label', 0, 0, 150, 40));
      labelAt(b, 'Clear', 0, -2, { size: 26, color: '#ffffff', w: 140 });
      face.addChild(b);
    }
    button(v, onTap, { hit: new PIXI.Rectangle(-262, -131, 525, 262), press: face });
    return v;
  }

  // the section dialog (adv_section_detail_ui's content), for sections the index has no scenes for (the event chapters)
  async openSection(s) {
    const { lines } = await this.sectionFile(s);
    const starts = sceneStarts(lines);
    const matched = s.scenes.filter(sc => starts.has(sc.num));
    const unsplit = !matched.length;
    const scenes = unsplit ? s.scenes : matched;
    const d = this.dialog(this.isEvent(s.chapter) ? tr(clean(s.name)) : this.sectionLabel(s), { width: 907, height: 1180 });
    labelAt(d.body, t('adv_section_detail_synopsis'), 0, 30, { size: 36, color: '#51505a', w: 760 });
    d.body.addChild(imgAt('img_line_01', 0, 62, 790, 4));
    const syn = tr(clean(s.summary).replace(/\n/g, '') || (this.isEvent(s.chapter) ? clean(s.name) : ''));
    labelAt(d.body, syn, 0, 160, { size: 34, color: '#51505a', w: 760, h: 170, font: 'DB', wrap: true, valign: 'top', align: 'left' });
    labelAt(d.body, t('shell_start_from_scene'), 0, 290, { size: 36, color: '#51505a', w: 760 });
    d.body.addChild(imgAt('img_line_01', 0, 322, 790, 4));
    const list = new ScrollList({
      x: -400, y: 340, w: 780, h: 520, rowH: 96, count: scenes.length,
      build: i => {
        const sc = scenes[i];
        const row = new PIXI.Container();
        const face = new PIXI.Container();
        face.addChild(imgAt('btn_common_m_02', 390, 46, 760, 82));
        labelAt(face, String(sc.num), 70, 40, { size: 34, color: '#8a84a0', w: 80, font: 'B' });
        labelAt(face, tr(clean(sc.name)) || '—', 430, 40, { size: 34, color: '#51505a', w: 600, align: 'left', font: 'DB' });
        row.addChild(face);
        button(row, () => { this.closeDialogs(); this.startStory(s, starts.get(sc.num), { titleCard: true }); },
          { hit: new PIXI.Rectangle(10, 5, 760, 82), press: face });
        return row;
      },
    });
    d.body.addChild(list.view);
    d.list = list;
    const startBtn = commonButton(t('shell_from_beginning'), () => { this.closeDialogs(); this.startStory(s, null, { titleCard: true }); }, { kind: 'purple', w: 380 });
    startBtn.position.set(-200, 960);
    const close = commonButton(t('gallery_bg_select_close'), () => this.closeDialog(d), { w: 340 });
    close.position.set(200, 960);
    d.body.addChild(startBtn, close);
    d.onClose = () => list.destroy();
  }

  // ======================================================================================================================
  // FLOWCHART: a section's scenes (Stella.Scenes.ADVSectionChartMap: ScrollViewScenes, cells adv_scene_part_ui_01 / _02 for an
  // IF route), full screen as the later client shows it (フローチャート, bg_common_01, スタートへ / 現在地 / 開放可能シーン, 次に進む).
  //
  // From the client: a scene sits on Settings.SceneParam's grid, x = 320 pos_x, y = 240 pos_y down (AdventureScene pos_x /
  // pos_y, data/scene_chart.json); its cell is the hexagon img_thumbnail_mask (249 x 79 half-extents) with adv_sc_<id> in it,
  // img_chart_frame_01 / _02 over it, the title bottom left, Complete top left (root_ic_upper_left), root_section_end 210
  // below (img_end_line, END, the route), the wrap-up label 107 above (adv_section_wrap_up_cell: img_chart_challenge),
  // NEXT (adv_scene_next) at root_next, adv_current_location_cover (img_now_place_frame) on the scene picked.
  //
  // Not from the client: the routes between scenes come from the script (a line of one scene branching into another:
  // sceneEdges), since the server's next_scene_list is cached for one section only; the wrap-up label is the first line of
  // the choice that leads into the scene (the server's own label text is not cached); a scene is open once seen, once one
  // before it is seen, at the root, when the section is cleared, or with the story locks off; else it is ??? as in the client.
  async buildChart(s) {
    await this.chartReady;
    const { wide, narrow, x0, w } = getVis();
    const SX = 320, SY = 240, END_Y = 210;
    const view = new PIXI.Container();
    view.addChild(cover('/ui/bg_common_01.png'));
    const f = frame();
    view.addChild(f);
    const { lines } = await this.sectionFile(s);
    const starts = sceneStarts(lines);
    const edges = sceneEdges(lines);
    const seen = this.seenScenes(s);
    const pos = this.chart?.sections?.[s.id] || {};
    const matched = s.scenes.filter(sc => starts.has(sc.num));
    const unsplit = !matched.length;
    const scenes = unsplit ? s.scenes : matched;
    // scenes with no grid position (sections the master data does not list) go down one column in story order
    const nodes = scenes.map((sc, i) => {
      const p = pos[sc.id];
      return { sc, x: SX * (p ? p[0] : 0), y: SY * (p ? p[1] : i), root: p ? !!p[2] : i === 0, end: p ? !!p[3] : !!sc.end,
               ifRoute: p ? p[4] === 1 : /^IF/.test(sc.route || '') };
    });
    const byNum = new Map(nodes.map(n => [n.sc.num, n]));
    // the routes: the script's, else (a scene the script reaches from no other) the scene above it in its column, or the
    // nearest scene of the row above
    const links = [];
    for (const n of nodes) {
      const from = [...edges].filter(([, to]) => to.has(n.sc.num)).map(([a]) => byNum.get(a)).filter(Boolean);
      if (!from.length && !n.root) {
        const above = nodes.filter(o => o.y < n.y).sort((a, b) => (b.y - a.y) || (Math.abs(a.x - n.x) - Math.abs(b.x - n.x)));
        if (above[0]) from.push(above[0]);
      }
      for (const a of from) links.push([a, n, edges.get(a.sc.num)?.get(n.sc.num) || null]);
    }
    // an entry: the root, or a scene no other leads into (the master's root may be a scene the rebuild has no lines for:
    // 1001's プロローグ, the anime opening)
    for (const n of nodes) n.entry = n.root || !links.some(([, b]) => b === n);
    const P = this.prog;
    const open = n => unsplit || !P.storyLocks || n.entry || seen.has(n.sc.num) || !!this.progress.cleared[s.id]
      || links.some(([a, b]) => b === n && seen.has(a.sc.num));

    // the title bar and the section under it
    const bar = new PIXI.Container();
    bar.addChild(imgAt('img_base_title_01', FW / 2, 110, Math.max(1480, w + 40), 99));
    labelAt(bar, t('adv_section_chart_txt_title'), FW / 2, 110, { size: 44, color: '#ffffff', w: 600 });
    f.addChild(bar);
    // the section and its synopsis (あらすじ, as the old section detail had it) over the chart
    const done = nodes.filter(n => seen.has(n.sc.num)).length;
    const head = fill(w - 80, 340, 0xffffff, 0.55);
    head.position.set(x0 + 40, 172);
    f.addChild(head);
    labelAt(f, this.isEvent(s.chapter) ? tr(clean(s.name)) : this.sectionLabel(s), FW / 2, 210, { size: 36, color: '#51505a', w: 900, font: 'B', min: 22, ellipsis: true });
    labelAt(f, t('adv_section_detail_synopsis'), FW / 2, 262, { size: 30, color: '#6c6878', w: 760, font: 'DB' });
    f.addChild(imgAt('img_line_01', FW / 2, 290, 860, 4));
    const syn = tr(clean(s.summary).replace(/\n/g, '') || (this.isEvent(s.chapter) ? clean(s.name) : ''));
    labelAt(f, syn, FW / 2, 375, { size: 32, color: '#51505a', w: wide ? 1160 : 860, h: 150, font: 'DB', wrap: true, valign: 'top', align: 'left' });
    labelAt(f, `${t('adv_section_chart_txt_scene_clear')}  ${done}/${nodes.length}`, FW / 2, 482, { size: 28, color: '#6c6878', w: 600, font: 'DB' });

    const TOP = 520, PANEL = 380, VIEW_H = FH - TOP - PANEL;
    const map = new PIXI.Container();
    const lineG = new PIXI.Graphics(), cells = new PIXI.Container(), over = new PIXI.Container();
    map.addChild(lineG, cells, over);
    f.addChild(map);
    const clipMask = fill(w, VIEW_H, 0xffffff);
    clipMask.position.set(x0, TOP);
    f.addChild(clipMask);
    map.mask = clipMask;

    // route lines (as the section chart's): down from the parent, across in the gap above the child's row, down into it
    const W8 = 8, GREY = 0xdbe1ef, PASSED = 0x34ffdb;
    const seg = (x0, y0, x1, y1, c) => {
      lineG.beginFill(c);
      if (x0 === x1) lineG.drawRect(x0 - W8 / 2, Math.min(y0, y1) - W8 / 2, W8, Math.abs(y1 - y0) + W8);
      else lineG.drawRect(Math.min(x0, x1) - W8 / 2, y0 - W8 / 2, Math.abs(x1 - x0) + W8, W8);
      lineG.endFill();
    };
    for (const pass of [false, true]) {
      for (const [a, b] of links) {
        const passed = seen.has(a.sc.num) && seen.has(b.sc.num);
        if (passed !== pass) continue;
        const col = passed ? PASSED : GREY;
        if (a.x === b.x) seg(a.x, a.y, b.x, b.y, col);
        else { const ym = b.y - SY / 2; seg(a.x, a.y, a.x, ym, col); seg(a.x, ym, b.x, ym, col); seg(b.x, ym, b.x, b.y, col); }
      }
      for (const n of nodes) if (n.end && seen.has(n.sc.num) === pass) seg(n.x, n.y, n.x, n.y + END_Y, pass ? PASSED : GREY);
    }

    // the scene to go on with (NEXT): the autosave's scene in this section, else the first open scene not seen, else the root
    const auto = this.saves.auto;
    const autoScene = auto?.section === s.id ? lines.find(x => x.scenario_id === auto.line)?._src?.scene : null;
    const order = [...nodes].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const next = byNum.get(autoScene) || order.find(n => open(n) && !seen.has(n.sc.num)) || order.find(n => n.entry) || order[0];
    let picked = next;
    let screen = null;
    const nowFrame = imgAt('img_now_place_frame', 0, 0, 553, 218);
    over.addChild(nowFrame);
    const status = labelAt(f, '', FW / 2, FH - PANEL + 150, { size: 30, color: '#51505a', w: 940, font: 'DB' });
    const pick = (n, focus = false) => {
      picked = n;
      nowFrame.position.set(n.x - 553 / 2, n.y - 218 / 2);     // (imgAt's offset: the sprite's top left)
      status.set(`${n === next ? `${t('adv_section_chart_txt_next_icon')}  ` : ''}${open(n) ? tr(clean(n.sc.name)) || '—' : '???'}`);
      if (focus) screen?.focus(n.x, n.y);
    };
    const go = n => {
      if (!n || !open(n)) { this.toast(t('adv_section_chart_txt_lock')); return; }
      const id = starts.get(n.sc.num);
      this.startStory(s, !id || id === lines[0]?.scenario_id ? null : id, { titleCard: true });
    };

    for (const n of nodes) {
      const cell = this.sceneCell(s, n, { open: open(n), seen: seen.has(n.sc.num) }, () => (picked === n ? go(n) : pick(n)));
      cell.position.set(n.x, n.y);
      cells.addChild(cell);
      if (n.end) {
        const e = new PIXI.Container();
        e.position.set(n.x, n.y + END_Y);
        e.addChild(imgAt('img_end_line', 0, -2, 362, 22));
        labelAt(e, t('adv_section_chart_txt_scene_end'), 0, -27, { size: 28, color: '#51505a', w: 330, font: 'B' });
        labelAt(e, trRoute(n.sc.route || '本編'), 0, 27, { size: 28, color: '#51505a', w: 450, font: 'DB' });
        cells.addChild(e);
      }
    }
    // the wrap-up labels over the scenes a choice leads into
    const wrapped = new Set();
    for (const [, b, text] of links) {
      if (!text || wrapped.has(b)) continue;
      wrapped.add(b);
      const w = new PIXI.Container();
      w.position.set(b.x, b.y - 107);
      w.addChild(imgAt('img_chart_challenge', 0, 0, 593, 78));
      labelAt(w, tr(text), 0, -11, { size: 30, color: '#fffeed', w: 446 });
      over.addChild(w);
    }
    // NEXT (adv_scene_next) at the scene's left tip, bobbing
    let bob = null;
    if (next) {
      const nx = new PIXI.Container();
      nx.position.set(next.x - 262, next.y - 24);
      nx.addChild(imgAt('img_next_02', 1, 12, 151, 137, { alpha: 0.5 }));
      nx.addChild(imgAt('img_next_01', 0, 0, 143, 137));
      labelAt(nx, t('adv_section_chart_txt_next_icon'), 0, -82, { size: 32, color: '#ffffff', w: 140, font: 'B' });
      over.addChild(nx);
      const y0 = nx.y;
      bob = () => { nx.y = y0 + Math.sin(performance.now() / 380) * 6; };
      PIXI.Ticker.shared.add(bob);
    }

    // the panel: スタートへ, 現在地, 開放可能シーン; the scene picked; 次に進む
    const panel = new PIXI.Container();
    panel.position.set(0, FH - PANEL);
    const pb = fill(w, PANEL, 0xc9c4da, 0.9);
    pb.position.set(x0, 0);
    const pl = fill(w, 3, 0xffffff, 0.8);
    pl.position.set(x0, 0);
    panel.addChild(pb, pl);
    f.addChild(panel);
    f.addChild(status.view);
    const unseenOpen = () => order.filter(n => open(n) && !seen.has(n.sc.num));
    let cycle = -1;
    const sub = (text, x, fn) => {
      const b = new PIXI.Container();
      const face = new PIXI.Container();
      face.addChild(imgAt('btn_common_s_01', 0, 0, 300, 70));
      labelAt(face, text, 0, -2, { size: 30, color: '#4a4953', w: 280, font: 'DB' });
      b.addChild(face);
      b.position.set(x, FH - PANEL + 70);
      button(b, fn, { hit: new PIXI.Rectangle(-150, -35, 300, 70), press: face });
      f.addChild(b);
      return b;
    };
    const subDx = wide ? 380 : 330;
    sub(t('adv_section_chart_txt_to_start_btn'), FW / 2 - subDx, () => { const r = order.find(n => n.entry) || order[0]; if (r) pick(r, true); });
    sub(t('adv_section_chart_txt_location_btn'), FW / 2, () => { if (next) pick(next, true); });
    const openBtn = sub(t('adv_section_chart_txt_openable_scene'), FW / 2 + subDx, () => {
      const list = unseenOpen();
      if (!list.length) return;
      cycle = (cycle + 1) % list.length;
      pick(list[cycle], true);
    });
    if (!unseenOpen().length) openBtn.alpha = 0.5;
    const goBtn = commonButton(t('adv_section_chart_txt_go_next_btn'), () => go(picked), { kind: 'purple', w: 460 });
    goBtn.position.set(FW / 2, FH - PANEL + 250);
    f.addChild(goBtn);
    this.backButtons(f, () => this.show('sections', s.chapter));

    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const bounds = { x0: Math.min(...xs, 0) - 249 - 260, x1: Math.max(...xs, 0) + 249 + 200,
                     y0: Math.min(...ys, 0) - 80 - 180, y1: Math.max(...ys, 0) + END_Y + 160 };
    screen = this.mapControls(f, map, bounds, { top: TOP, viewH: VIEW_H, zoom: 0.9, start: (m, zoom) => {
      if (picked) { m.x = FW / 2 - picked.x * zoom; m.y = TOP + VIEW_H * 0.45 - picked.y * zoom; }
    } });
    if (picked) pick(picked);
    const leave = screen.leave;
    screen.leave = () => { leave(); if (bob) PIXI.Ticker.shared.remove(bob); };
    const keys = screen.keys;
    screen.keys = e => {
      if (e.key === 'Enter' || e.key === ' ') { go(picked); return true; }
      return keys(e);
    };
    screen.view = view;
    screen.section = s;
    screen.enter = () => clip('adv_section_select_ui_entry', { safe_area: f });
    return screen;
  }

  // a flowchart cell (adv_scene_part_ui_01, _02 for an IF route): the scene's thumbnail (else the section's first
  // background) in the hexagon, or ??? while it is not open
  sceneCell(s, n, { open, seen }, onTap) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    // img_thumbnail_mask: the hexagon (the prefab's points, y down)
    const hex = [-186, -79, 189, -79, 249, -20, 185, 79, -189, 79, -249, 21];
    const th = new PIXI.Container();
    const mask = new PIXI.Graphics().beginFill(0xffffff).drawPolygon(hex).endFill();
    th.addChild(mask);
    th.mask = mask;
    face.addChild(th);
    if (open) {
      const url = this.scenePic(n.sc.id);
      (url ? Promise.resolve(url) : this.bgOf(s).then(b => (b ? this.thumbUrl(b) : null)).catch(() => null)).then(u => {
        if (v.destroyed || !u) return;
        const sp = PIXI.Sprite.from(u);
        const fit = () => { if (sp.destroyed) return; const k = Math.max(400 / sp.texture.width, 160 / sp.texture.height); sp.scale.set(k); sp.anchor.set(0.5); };
        if (sp.texture.valid) fit(); else sp.texture.once('update', fit);
        th.addChildAt(sp, 1);
      });
      const shade=new PIXI.Graphics()
      for(let j=0;j<48;j++) shade.beginFill(0x150b24,.86*(j/47)**.84).drawRect(-250,-16+j*2,500,2).endFill()
      th.addChild(shade)
      labelAt(th,tr(clean(n.sc.name))||'—',0,48,{size:30,color:'#fff8eb',w:356,h:52,min:17,font:'DB',ellipsis:true})
    } else {
      // adv_unknown_cover_01: black, ???
      const c = fill(500, 200, 0x000000);
      c.position.set(-250, -100);
      th.addChild(c);
      labelAt(th, '???', 0, 0, { size: 32, color: '#ffffff', w: 270 });
    }
    face.addChild(imgAt(n.ifRoute ? 'img_chart_frame_02' : 'img_chart_frame_01', 0, 0, 497, 160));
    if (seen) completeMark(face, -150, -46);
    if (open && n.sc.anime) face.addChild(imgAt('ic_anim_tag', 190, -50, 50, 24));
    button(v, onTap, { hit: new PIXI.Polygon(hex), press: face });
    return v;
  }

  // ======================================================================================================================
  // HOME CHARACTER (menu_home_chara_ui, menu_home_chara_cell): actual game characters, all unlocked; selected one stands at the top
  async buildChara() {
    const { wide, x0, w, stageW } = getVis();
    const view = new PIXI.Container();
    view.addChild(cover('/ui/bg_common_01.png'));
    const f = frame();
    view.addChild(f);
    const bar = new PIXI.Container();
    bar.addChild(imgAt('img_base_title_01', FW / 2, 110, Math.max(1480, w + 40), 99));
    labelAt(bar, t('menu_home_character_title'), FW / 2, 110, { size: 44, color: '#ffffff', w: 600 });
    f.addChild(bar);

    // the preview, above the list, over the home background it will stand on
    const prevHolder = new PIXI.Container();
    const PREV = new PIXI.Rectangle(x0, PREVIEW_TOP, w, PREVIEW_H);
    // a sprite mask (a filter pass): a Graphics mask (scissor / stencil) does not clip the Live2D model, which draws with its
    // own GL state, so the character showed through the whole list below
    const prevMask = new PIXI.Sprite(PIXI.Texture.WHITE);
    prevMask.position.set(PREV.x, PREV.y);
    prevMask.width = PREV.width;
    prevMask.height = PREV.height;
    prevHolder.addChild(prevMask);
    prevHolder.mask = prevMask;
    const prevBg = new PIXI.Container();
    prevHolder.addChild(prevBg);
    const showBg = (id=settings.homeBg) => {
      const s = PIXI.Sprite.from(`/bg/${this.homeBgName(id)}.png`);
      // the home background as the home screen frames it (cover), seen through the preview's window
      const fit = () => {
        if (s.destroyed) return;
        const k = Math.max(stageW / s.texture.width, H / s.texture.height) / K;
        s.scale.set(k);
        s.position.set(x0 + (w - s.texture.width * k) / 2, (FH - s.texture.height * k) / 2);
      };
      if (s.texture.valid) fit(); else s.texture.once('update', fit);
      for (const c of prevBg.removeChildren()) c.destroy();
      const dim = fill(w, PREVIEW_H, 0x000000, 0.15);
      dim.position.set(PREV.x, PREV.y);
      prevBg.addChild(s, dim);
    };
    showBg();
    f.addChild(prevHolder);
    // 背景選択 (gallery_bg_select_title): the home background, as the client's home-character screen offers it
    const bgBtn = commonButton(t('gallery_bg_select_title'), () => this.openBgSelect(previewBg), { kind: 'purple', w: 300, h: 80, size: 38 });
    bgBtn.position.set(x0 + w - 200, PREVIEW_TOP + PREVIEW_H - 55);
    f.addChild(bgBtn);

    const list = CHARACTERS;
    const ROW = 234;
    let current = settings.homeChara;
    let previewId = current;
    const stateTag=new PIXI.Container()
    stateTag.position.set(x0+252,PREVIEW_TOP+PREVIEW_H-57)
    f.addChild(stateTag)
    let draftBg=null
    const apply=commonButton(localLabel('Применить','Apply','適用','Aplicar','Appliquer','Aplicar','Áp dụng'),()=>{
      if(draftBg==null)return
      settings.homeBg=draftBg;saveSettings();draftBg=null;apply.visible=false
    },{kind:'purple',w:220,h:80,size:31})
    apply.position.set(bgBtn.x, bgBtn.y-94);apply.visible=false;f.addChild(apply)
    const previewBg=id=>{draftBg=id;showBg(id);apply.visible=id!==settings.homeBg}
    let previewModels = [];
    const screen = { view };

    // A tap on a row (or 設定する) shows that look and it says one of its touch lines as it comes on (Home2.Voice Touch;
    // a pair card's line in turn, each part by its speaker)
    const setPreview = async (id, react = false, voice = false) => {
      previewId = id;
      stateTag.removeChildren().forEach(c=>c.destroy({children:true}))
      crystal(stateTag,436,72,current===id?t('menu_home_character_setting'):localLabel('Предпросмотр','Preview','プレビュー','Vista previa','Aperçu','Visualizar','Xem trước'),32,current===id)
      if (voice) this.stopHomeVoice();
      const chara = getCharacter(id);
      const models = await this.homeModels(chara);
      // (a model still loading when the screen is left must not be put back in it: it may be the next screen's)
      if (view.destroyed || screen.left || previewId !== id) return;
      const keep = new Set(models.map(x => x.m));
      for (const old of previewModels) {
        if (keep.has(old.m)) continue;
        if (old.m.animator) old.m.animator.override = null;
        if (old.m.parent === prevHolder) prevHolder.removeChild(old.m);
      }
      previewModels = models;
      screen.prevModel = models[0]?.m || null;
      screen.prevModel2 = models[1]?.m || null;
      for (const x of models) {
        this.placePreviewModel(x.m, x.id, x.slot);
        if (x.m.parent !== prevHolder) prevHolder.addChild(x.m);
        if (react) x.m.animator?.play('AC_' + x.id + '_' + (chara.tapMotions?.[0] || 'act_egao'));
        else x.m.animator?.idle();
      }
      const list = voice && this.homeVoices?.models?.[id]?.touch;
      if (list?.length && models.length) {
        let x;
        do x = list[Math.floor(Math.random() * list.length)]; while (list.length > 1 && x === screen.lastVoice);
        screen.lastVoice = x;
        this.homeLine(models, chara, x, null, screen, false);
      }
    };

    const faces = await this.modelFaces;
    await setPreview(current, false);

    const look = e => {
      if (this.screen !== 'chara' || this.dialogs.length) return;
      const p = f.toLocal(e.data.global);
      for (const x of previewModels) {
        if (x.m.destroyed || !x.m.animator) continue;
        const dx = Math.max(-1, Math.min(1, (p.x - FW / 2 - pairDx(x.slot) * PREVIEW_K) / 320));
        const dy = Math.max(-1, Math.min(1, (p.y - 480) / 320));
        x.m.animator.override = {
          add: {
            ParamEyeBallX: dx,
            ParamEyeBallY: -dy,
            ParamAngleX: dx * 14,
            ParamAngleY: -dy * 10,
          },
        };
      }
    };
    this.app.stage.on('pointermove', look);

    const LIST_Y = PREVIEW_TOP + PREVIEW_H + 10;
    const scroll = new ScrollList({
      x: x0 + (w - 1040) / 2 - 10, y: LIST_Y, w: 1040, h: FH - LIST_Y - 220, rowH: ROW, count: list.length, pad: 10,
      build: i => this.charaCell(list[i], () => current, id => {
        current = settings.homeChara = id;
        saveSettings();
        setPreview(id, true, true);
        scroll.refresh();
        this.toast(t('menu_home_character_set_msg', this.charaTitle(list[i])));
      }, id => {
        setPreview(id, false, true);
      }, faces),
    });
    f.addChild(scroll.view);
    scroll.reveal(Math.max(0, list.findIndex(c => c.id === current)));
    this.backButtons(f, () => this.show('home'), false);
    screen.list = scroll;
    screen.leave = () => {
      screen.left = true;
      this.stopHomeVoice();
      this.app.stage.off('pointermove', look);
      scroll.destroy();
      for (const x of previewModels) if (x.m.animator) x.m.animator.override = null;
    };
    screen.enter = () => clip('menu_home_chara_ui_entry', { safe_area: f });
    return screen;
  }

  charaCell(c, current, onSet, onPreview, faces = {}) {
    const v = new PIXI.Container();
    const base = imgAt('menu_home_chara_base', 520, 112, 1018, 224);
    v.addChild(base);
    v.addChild(imgAt('img_line_01', 520 + 119, 87, 734, 4));
    // root_ic (180 x 180): the look / character monogram badge
    const ic = new PIXI.Container();
    ic.position.set(520 - 389, 114);
    ic.addChild(imgAt('img_adv_quest_base_01', 0, 0, 170, 175));
    const face = faces[c.id] || (c.card ? `${c.card}a` : null);   // a pair card: its own picture
    if (face) {
      // the look's card face (model_faces.json) in the diamond
      ic.addChild(faceDiamond(`/gallery/thumb/${face}.jpg`, 66));
    } else {
      // no card drawn with this look (2 of 126): its monogram
      const badge = new PIXI.Graphics();
      badge.beginFill(c.color || 0x7c6ff0, 0.88);
      badge.drawPolygon([0, -56, 56, 0, 0, 56, -56, 0]);
      badge.endFill();
      ic.addChild(badge);
      const monogram = getLang() === 'ja' ? (c.initial || c.name[0]) : (trSpeaker(c.name)[0] || c.initial || '');
      labelAt(ic, monogram, 0, -2, { size: 54, color: '#ffffff', font: 'B' });
    }
    v.addChild(ic);
    labelAt(v, this.charaTitle(c), 520 + 95, 112 - 66 + 4, { size: 42, min: 18, ellipsis: true, color: '#51505a', w: 690, align: 'left', spacing: 1 });
    labelAt(v, tr(c.quote) || t('shell_tap_preview'), 520 - 59 + 40, 112 + 0, { size: 28, color: '#8a8794', w: 460, align: 'left', font: 'DB' });
    // the row (outside the button) previews the look, ignoring drags that scroll the list
    const attachPreviewTap = target => {
      let down = null;
      target.interactive = true;
      target.on('pointerdown', e => {
        if (e.data.button === 2) return;
        down = { x: e.data.global.x, y: e.data.global.y };
      });
      target.on('pointermove', e => {
        if (down && Math.hypot(e.data.global.x - down.x, e.data.global.y - down.y) > 12) down = null;
      });
      target.on('pointerupoutside', () => { down = null; });
      target.on('pointercancel', () => { down = null; });
      target.on('pointerup', e => {
        if (!down) return;
        down = null;
        e.stopPropagation();
        onPreview(c.id);
      });
      target.on('pointertap', e => e.stopPropagation());
    };
    attachPreviewTap(base);
    attachPreviewTap(ic);
    const on = current() === c.id;
    if (on) {
      v.addChild(imgAt('menu_home_chara_selecting', 520 + 314, 112 + 36, 354, 83));
      labelAt(v, t('menu_home_character_setting'), 520 + 314, 112 + 36, { size: 44, color: '#ffffff', w: 256, spacing: 1 });
    } else {
      const b = commonButton(t('menu_home_character_set'), () => onSet(c.id), { kind: 'purple', w: 300, h: 83, size: 44 });
      b.position.set(520 + 314, 112 + 46);
      v.addChild(b);
    }
    return v;
  }

  // 背景選択: the home backgrounds (home_bgs.json), three to a row; a tap sets one
  openBgSelect(onSet) {
    const d = this.dialog(t('gallery_bg_select_title'), { width: 1000, height: 1640 });
    const COLS = 3, CW = 300, CH = 400, bgs = this.homeBgs;
    const list = new ScrollList({
      x: -470, y: 10, w: 920, h: 1220, rowH: CH + 20, count: Math.ceil(bgs.length / COLS),
      build: r => {
        const row = new PIXI.Container();
        for (let c = 0; c < COLS; c++) {
          const b = bgs[r * COLS + c];
          if (!b) continue;
          const cell = new PIXI.Container();
          cell.position.set(10 + c * (CW + 10) + CW / 2, CH / 2 + 10);
          const face = new PIXI.Container();
          cell.addChild(face);
          const th = new PIXI.Container();
          const mask = fill(CW, CH, 0xffffff);
          mask.position.set(-CW / 2, -CH / 2);
          th.addChild(mask);
          th.mask = mask;
          const sp = PIXI.Sprite.from(this.thumbUrl(b.bg));
          const fit = () => { if (!sp.destroyed) { sp.anchor.set(0.5); sp.scale.set(Math.max(CW / sp.texture.width, CH / sp.texture.height)); } };
          if (sp.texture.valid) fit(); else sp.texture.once('update', fit);
          th.addChild(sp);
          face.addChild(th);
          face.addChild(imgAt('img_section_frame', 0, 0, CW + 8, CH + 8));
          if (b.id === settings.homeBg) {
            face.addChild(imgAt('menu_home_chara_selecting', 0, CH / 2 - 40, 220, 62));
            labelAt(face, t('menu_home_character_setting'), 0, CH / 2 - 40, { size: 34, color: '#ffffff', w: 200 });
          }
          button(cell, () => {
            this.closeDialog(d)
            onSet?.(b.id)
          }, { hit: new PIXI.Rectangle(-CW / 2, -CH / 2, CW, CH), press: face });
          row.addChild(cell);
        }
        return row;
      },
    });
    d.body.addChild(list.view);
    d.list = list;
    const close = commonButton(t('gallery_bg_select_close'), () => this.closeDialog(d), { w: 546 });
    close.position.set(0, 1310);
    d.body.addChild(close);
    d.onClose = () => list.destroy();
  }

  // ======================================================================================================================
  // GALLERY (gallery_title_label): character cards by character (gallery_tab_character) and 記憶結晶 (gallery_tab_support),
  // from the client's bundles (extract_gallery.py: data/gallery.json, gallery/card|memory|thumb). Not the client's gallery
  // screen: the groups in a list on the left, the cards as a grid of thumbnails, a tap opens the picture.
  async buildGallery() {
    const { wide, narrow, x0, w } = getVis();
    this.galleryData ??= await fetch('/data/gallery.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
    this.cardVoices ??= await fetch('/data/card_voices.json').then(r => (r.ok ? r.json() : null)).catch(() => null) || {};
    // Older or incomplete indexes can have only one tab, or cards without artwork.
    const array = value => Array.isArray(value) ? value : [];
    const usable = item => item?.id != null && (item.rarity == null ||
      (Number.isInteger(Number(item.rarity)) && item.rarity >= 0 && item.rarity <= 3));
    const data = {
      characters: array(this.galleryData?.characters).filter(g => typeof g?.name === 'string')
        .map(g => ({ ...g, cards: array(g.cards).filter(c => usable(c) &&
          Array.isArray(c.variants) && c.variants.length && c.variants.every(v => typeof v === 'string')) }))
        .filter(g => g.cards.length),
      memory: array(this.galleryData?.memory).filter(usable),
    };
    // Sprite.from caches by URL. During navigation the incoming and outgoing grids
    // can share thumbnails until the outgoing rows have been disposed.
    const thumbUsers = this.galleryThumbUsers ??= new WeakMap();
    const view = new PIXI.Container();
    view.addChild(cover('/ui/bg_common_01.png'));
    const f = frame();
    view.addChild(f);
    const bar = new PIXI.Container();
    bar.addChild(imgAt('img_base_title_01', FW / 2, 110, Math.max(1480, w + 40), 99));
    labelAt(bar, t('gallery_title_label'), FW / 2, 110, { size: 44, color: '#ffffff', w: 600 });
    f.addChild(bar);
    const screen = { view };
    // groups: each character, then 未公開カード (all unreleased cards together), then 記憶結晶
    const unreleased = data.characters.flatMap(g => g.cards.filter(c => c.unreleased).map(c => ({ ...c, kind: 'card' })));
    const charGroups = [
      ...data.characters.map(g => ({ name: trSpeaker(g.name), items: g.cards.map(c => ({ ...c, kind: 'card' })),
        icon: g.cards[0] ? `/gallery/thumb/${g.cards[0].id}${g.cards[0].variants[0]}.jpg?icon` : null })),
      ...(unreleased.length ? [{ name: t('shell_gallery_unreleased'), items: unreleased,
        icon: `/gallery/thumb/${unreleased[0].id}${unreleased[0].variants[0]}.jpg?icon` }] : []),
    ];
    const memoryItems = data.memory.map(m => ({ ...m, kind: 'memory', variants: [''] }));
    const allCardItems = data.characters.flatMap(g => g.cards.map(c => ({ ...c, kind: 'card' })));
    const allPictures = [...allCardItems, ...memoryItems];
    const bgmTracks = this.bgmList || [];
    if (!charGroups.length && !memoryItems.length && !bgmTracks.length) {
      labelAt(f, t('shell_no_gallery_data'), FW / 2, FH / 2, { size: 36, color: '#51505a', w: 1100, font: 'DB' });
      this.backButtons(f, () => this.show('home'), false);
      return screen;
    }

    let tab = this.galleryTab || 'cards';
    if (tab === 'cards' && !charGroups.length) tab = memoryItems.length ? 'memory' : 'bgm';
    let sel = Math.min(this.galleryGroup ?? 0, Math.max(0, charGroups.length - 1));
    let rare = 0;
    this.favs ??= new Set(array(settings.favPictures));

    const TAB_Y = 212;
    const TOP = 278, BOTTOM = FH - 210;
    const LX = x0 + 40, LW = wide ? 370 : narrow ? 300 : 330, LROW = 96;
    const GX_CARDS = LX + LW + (wide ? 48 : narrow ? 28 : 42);
    const GW_CARDS = x0 + w - (wide ? 46 : narrow ? 36 : 46) - GX_CARDS - 26;
    const GX_FULL = x0 + 44, GW_FULL = w - 88 - 26;

    const tabs = [
      { id: 'cards', label: localLabel('Карты', 'Cards', 'カード', 'Cartas','Cartes','Cartas','Thẻ bài') },
      { id: 'memory', label: localLabel('Кристаллы', 'Crystals', '記憶結晶', 'Cristales','Cristaux','Cristais','Tinh thể') },
      { id: 'favs', label: localLabel('Избранное', 'Favorites', 'お気に入り', 'Favoritas','Favoris','Favoritos','Yêu thích') },
      { id: 'bgm', label: '♫ ' + localLabel('Музыка', 'Music', 'BGM', 'Música','Musique','Música','Nhạc') },
    ];
    const tabBar = new PIXI.Container();
    f.addChild(tabBar);
    const drawTabs = () => {
      tabBar.removeChildren().forEach(c => c.destroy({ children: true }));
      const pad = 40, gap = 16;
      const tw = (w - pad * 2 - gap * (tabs.length - 1)) / tabs.length;
      tabs.forEach((tb, idx) => {
        const active = tab === tb.id;
        const slot = new PIXI.Container();
        const face = new PIXI.Container();
        face.addChild(imgAt(active ? 'btn_common_m_01' : 'btn_common_m_02', 0, 0, tw, 82));
        labelAt(face, tb.label, 0, -2, { size: 32, color: active ? '#ffffff' : '#51505a', w: tw - 44, font: 'DB', min: 18, ellipsis: true });
        slot.position.set(x0 + pad + tw / 2 + idx * (tw + gap), TAB_Y);
        slot.addChild(face);
        button(slot, () => {
          if (tab !== tb.id) {
            tab = this.galleryTab = tb.id;
            rare = 0;
            drawTabs();
            showGrid();
          }
        }, { hit: new PIXI.Rectangle(-tw / 2, -41, tw, 82), press: face });
        tabBar.addChild(slot);
      });
    };

    let grid = null;
    const names = new ScrollList({
      x: LX, y: TOP, w: LW, h: BOTTOM - TOP, rowH: LROW, count: charGroups.length,
      build: i => {
        const g = charGroups[i];
        const row = new PIXI.Container();
        const face = new PIXI.Container();
        face.addChild(imgAt(i === sel ? 'btn_common_m_01' : 'btn_common_m_02', LW / 2, LROW / 2, LW - 10, LROW - 14));
        if (g.icon) {
          const ic = faceDiamond(g.icon, 34);
          ic.position.set(48, LROW / 2);
          face.addChild(ic);
        }
        labelAt(face, g.name, LW / 2 + 18, LROW / 2 - 4, { size: 30, color: i === sel ? '#ffffff' : '#51505a', w: LW - 160, font: 'DB' });
        labelAt(face, String(g.items.length), LW - 45, LROW / 2 - 4, { size: 26, color: i === sel ? '#f0e0ff' : '#8a8794', w: 60, font: 'B' });
        row.addChild(face);
        button(row, () => { if (i !== sel) { sel = this.galleryGroup = i; names.refresh(); showGrid(); } },
          { hit: new PIXI.Rectangle(5, 7, LW - 10, LROW - 14), press: face });
        return row;
      },
    });
    f.addChild(names.view);
    const holder = new PIXI.Container();
    f.addChild(holder);
    const wheelList = {
      wheel: (dy, e) => {
        let onNames = false;
        if (names.view.visible && e && names.view.hitArea) {
          const p = new PIXI.Point();
          this.app.renderer.plugins.interaction.mapPositionToPoint(p, e.clientX, e.clientY);
          const l = names.view.toLocal(p);
          onNames = names.view.hitArea.contains(l.x, l.y);
        }
        (onNames ? names : grid)?.wheel(dy);
      },
    };
    let bgmHdr = null;
    const filters = new PIXI.Container();
    holder.addChild(filters);
    this.refreshFavGrid = () => { if (!filters.destroyed) showGrid(); };
    const formatBgm = id => id.replace(/^bgm_/, '').replace(/_/g, ' ');
    const showGrid = () => {
      grid?.destroy();
      bgmHdr?.destroy({ children: true });
      bgmHdr = null;
      filters.removeChildren().forEach(c => c.destroy({ children: true }));
      const isCards = tab === 'cards';
      names.view.visible = isCards;
      const GX = isCards ? GX_CARDS : GX_FULL;
      const GW = isCards ? GW_CARDS : GW_FULL;
      filters.position.set(GX, TOP);
      filters.visible = tab !== 'bgm';

      if (tab === 'bgm') {
        const tracks = bgmTracks;
        bgmHdr = new PIXI.Container();
        bgmHdr.position.set(GX, TOP);
        const deck = facet(GW - 8, 215);
        deck.position.set(GW / 2, 112);
        bgmHdr.addChild(deck);
        const art = PIXI.Sprite.from(this.thumbUrl(this.homeBgName()));
        art.position.set(22, 23);
        art.width = art.height = 176;
        bgmHdr.addChild(art);
        const curLbl = labelAt(bgmHdr, t('shell_bgm_playing', formatBgm(this.stage.bgmName || settings.homeBgm)), (GW + 190) / 2, 63, {
          size: 34, color: '#fcf6ff', w: GW - 256, h: 82, font: 'DB', min: 17, wrap: true,
        });
        const rst = commonButton(t('shell_bgm_stop'), () => {
          this.stage.playBgm(settings.homeBgm);
          curLbl.set(t('shell_bgm_playing', formatBgm(settings.homeBgm)));
          grid?.refresh();
        }, { w: 230, h: 64, size: 22 });
        rst.position.set((GW + 190) / 2, 151);
        bgmHdr.addChild(rst);
        holder.addChild(bgmHdr);
        grid = new ScrollList({
          x: GX, y: TOP + 238, w: GW, h: BOTTOM - TOP - 238, rowH: 88, count: tracks.length,
          build: idx => {
            const trk = tracks[idx];
            const active = this.stage.bgmName === trk;
            const row = new PIXI.Container();
            const face = new PIXI.Container();
            face.addChild(imgAt(active ? 'btn_common_m_01' : 'btn_common_m_02', GW / 2 - 10, 42, GW - 24, 76));
            labelAt(face, `${active ? '▶  ' : ''}${formatBgm(trk)}`, GW / 2 - 10, 40, {
              size: 30, color: active ? '#ffffff' : '#51505a', w: GW - 80, align: 'left', font: 'DB', ellipsis: true,
            });
            row.addChild(face);
            button(row, () => {
              this.stage.playBgm(trk);
              curLbl.set(t('shell_bgm_playing', formatBgm(trk)));
              grid.refresh();
            }, { hit: new PIXI.Rectangle(0, 4, GW - 24, 76), press: face });
            return row;
          },
        });
        holder.addChild(grid.view);
        screen.list = wheelList;
        this.wheelTarget = wheelList;
        return;
      }

      const sourceItems = tab === 'cards'
        ? (charGroups[sel]?.items || [])
        : tab === 'memory'
          ? memoryItems
          : allPictures.filter(it => this.favs.has(it.kind + it.id));

      const pills = [
        { r: 0, label: localLabel('Все', 'All', 'すべて', 'Todas','Tout','Todos','Tất cả') },
        { r: 1, label: '★' },
        { r: 2, label: '★★' },
        { r: 3, label: '★★★' },
      ];
      const pGap = 14;
      const pw = (GW - pGap * (pills.length - 1)) / pills.length;
      pills.forEach((p, idx) => {
        const active = rare === p.r;
        const slot = new PIXI.Container();
        const face = new PIXI.Container();
        face.addChild(imgAt(active ? 'btn_common_m_01' : 'btn_common_m_02', 0, 0, pw, 72));
        labelAt(face, p.label, 0, -2, { size: p.r ? 26 : 28, color: active ? '#ffffff' : '#51505a', w: pw - 30, font: 'DB', min: 16 });
        slot.position.set(pw / 2 + idx * (pw + pGap), 38);
        slot.addChild(face);
        button(slot, () => { if (rare !== p.r) { rare = p.r; showGrid(); } },
          { hit: new PIXI.Rectangle(-pw / 2, -36, pw, 72), press: face });
        filters.addChild(slot);
      });

      const items = sourceItems.filter(it => !rare || it.rarity === rare);
      if (!items.length) {
        const emptyMsg = tab === 'favs' && !sourceItems.length
          ? localLabel('Пока нет избранных карт (нажмите ♡ при просмотре)', 'No favorites yet (tap ♡ when viewing a card)', 'お気に入りはまだありません', 'Aún no hay favoritas (pulsa ♡ al ver una carta)','Aucun favori pour l\'instant (appuie sur ♡ en voyant une carte)','Nenhum favorito ainda (toque em ♡ ao visualizar uma carta)','Chưa có thẻ yêu thích (chạm ♡ khi xem thẻ)')
          : localLabel('Нет совпадений', 'No matches', '該当なし', 'Sin resultados','Aucun résultat','Nenhum resultado','Không có kết quả');
        labelAt(filters, emptyMsg, GW / 2, 220, { size: 32, color: '#605373', w: GW - 40, wrap: true });
      }
      const COLS = isCards ? 3 : (wide ? 5 : narrow ? 3 : 4);
      const CELL = Math.floor(GW / COLS), ROWH = CELL + 18;
      grid = new ScrollList({
        x: GX, y: TOP + 90, w: GW, h: BOTTOM - TOP - 90, rowH: ROWH, count: Math.ceil(items.length / COLS),
        build: r => {
          const row = new PIXI.Container();
          const rowThumbs = [];
          for (let c = 0; c < COLS; c++) {
            const k = r * COLS + c, it = items[k];
            if (!it) continue;
            const cell = this.galleryCell(it, CELL, () => this.openPicture(items, k), sp => {
              const texture = sp.texture;
              thumbUsers.set(texture, (thumbUsers.get(texture) || 0) + 1);
              rowThumbs.push(texture);
            });
            cell.position.set(c * CELL + CELL / 2, CELL / 2 + 6);
            row.addChild(cell);
          }
          const destroy = row.destroy.bind(row);
          row.destroy = opts => {
            if (row.destroyed) return;
            for (const texture of rowThumbs) {
              const remaining = thumbUsers.get(texture) - 1;
              if (remaining > 0) thumbUsers.set(texture, remaining);
              else {
                thumbUsers.delete(texture);
                if (!texture.destroyed) texture.destroy(true);
              }
            }
            destroy({ ...(opts || {}), children: true, texture: false, baseTexture: false });
          };
          return row;
        },
      });
      holder.addChild(grid.view);
      screen.list = wheelList;
      this.wheelTarget = wheelList;
    };
    drawTabs();
    showGrid();
    names.reveal(sel);
    this.backButtons(f, () => this.show('home'), false);
    screen.leave = () => { names.destroy(); grid?.destroy(); bgmHdr?.destroy({ children: true }); };
    screen.enter = () => clip('menu_home_chara_ui_entry', { safe_area: f });
    return screen;
  }

  galleryCell(it, size, onTap, onThumb = null) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    const s = size - 24;
    face.addChild(imgAt('img_base_common_01', 0, 0, s + 8, s + 8, { tint: 0x2a2633 }));
    const sp = PIXI.Sprite.from(`/gallery/thumb/${it.kind === 'memory' ? 'm' + it.id : it.id + it.variants[0]}.jpg`);
    sp.anchor.set(0.5);
    sp.width = sp.height = s;
    onThumb?.(sp);
    face.addChild(sp);
    face.addChild(imgAt('img_section_frame', 0, 0, s + 8, s + 8));
    if (it.unreleased) {
      const badgeText = t('shell_gallery_unreleased_badge');
      const bw = Math.min(s - 16, badgeText.length > 5 ? 132 : 86), bh = 30;
      const badge = new PIXI.Graphics()
        .lineStyle(2, 0xf6dc8a, 0.92)
        .beginFill(0x2a1838, 0.90)
        .drawRoundedRect(-s / 2 + 8, -s / 2 + 8, bw, bh, 8)
        .endFill();
      face.addChild(badge);
      labelAt(face, badgeText, -s / 2 + 8 + bw / 2, -s / 2 + 8 + bh / 2 - 1, { size: 18, color: '#ffe9a8', w: bw - 10, font: 'B' });
      labelAt(face, badgeText, 0, s / 2 + 26, { size: 22, color: '#f6dc8a', w: s, font: 'DB' });
    } else if (it.rarity) {
      const bw = Math.min(s * 0.64, 146), bh = 36;
      const starPill = facet(bw, bh, false);
      starPill.position.set(0, s / 2 - 4);
      face.addChild(starPill);
      labelAt(face, '★'.repeat(it.rarity), 0, s / 2 - 5, { size: 22, color: '#ffffff', w: bw - 16, font: 'B' });
    }
    button(v, onTap, { hit: new PIXI.Rectangle(-s / 2, -s / 2, s, s), press: face });
    return v;
  }

  // One picture over the whole window (not just the game frame): a click hides or shows the UI around it, a right click,
  // Esc or 閉じる closes; ◀ ▶ (and ← →, the wheel) step through the group; 覚醒 / 通常 (and ↑ ↓) switch a card's two
  // pictures (cardlarge a / b); ボイス (and V) shows the card's voices beside it. Drawn in the page (picview in style.css), registered as a dialog so keys and the story's
  // input stay with the shell.
  openPicture(items, index) {
    const d = { view: new PIXI.Container() };
    const el = document.createElement('div');
    el.id = 'picview';
    el.innerHTML = '<img alt=""><div class="pv-ui"><div class="pv-title"></div><button class="pv-prev" title="←">◀</button>'
      + '<button class="pv-next" title="→">▶</button><div class="pv-bar"><button class="pv-awake"></button>'
      + `<button class="pv-voice" title="V">${t('menu_option_sound_voice')}</button>`
      + `<button class="pv-close">${t('gallery_bg_select_close')}</button></div><div class="pv-count"></div>`
      + '<div class="pv-voices"></div></div>';
    document.body.appendChild(el);
    const $ = q => el.querySelector(q);
    const imgEl = $('img');
    const fav=document.createElement('button')
    fav.className='pv-fav';fav.title=localLabel('Избранное','Favorites','お気に入り','Favoritas','Favoris','Favoritos','Yêu thích')
    $('.pv-bar').prepend(fav)
    this.favs??=new Set(settings.favPictures||[])
    const mark=()=>{const it=items[k];fav.textContent=this.favs.has(it.kind+it.id)?'♥':'♡'}
    fav.onclick=e=>{e.stopPropagation();const it=items[k],key=it.kind+it.id
      if(this.favs.has(key))this.favs.delete(key);else this.favs.add(key)
      settings.favPictures=[...this.favs];saveSettings();mark()
    }
    let k = index, variant = 0;
    // The card's voices (extract_card_voices.py: data/card_voices.json): the client's card-screen list (BattleCardVoice:
    // LVアップ, 進化, ボード開放, ホーム, 待機, スペシャル技, 限界突破, ...) and the battle voices under the client's labels.
    // A tap plays one (a pair card's home line: its parts in turn, 0.5 s apart); a battle voice with two takes alternates
    // them; a tap on the one playing stops it.
    let audio = null, audioDone = null, playing = null, seq = 0;
    const stopVoice = () => {
      seq++;
      const fin = audioDone; audioDone = null;
      if (fin) fin();
      releaseMedia(audio); audio = null;
      playing?.classList.remove('on'); playing = null;
    };
    const playVoice = async (btn, files) => {
      const was = playing;
      stopVoice();
      if (was === btn) return;
      const my = seq;
      playing = btn; btn.classList.add('on');
      for (let i = 0; i < files.length && my === seq; i++) {
        if (i) await new Promise(r => setTimeout(r, 500));
        if (my !== seq) return;
        const a = audio = this.stage.takeAudio(`/voice/card/${files[i]}.ogg`);
        await new Promise(r => {
          let done = false;
          const fin = () => { if (done) return; done = true; if (audioDone === fin) audioDone = null; releaseMedia(a); r(); };
          audioDone = fin;
          a.onended = fin; a.onerror = fin; playMedia(a).catch(fin);
        });
      }
      if (my === seq) { playing?.classList.remove('on'); playing = null; audio = null; }
    };
    const voicePanel = it => {
      const box = $('.pv-voices');
      box.textContent = '';
      const cv = it.kind === 'card' && this.cardVoices?.[it.id];
      $('.pv-voice').hidden = !cv;
      el.classList.toggle('voices', !!cv && !!this.pvVoices);
      if (!cv) return;
      const add = (label, onTap, extra = '') => {
        const b = document.createElement('button');
        b.textContent = label;
        if (extra) { const x = document.createElement('span'); x.textContent = extra; b.appendChild(x); }
        b.onclick = e => { e.stopPropagation(); onTap(b); };
        box.appendChild(b);
      };
      const tabs=document.createElement('div');tabs.className='voiceTabs';box.append(tabs)
      const battle=!!this.voiceBattle&&cv.battle.length>0
      ;[t('menu_option_sound_voice'),t('shell_battle')].forEach((txt,i)=>{
        const tab=document.createElement('button');tab.textContent=txt
        tab.classList.toggle('selected',!!i===battle);tab.disabled=i===1&&!cv.battle.length
        tab.onclick=e=>{e.stopPropagation();stopVoice();this.voiceBattle=!!i;voicePanel(it);box.scrollTop=0};tabs.append(tab)
      })
      if(!battle){for(const x of cv.list)add(tr(x.n),b=>playVoice(b,x.v));return}
      for (const x of cv.battle) {
        let take = 0;
        add(t(`card_grow_battle_voice_label_${x.c}`), b => { playVoice(b, [x.v[take % x.v.length]]); take++; },
          x.v.length > 1 ? `×${x.v.length}` : '');
      }
    };
    const toggleVoices = () => {
      if ($('.pv-voice').hidden) return;
      this.pvVoices = !this.pvVoices;
      el.classList.toggle('voices', this.pvVoices);
      click();
    };
    $('.pv-voices').onwheel = e => e.stopPropagation();          // the list scrolls; elsewhere the wheel steps the cards
    $('.pv-voices').onclick = e => e.stopPropagation();
    const load = () => {
      const it = items[k];
      mark();voicePanel(it);
      const v = it.variants[Math.min(variant, it.variants.length - 1)];
      const titleEl = $('.pv-title');
      titleEl.textContent = '';
      if (it.unreleased) {
        const badge = document.createElement('span');
        badge.className = 'pv-badge';
        badge.textContent = t('shell_gallery_unreleased_badge');
        titleEl.appendChild(badge);
        titleEl.appendChild(document.createTextNode(tr(it.name)));
      } else {
        const stars = '★'.repeat(it.rarity || 0);
        const label = it.kind === 'memory' ? t('gallery_tab_support') : tr(it.name);
        titleEl.textContent = stars ? `${label}  ${stars}` : label;
      }
      $('.pv-count').textContent = `${k + 1} / ${items.length}`;
      $('.pv-awake').hidden = it.variants.length < 2;
      $('.pv-awake').textContent = variant ? t('shell_variant_normal') : t('shell_variant_awakened');
      imgEl.classList.remove('in');
      imgEl.onload = () => imgEl.classList.add('in');
      imgEl.src = it.kind === 'memory' ? `/gallery/memory/${it.id}.jpg` : `/gallery/card/${it.id}${v}.jpg`;
    };
    const step = dir => { k = (k + dir + items.length) % items.length; variant = 0; stopVoice(); click(); load(); };
    const flip = () => { if (items[k].variants.length > 1) { variant = 1 - variant; click(); load(); } };
    const stop = f => e => { e.stopPropagation(); f(); };
    $('.pv-prev').onclick = stop(() => step(-1));
    $('.pv-next').onclick = stop(() => step(1));
    $('.pv-awake').onclick = stop(flip);
    $('.pv-voice').onclick = stop(toggleVoices);
    $('.pv-close').onclick = stop(() => this.closeDialog(d));
    $('.pv-prev').hidden = $('.pv-next').hidden = items.length < 2;
    let swipe = null;
    let suppressClickUntil = 0;
    el.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || e.target.closest('button, .pv-voices')) { swipe = null; return; }
      const touch = e.touches[0];
      swipe = { x: touch.clientX, y: touch.clientY, t: performance.now() };
    }, { passive: true });
    el.addEventListener('touchend', e => {
      const s = swipe;
      swipe = null;
      if (!s || e.changedTouches.length !== 1 || items.length < 2) return;
      if (performance.now() - s.t > 550) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - s.x;
      const dy = touch.clientY - s.y;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        suppressClickUntil = performance.now() + 350;
        step(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
    el.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
    el.onclick = () => {
      if (performance.now() < suppressClickUntil) { suppressClickUntil = 0; return; }
      el.classList.toggle('bare');            // only the picture
    };
    el.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); this.closeDialog(d); };
    el.onwheel = e => { e.preventDefault(); if (Math.abs(e.deltaY) > 2) step(Math.sign(e.deltaY)); };
    d.keys = e => {
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') flip();
      else if (e.key === ' ' || e.key === 'Enter') el.classList.toggle('bare');
      else if (e.key === 'v' || e.key === 'V') toggleVoices();
      else return false;
      return true;
    };
    // the picture fills the window; its controls stay inside the game's own window (the canvas), like the rest of the game
    const ui = $('.pv-ui');
    const fit = () => {
      const r = this.app.view.getBoundingClientRect();
      Object.assign(ui.style, { inset: 'auto', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    fit();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(this.app.view);
    window.addEventListener('resize', fit);
    d.onClose = () => { this.refreshFavGrid?.(); stopVoice(); ro?.disconnect(); window.removeEventListener('resize', fit); el.classList.add('out'); setTimeout(() => el.remove(), 180); };
    this.layer.addChild(d.view);
    this.dialogs.push(d);
    requestAnimationFrame(() => el.classList.add('shown'));
    load();
  }

  // ======================================================================================================================
  // DIALOGS (img_base_dialog_01 with its deco, the title in Matisse 52, the black behind at 0.6)
  dialog(title, { width = 907, height = 900 } = {}) {
    const d = { view: new PIXI.Container() };
    d.view.zIndex = 100 + this.dialogs.length;
    const black = fill(1440, H, 0x000000, 0.6);
    black.x = -180;
    black.interactive = true;
    black.on('pointertap', e => e.stopPropagation());
    d.view.addChild(black);
    const f = frame();
    d.view.addChild(f);
    const box = new PIXI.Container();
    box.position.set(FW / 2, FH / 2 - height / 2);
    f.addChild(box);
    box.addChild(imgAt('img_base_dialog_01', 0, height / 2, width, height));
    // img_line: the glowing frame, 20 outside the window all round (anchors 0-1, sizeDelta 40)
    box.addChild(imgAt('img_dialog_deco_02', 0, height / 2, width + 40, height + 40));
    labelAt(box, title, 0, 100, { size: 52, color: '#51505a', w: 716, min: 28, ellipsis: true });
    box.addChild(imgAt('img_dialog_deco_03', 0, 160, 734, 57));
    d.body = new PIXI.Container();
    d.body.position.set(0, 190);
    box.addChild(d.body);
    d.box = box; d.f = f; d.black = black;
    this.layer.addChild(d.view);
    this.dialogs.push(d);
    // menu_option_drama_dialog_entry: the window scales from 0.9 with a slight overshoot as it fades in; the black fades
    box.pivot.y = 0; box.y = FH / 2 - height / 2;
    const cy = FH / 2;
    const setScale = s => { box.scale.set(s); box.y = cy - (height / 2) * s; };
    d.view.alpha = 0;
    tween(270, k => { d.view.alpha = Math.min(1, k * 1.6); setScale(0.9 + 0.1 * k); }, ease.back);
    return d;
  }

  async closeDialog(d) {
    const i = this.dialogs.indexOf(d);
    if (i < 0) return;
    this.dialogs.splice(i, 1);
    d.onClose?.();
    await tween(180, k => { d.view.alpha = 1 - k; });
    d.view.destroy({ children: true });
    d.after?.();
  }

  closeDialogs() { for (const d of [...this.dialogs]) { this.dialogs.splice(this.dialogs.indexOf(d), 1); d.onClose?.(); d.view.destroy({ children: true }); } }

  // a message with buttons: [[label, fn, 'purple'|'white']]
  confirm(title, text, buttons, { autoMs = 0, onCancel = null } = {}) {
    const lines = Math.max(1, Math.ceil(String(text).length / 18) + (String(text).match(/\n/g) || []).length);
    const textH = Math.min(420, 60 + lines * 54);
    const h = 190 + textH + buttons.length * 120 + 60;
    const d = this.dialog(title, { height: h });
    d.onCancel = onCancel;
    labelAt(d.body, text, 0, textH / 2 + 10, { size: 40, color: '#51505a', w: 760, h: textH, font: 'DB', wrap: true });
    buttons.forEach(([txt, fn, kind], i) => {
      const b = commonButton(txt, () => { this.closeDialog(d); fn?.(); }, { kind: kind || (i === 0 ? 'purple' : 'white'), w: 560 });
      b.position.set(0, textH + 70 + i * 120);
      d.body.addChild(b);
      if (i === 0) d.primary = () => { this.closeDialog(d); fn?.(); };
    });
    if (autoMs) setTimeout(() => { if (this.dialogs.includes(d)) d.primary?.(); }, autoMs);
    return d;
  }

  toast(text) {
    const v = new PIXI.Container();
    v.zIndex = 1000;
    const f = frame();
    v.addChild(f);
    const box = new PIXI.Container();
    box.position.set(FW / 2, FH * 0.42);
    box.addChild(imgAt('img_base_common_01', 0, 0, 860, 120, { tint: 0x2a2633, alpha: 0.92 }));
    labelAt(box, text, 0, 0, { size: 38, color: '#ffffff', w: 800, font: 'DB' });
    f.addChild(box);
    this.layer.addChild(v);
    tween(200, k => { v.alpha = k; box.y = FH * 0.42 + 20 * (1 - k); })
      .then(() => new Promise(r => setTimeout(r, 1300)))
      .then(() => tween(260, k => { v.alpha = 1 - k; }))
      .then(() => v.destroy({ children: true }));
  }

  // ---- options (menu_option_drama_dialog_ui, extended with Display/VN QoL, sound, home music, and save backup) ----
  openSettings(tab = 0) {
    const d = this.dialog(t('adv_menu_setting'), { height: 1820 });
    // three tabs (btn_common_tab_left / _center / _right)
    const pages = [new PIXI.Container(), new PIXI.Container(), new PIXI.Container()];
    const tabKinds = ['left', 'center', 'right'];
    const tabs = [t('shell_tab_basic'), t('shell_tab_display'), t('shell_tab_story')].map((name, i) => {
      const v = new PIXI.Container();
      v.position.set((i - 1) * 270, 20);
      const on = imgAt(`btn_common_tab_${tabKinds[i]}_02`, 0, 0, 270, 86);
      const off = imgAt(`btn_common_tab_${tabKinds[i]}_01`, 0, 0, 270, 86);
      let txt = null;
      v.addChild(on, off);
      v.set = sel => { on.visible = sel; off.visible = !sel; txt?.view.destroy(); txt = labelAt(v, name, 0, -2, { size: 32, color: sel ? '#ffffff' : '#51505a', w: 240, min: 20 }); };
      button(v, () => select(i), { hit: new PIXI.Rectangle(-135, -43, 270, 86) });
      d.body.addChild(v);
      return v;
    });
    const select = i => {
      d.closePopup?.();
      d.list = i === 1 ? dispList : null;
      pages.forEach((p, j) => { p.visible = i === j; tabs[j].set(i === j); });
    };
    pages.forEach(p => { p.y = 90; d.body.addChild(p); });
    const body = pages[0];
    let y = 10;
    const section = (title, into = body) => {
      into.addChild(diamond(-367,y+26,14),diamond(367,y+26,14));labelAt(into, title, 0, y + 26, { size: 38, color: '#51505a', w: 720 });
      into.addChild(imgAt('img_line_01', 0, y + 56, 790, 4));
      y += 70;
    };
    // Tab 0: General (Language, Text Speed, Sound, Home BGM, Birthday)
    section(t('shell_sec_language'));
    const curLang = getLang();
    LANGS.forEach((code, i) => {
      const active = curLang === code;
      const b = commonButton(LANG_LABELS[code], async () => {
        if (getLang() === code) return;
        const hadMenu = this.dialogs.find(x => x.isInGameMenu);
        await setLang(code);
        this.closeDialog(d);
        if (hadMenu) {
          await this.closeDialog(hadMenu);
          this.openMenu();
        }
        this.openSettings(0);
      }, { kind: active ? 'purple' : 'white', w: 236, h: 66, size: 28 });
      const col = i % 3;
      const row = Math.floor(i / 3);
      const rowCount = Math.min(3, LANGS.length - row * 3);
      b.position.set((col - (rowCount - 1) / 2) * 254, y + 34 + row * 78);
      body.addChild(b);
    });
    y += Math.ceil(LANGS.length / 3) * 78 + 26;
    section(t('menu_adv_text_speed_title'));
    body.addChild(this.slide3([t('menu_adv_text_speed_middle'), t('menu_adv_text_speed_high'), t('menu_adv_text_speed_all')],
      settings.textSpeed, v => { settings.textSpeed = v; this.player.textOption = v; saveSettings(); }, y));
    y += 165;
    section(t('shell_sec_sound'));
    for (const [key, name] of [['bgm', 'BGM'], ['se', 'SE'], ['voice', t('menu_option_sound_voice')]]) {
      body.addChild(this.slider(name, settings[key], v => { settings[key] = v; this.applyAudioSettings(); saveSettings(); }, y + 45));
      y += 100;
    }
    y += 10;
    section(t('shell_sec_home_bgm'));
    const pick = this.dropdown(d, this.bgmList, settings.homeBgm,
      n => n.replace(/^bgm_/, '') + (n === 'bgm_sim_home' ? t('shell_bgm_default_suffix') : ''),
      n => {
        settings.homeBgm = n;
        saveSettings();
        if (this.screen !== 'game') { this.stage.stopBgm(0.2); this.homeMusic(); }
      }, { w: 660 });
    pick.y = y + 50;
    body.addChild(pick);
    y += 120;
    labelAt(body, t('shell_birthday'), -330, y + 40, { size: 36, color: '#51505a', w: 200, align: 'left', font: 'DB' });
    const [bm, bd] = settings.birthday ? settings.birthday.split('-').map(Number) : [0, 0];
    let month = bm, day = bd;
    const setBirthday = () => { settings.birthday = month && day ? `${pad2(month)}-${pad2(day)}` : ''; saveSettings(); };
    const months = this.dropdown(d, Array.from({ length: 13 }, (_, i) => i), month, n => (n ? t('shell_month', n) : '—'),
      n => { month = n; if (!n) { day = 0; days.setValue(0); } setBirthday(); }, { w: 250, rows: 7 });
    months.position.set(-20, y + 40);
    const days = this.dropdown(d, Array.from({ length: 32 }, (_, i) => i), day, n => (n ? t('shell_day', n) : '—'),
      n => { day = n; setBirthday(); }, { w: 250, rows: 7 });
    days.position.set(250, y + 40);
    body.addChild(months, days);

    // Tab 1: Display & VN QoL (scrollable so touch/mouse hitboxes never overlap or clip)
    const dispInner = new PIXI.Container();
    dispInner.x = 420;
    y = 10;
    const hasHdPack = Boolean(this.player?.hdMovies && Object.keys(this.player.hdMovies).length > 0);
    const rowStep = 76;
    const secStep = 66;
    const secGap = 14;
    const dispSection = title => {
      labelAt(dispInner, title, 0, y + 26, { size: 36, color: '#51505a', w: 720 });
      dispInner.addChild(imgAt('img_line_01', 0, y + 54, 790, 4));
      y += secStep;
    };
    dispSection(t('shell_sec_display'));
    dispInner.addChild(this.check(t('shell_opt_ambient_bg'), settings.ambientBg !== false, v => { settings.ambientBg = v; saveSettings(); this.applyDisplay?.(); }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_wide_stage'), !!settings.wideStage, v => { settings.wideStage = v; saveSettings(); this.applyDisplay?.(); }, y + 36, 72));
    y += rowStep;
    if (isAndroid) {
      dispInner.addChild(this.check(t('shell_opt_portrait_fit'), settings.portraitFit !== false, v => { settings.portraitFit = v; saveSettings(); this.applyDisplay?.(); }, y + 36, 72));
      y += rowStep;
    }
    dispInner.addChild(this.check(t('shell_opt_large_bubble'), settings.largeBubble !== false, v => { settings.largeBubble = v; saveSettings(); this.player.applyBubbleLayout?.(); }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_dual_backlog'), settings.dualBacklog !== false, v => { settings.dualBacklog = v; saveSettings(); }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_classic_home'), settings.classicHomeLayout, v => {
      settings.classicHomeLayout = v;
      saveSettings();
      if (this.screen === 'home') this.rebuildScreen();
    }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_winter_snow'), settings.winterSnow !== false, v => {
      settings.winterSnow = v;
      saveSettings();
      if (this.screen === 'home') this.current?.setSnowVisible?.(v);
    }, y + 36, 72));
    y += rowStep;
    if (hasHdPack) {
      dispInner.addChild(this.check(t('shell_opt_hd_movies'), settings.hdMovies !== false, v => { settings.hdMovies = v; saveSettings(); }, y + 36, 72));
      y += rowStep;
      dispInner.addChild(this.check(t('shell_opt_hd_crop'), !!settings.hdMovieCrop, v => { settings.hdMovieCrop = v; saveSettings(); }, y + 36, 72));
      y += rowStep;
    }
    const fullLabel = window.ReCollectioNAndroid?.setImmersive ? t('shell_opt_immersive') : t('shell_opt_fullscreen');
    const full = this.check(fullLabel, isFullscreen(), toggleFullscreen, y + 36, 72);
    dispInner.addChild(full);
    y += rowStep + secGap;

    if (isAndroid) {
      dispSection(t('shell_render_quality'));
      dispInner.addChild(this.slide3([t('shell_quality_low'), t('shell_quality_std'), t('shell_quality_high')],
        settings.renderQuality ?? 0, v => { settings.renderQuality = v; saveSettings(); this.applyDisplay?.(); }, y));
      y += 172;
    }

    dispSection(t('shell_sec_play'));
    dispInner.addChild(this.check(t('shell_opt_auto'), settings.auto, v => { settings.auto = v; saveSettings(); }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_auto_voice'), settings.autoWaitVoice !== false, v => { settings.autoWaitVoice = v; saveSettings(); }, y + 36, 72));
    y += rowStep;
    dispInner.addChild(this.check(t('shell_opt_speed'), settings.speed, v => { settings.speed = v; saveSettings(); }, y + 36, 72));
    y += rowStep + secGap;

    dispSection(t('shell_auto_delay_title'));
    dispInner.addChild(this.slide3([t('shell_auto_fast'), t('shell_auto_normal'), t('shell_auto_slow')],
      settings.autoDelay ?? 1, v => { settings.autoDelay = v; saveSettings(); }, y));
    y += 172;
    labelAt(dispInner, isAndroid ? t('shell_mobile_hint') : t('shell_shortcuts_hint'), 0, y + 48,
      { size: 25, color: '#7a7688', w: 760, h: 96, align: 'center', font: 'DB', wrap: true });
    y += 120;
    const dispList = new ScrollList({
      x: -420, y: 0, w: 840, h: 1290, rowH: Math.max(1290, Math.ceil(y)), count: 1,
      build: () => dispInner,
    });
    pages[1].addChild(dispList.view);

    // Tab 2: Story & Save Backup
    const story = pages[2];
    y = 10;
    section(t('shell_sec_locks'), story);
    const P = this.prog;
    const lockCheck = (text, key, note) => {
      story.addChild(this.check(text, P[key], v => { settings[key] = v; saveSettings(); }, y + 40));
      labelAt(story, note, 30, y + 120, { size: 28, color: '#8a8794', w: 700, h: 90, align: 'left', font: 'DB', wrap: true });
      y += 200;
    };
    lockCheck(t('shell_opt_story_locks'), 'storyLocks', t('shell_opt_story_locks_note'));
    lockCheck(t('shell_opt_chapter_locks'), 'chapterLocks', t('shell_opt_chapter_locks_note'));
    section(t('shell_sec_progress'), story);
    const p = this.progress;
    const count = () => t('shell_progress_count', Object.keys(p.cleared || {}).length, Object.keys(p.keys || {}).length);
    const status = labelAt(story, count(), 0, y + 30, { size: 32, color: '#51505a', w: 760, font: 'DB' });
    const expBtn = commonButton(t('shell_export_save'), () => this.exportSave(), { w: 360, h: 84, size: 34 });
    expBtn.position.set(-190, y + 125);
    const impBtn = commonButton(t('shell_import_save'), () => this.importSave(() => {
      this.closeDialog(d);
      this.openSettings(2);
    }), { w: 360, h: 84, size: 34 });
    impBtn.position.set(190, y + 125);
    const reset = commonButton(t('shell_reset_progress'), () => this.confirm(t('shell_reset_confirm_title'),
      t('shell_reset_confirm_msg'),
      [[t('shell_reset_confirm_btn'), () => {
        P.reset();
        delete this.saves.auto;
        delete this.saves.quick;
        this.persist();
        if (this.screen === 'home') this.rebuildScreen();
        status.set(count());
        this.toast(t('shell_reset_done'));
      }], [t('shell_cancel'), null]]), { w: 560 });
    reset.position.set(0, y + 235);
    story.addChild(expBtn, impBtn, reset);

    const close = commonButton(t('gallery_bg_select_close'), () => this.closeDialog(d), { w: desktopWindow ? 350 : 546 });
    close.position.set(desktopWindow ? -190 : 0, 1460);
    d.body.addChild(close);
    if (desktopWindow) {
      const quit = commonButton(t('shell_exit_game'), () => {
        if (this.screen === 'game') this.autosave(false);
        desktopWindow.close();
      }, { w: 350 });
      quit.position.set(190, 1460);
      d.body.addChild(quit);
    }
    select(Math.max(0, Math.min(2, tab)));
    const offFs = onFullscreenChange(() => full.set(isFullscreen()));
    d.onClose = () => { offFs?.(); dispList.destroy(); };
  }

  // A dropdown in a dialog: the value in a field with ▼; a press opens the list over the dialog (above the field), where the
  // wheel, a drag or the scrollbar scrolls, a row picks, and a press outside closes it
  dropdown(d, items, value, name, onPick, { w = 640, rowH = 74, rows = 8 } = {}) {
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    face.addChild(imgAt('btn_common_m_02', 0, 0, w, 86));
    const cur = labelAt(face, name(value), -30, -4, { size: 34, color: '#51505a', w: w - 120, font: 'DB' });
    labelAt(face, '▼', w / 2 - 45, -4, { size: 28, color: '#8a84a0', w: 40 });
    v.addChild(face);
    const open = () => {
      const pop = new PIXI.Container();
      const catcher = fill(FW * 3, FH * 3, 0x000000, 0.001);
      catcher.position.set(-FW * 1.5, -FH * 1.5);
      catcher.interactive = true;
      pop.addChild(catcher);
      const h = rowH * rows + 24;
      const panel = new PIXI.Container();
      panel.y = -h - 50;
      panel.addChild(imgAt('img_base_dialog_01', 0, h / 2, w + 30, h));
      panel.addChild(imgAt('img_dialog_deco_02', 0, h / 2, w + 50, h + 20));
      pop.addChild(panel);
      const list = new ScrollList({
        x: -w / 2, y: 12, w: w - 40, h: rowH * rows, rowH, count: items.length,
        build: i => {
          const row = new PIXI.Container();
          const on = items[i] === value;
          const rf = new PIXI.Container();
          if (on) rf.addChild(imgAt('btn_common_m_01', (w - 40) / 2, rowH / 2, w - 50, rowH - 8));
          labelAt(rf, name(items[i]), (w - 40) / 2, rowH / 2 - 2, { size: 30, color: on ? '#ffffff' : '#51505a', w: w - 90, font: 'DB' });
          row.addChild(rf);
          button(row, () => { value = items[i]; cur.set(name(value)); close(); onPick(value); },
            { hit: new PIXI.Rectangle(0, 0, w - 40, rowH), press: rf });
          return row;
        },
      });
      panel.addChild(list.view);
      list.scrollTo(Math.max(0, items.indexOf(value) * rowH - rowH * (rows / 2 - 0.5)));
      const prevList = d.list;
      d.list = list;
      const close = () => { if (pop.destroyed) return; d.list = prevList; list.destroy(); pop.destroy({ children: true }); d.closePopup = null; };
      d.closePopup = close;
      catcher.on('pointerdown', e => { e.stopPropagation(); close(); });
      // beside the field, not inside it: the field's hit area would keep taps from reaching the list
      pop.position.set(v.x, v.y);
      v.parent.addChild(pop);
    };
    button(v, open, { hit: new PIXI.Rectangle(-w / 2, -43, w, 86), press: face });
    v.setValue = x => { value = x; cur.set(name(x)); };
    return v;
  }

  // OptionSlider with 3 stops (menu_option_3slide_cell): titles above, the track with its stops, the round handle
  slide3(names, value, onChange, y) {
    const v = new PIXI.Container();
    v.y = y;
    const xs = [-303, 0, 303];
    names.forEach((n, i) => labelAt(v, n, xs[i], 40, { size: 36, color: '#51505a', w: 222, font: 'DB' }));
    v.addChild(imgAt('img_slider_01', 0, 108, 620, 5));
    const dots = xs.map((x, i) => { const s = i === 1 ? 30 : 40; const g = imgAt('ic_check_off', x * 0.95, 108, s, s); v.addChild(g); return g; });
    const handle = new PIXI.Container();
    handle.addChild(diamond(0,0,34));
    v.addChild(handle);
    const set = (i, anim) => {
      value = i;
      const x = xs[i] * 0.95;
      if (anim) { const x0 = handle.x; tween(150, k => { handle.x = x0 + (x - x0) * k; }); } else handle.x = x;
      handle.y = 108;
      dots.forEach((dt, j) => { dt.alpha = j === i ? 0 : 1; });
    };
    set(value, false);
    v.interactive = true;
    v.hitArea = new PIXI.Rectangle(-420, 0, 840, 165);
    let drag = false;
    const at = e => {
      const p = e.data.getLocalPosition(v);
      const i = xs.reduce((b, x, j) => (Math.abs(p.x - x) < Math.abs(p.x - xs[b]) ? j : b), 0);
      if (i !== value) { set(i, true); click(); onChange(i); }
    };
    v.on('pointerdown', e => { e.stopPropagation(); drag = true; at(e); });
    v.on('pointermove', e => { if (drag) at(e); });
    v.on('pointerup', () => { drag = false; });
    v.on('pointerupoutside', () => { drag = false; });
    v.on('pointercancel', () => { drag = false; });
    return v;
  }

  // a continuous volume slider in the same parts, 0..1 in tenths
  slider(name, value, onChange, y) {
    const v = new PIXI.Container();
    v.y = y;
    labelAt(v, name, -330, 0, { size: 36, color: '#51505a', w: 180, align: 'left', font: 'DB' });
    const X0 = -200, X1 = 300;
    v.addChild(imgAt('img_slider_01', (X0 + X1) / 2, 0, X1 - X0, 5));
    const handle = new PIXI.Container();
    handle.addChild(diamond(0,0,34));
    v.addChild(handle);
    const val = labelAt(v, '', 375, 0, { size: 34, color: '#51505a', w: 90, font: 'B' });
    const set = x => {
      value = Math.round(Math.max(0, Math.min(1, x)) * 10) / 10;
      handle.x = X0 + (X1 - X0) * value;
      val.set(String(Math.round(value * 10)));
    };
    set(value);
    v.interactive = true;
    v.hitArea = new PIXI.Rectangle(X0 - 50, -50, X1 - X0 + 100, 100);
    let drag = false;
    const at = e => { const p = e.data.getLocalPosition(v); const old = value; set((p.x - X0) / (X1 - X0)); if (value !== old) onChange(value); };
    v.on('pointerdown', e => { e.stopPropagation(); drag = true; at(e); });
    v.on('pointermove', e => { if (drag) at(e); });
    v.on('pointerup', () => { if (drag) click(); drag = false; });
    v.on('pointerupoutside', () => { drag = false; });
    v.on('pointercancel', () => { drag = false; });
    return v;
  }

  // menu_option_check_cell: the check box and its title
  check(text, value, onChange, y, hitH = isAndroid ? 56 : 80) {
    const v = new PIXI.Container();
    v.y = y;
    const off = imgAt('ic_check_off', -273 - 60, 0, 59, 59), on = imgAt('ic_check_on', -273 - 60, 0, 59, 59);
    v.addChild(off, on);
    labelAt(v, text, -273 - 60 + 383, 0, { size: 38, color: '#51505a', w: 669, align: 'left', font: 'DB' });
    const set = b => { value = b; on.visible = b; off.visible = !b; };
    set(value);
    v.set = set;
    button(v, () => { set(!value); onChange(value); }, { hit: new PIXI.Rectangle(-380, -hitH / 2, 760, hitH) });
    return v;
  }

  // ======================================================================================================================
  // IN-GAME MENU (menu_dialog_ui with the ADV menu's entries)
  slotPanel(parent,key,y,height){
    const save=this.saves[key], face=new PIXI.Container()
    face.position.set(0,y);parent.addChild(face)
    face.addChild(facet(788,height))
    let photo
    if(save?.thumb){
      photo=PIXI.Sprite.from(save.thumb);photo.anchor.set(.5)
      photo.position.set(-386+height*.39,0);photo.width=(height-20)*.75;photo.height=height-20
      face.addChild(photo)
    }
    const off=photo?height*.4:0,w=730-2*off
    const opts={w,align:'left',font:'DB',min:17,color:'#e2cffc',size:28}
    labelAt(face,this.slotName(key)+(save?.time?'   ·   '+stamp(save.time):''),off,-height*.32,opts)
    const sec=this.story.find(x=>x.id===save?.section)
    labelAt(face,sec?this.sectionLabel(sec):'—',off,-height*.04,{...opts,size:34,color:'#fffaff',ellipsis:true})
    if(save){
      const text=labelAt(face,'',off,height*.25,{...opts,size:28,h:height*.34,wrap:true,ellipsis:true})
      this.bindSavePreview(text,sec,save,txt=>txt||'—',photo)
    }
    return face
  }
  openMenu() {
    if (this.dialogs.length || this.screen !== 'game') return;
    this.snapshot = this.capture();
    const wasAuto = this.player.auto;
    if (wasAuto) this.player.setAuto(false);                 // the story waits while the menu is open
    const entries = [
      [t('shell_save'), () => this.openSaves('save')],
      [t('shell_load'), () => this.openSaves('load')],
      [t('adv_menu_setting'), () => this.openSettings()],
      [t('shell_log'), () => this.player.openLog?.()],
      [this.player.uiMode === 1 ? t('shell_ui_show_all') : t('shell_ui_dialogue_only'), () => this.player.setUiMode(this.player.uiMode === 1 ? 0 : 1)],
      [t('shell_ui_hide_all'), () => this.player.setUiMode(2)],
      [t('shell_to_sections'), () => this.goHome({ to: 'sections' })],
      [t('adv_menu_resume'), () => this.goHome()],
    ];
    const leaves = new Set([3, 4, 5, 6, 7]);                 // these close the menu first
    const d=this.dialog(t('adv_menu_title'),{height:1480})
    d.isInGameMenu=true
    this.slotPanel(d.body,this.saves.quick?'quick':this.saves.auto?'auto':'quick',139,238)
    const add=(txt,fn,x,y,w=376,purple=false,disabled=false)=>{
      const b=commonButton(txt,fn,{w,h:94,size:33,kind:purple?'purple':'white',disabled:()=>disabled})
      b.position.set(x,y);b.setDisabled(disabled);d.body.addChild(b)
    }
    add(t('shell_quicksave')+(isAndroid?'':'  F5'),()=>{this.closeDialog(d);this.quickSave()},-198,333,376,true)
    add(t('shell_quickload')+(isAndroid?'':'  F9'),()=>this.quickLoad(),198,333,376,true,!this.saves.quick&&!this.saves.auto)
    entries.forEach(([txt,fn],i)=>add(txt,()=>{if(leaves.has(i))this.closeDialog(d);fn()},i<6?(i%2?198:-198):0,i<6?474+116*Math.floor(i/2):848+(i-6)*117,i<6?376:772,i>=6))
    add(t('gallery_bg_select_close'),()=>this.closeDialog(d),0,1116,462)
    d.onClose = () => { if (wasAuto && this.screen === 'game') this.player.setAuto(true); };
  }

  // ---- save / load ----
  // Capture the stage without dialogue, so the thumbnail works in every language.
  capture() {
    if (document.body.classList.contains('android')) {
      // Reading the WebGL framebuffer on the UI thread can stall mobile drivers.
      const name = this.stage.bgName;
      return !name ? null : name.startsWith('adv_pic_') ? `/pic/${name}.png` : this.thumbUrl(name);
    }
    const gui = this.player.gui?.view;
    const shellVisible = this.layer.visible, guiVisible = gui?.visible;
    try {
      this.layer.visible = false;
      if (gui) gui.visible = false;
      this.app.renderer.render(this.app.stage);
      const src = this.app.view;
      const c = document.createElement('canvas');
      c.width = 240; c.height = 320;
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return null; }
    finally {
      this.layer.visible = shellVisible;
      if (gui) gui.visible = guiVisible;
    }
  }

  bindSavePreview(label, section, save, format, thumbnail = null) {
    const refresh = async () => {
      if (label.view.destroyed) return;
      const lang = getLang();
      label.set(format(''));
      if (thumbnail) thumbnail.visible = !!save.thumbPlain;
      try {
        if (!section) return;
        const [{ lines }, overlay] = await Promise.all([this.sectionFile(section), loadScenarioOverlay(section.file)]);
        if (label.view.destroyed || lang !== getLang()) return;
        const row = lines.find(row => String(row.scenario_id) === String(save.line));
        if (!row) return;
        const line = trLine(row, overlay);
        const text = clean(saveText(line));
        label.set(format(text, line, row));
        if (thumbnail && text === clean(save.text)) thumbnail.visible = true;
      } catch { /* the slot can still be shown if its scenario could not be read */ }
    };
    label.view.once('destroyed', onLangChange(refresh));
    refresh();
  }

  // the current point: section, line, the player's points, what the line says
  point() {
    const h = this.history?.at(-1);
    if (!h?.section) return null;
    const l = h.line || {};
    const disp = trLine(l, this.player.overlay);
    return {
      section: h.section.id, line: h.id, points: [...(h.points || this.player.points || [0, 0, 0, 0])],
      speaker: disp.speaker, text: saveText(disp),
      time: Date.now(),
    };
  }

  autosave(withThumb = false) {
    const p = this.point();
    if (!p) return;
    if (withThumb || document.body.classList.contains('android')) {
      p.thumb = this.capture();
      p.thumbPlain = !!p.thumb;
    } else if (this.saves.auto?.section === p.section) {
      p.thumb = this.saves.auto?.thumb || null;
      p.thumbPlain = !!this.saves.auto?.thumbPlain;
    } else {
      p.thumb = null;
      p.thumbPlain = false;
    }
    this.saves.auto = p;
    this.persist();
  }

  persist() {
    if (store.set(SAVE_KEY, this.saves)) return;
    // full: drop the thumbnails of the oldest slots and retry
    const slots = Object.entries(this.saves).filter(([, s]) => s?.thumb).sort((a, b) => a[1].time - b[1].time);
    for (const [, s] of slots) { s.thumb = null; if (store.set(SAVE_KEY, this.saves)) return; }
  }

  // a section reached its END (main.js sectionEnd): cleared on the route of the scene it ended in; the keys it earns are
  // announced (prize_name_adv_branch_key)
  markCleared(section, last = null, played = []) {
    const got = this.prog.onClear(section, last, played);
    got.forEach((k, i) => setTimeout(() => {
      this.stage.playSe('key_open01');
      this.toast(t('shell_key_obtained', tr(k.name)));
    }, 300 + i * 1900));
    return got;
  }

  // a line announcing a key (「…」の鍵を入手): the key is earned there
  // and the scene it is in is marked seen (the flowchart's Complete marks and NEXT)
  lineShown(section, line) {
    const got = this.prog.onLine(section, line);
    if (got) this.stage.playSe('key_open01');
    const num = line?._src?.scene;
    if (num == null || !section) return;
    const seen = (this.progress.scenes ||= {})[section.id] ||= [];
    if (!seen.includes(num)) { seen.push(num); store.set(PROGRESS_KEY, this.progress); }
  }

  quickSave() {
    if (this.screen !== 'game') return false;
    const p = this.point();
    if (!p) return false;
    p.thumb = this.capture();
    p.thumbPlain = !!p.thumb;
    this.saves.quick = p;
    this.persist();
    this.toast(t(isAndroid ? 'shell_quicksave_done_mobile' : 'shell_quicksave_done'));
    return true;
  }

  quickLoad() {
    const s = this.saves.quick || this.saves.auto;
    if (!s) { this.toast(t('shell_no_quicksave')); return false; }
    this.closeDialogs();
    this.loadSave(s);
    return true;
  }

  exportSave() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      saves: this.saves,
      progress: this.progress,
      settings: store.get(SETTINGS_KEY, settings),
    };
    const json = JSON.stringify(payload, null, 2);
    const filename = `rezelos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    if (window.ReCollectioNAndroid?.exportSave) {
      window.recollectionOnSaveExport = ok => { if (ok) this.toast(t('shell_export_done')); };
      window.ReCollectioNAndroid.exportSave(filename, json);
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.toast(t('shell_export_done'));
  }

  importSave(onDone) {
    const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,application/json';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    const cleanup = () => { if (inp.isConnected) inp.remove(); };
    inp.addEventListener('cancel', cleanup, { once: true });
    inp.onchange = async () => {
      const file = inp.files?.[0];
      cleanup();
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!isPlain(data) || (!isPlain(data.saves) && !isPlain(data.progress))) throw new Error('bad');
        if (isPlain(data.saves)) {
          this.saves = data.saves;
          this.persist();
        }
        if (isPlain(data.progress)) {
          this.progress = data.progress;
          store.set(PROGRESS_KEY, this.progress);
          this.prog.p = this.progress;
          this.prog.p.cleared ||= {};
          this.prog.p.routes ||= {};
          this.prog.p.keys ||= {};
        }
        if (isPlain(data.settings)) {
          Object.assign(settings, data.settings);
          if (!CHARACTERS.some(c => c.id === settings.homeChara)) settings.homeChara = DEFAULT_CHARACTER;
          if (!this.homeBgs.some(b => b.id === settings.homeBg)) settings.homeBg = this.homeBgs[0].id;
          if (!this.bgmList.includes(settings.homeBgm)) settings.homeBgm = this.bgmList[0] || 'bgm_sim_home';
          saveSettings();
          this.applyAudioSettings();
          this.applyDisplay?.();
          if (this.screen && this.screen !== 'game') { this.stage.stopBgm(0.2); this.homeMusic(); }
          if (data.settings.lang && LANGS.includes(data.settings.lang)) await setLang(data.settings.lang);
        }
        if (this.screen && this.screen !== 'game') await this.rebuildScreen();
        this.toast(t('shell_import_done'));
        onDone?.();
      } catch {
        this.toast(t('shell_import_error'));
      }
    };
    inp.click();
  }

  openSaves(mode) {
    const d = this.dialog(mode === 'save' ? t('shell_save') : t('shell_load'), { height: 1700 });
    const keys = [...(mode === 'load' ? ['auto', ...(this.saves.quick ? ['quick'] : [])] : []), ...Array.from({ length: SLOTS }, (_, i) => `s${i + 1}`)];
    let preview=this.slotPanel(d.body,keys.find(k=>this.saves[k])||keys[0],159,294)
    const choose=k=>{preview.destroy({children:true});preview=this.slotPanel(d.body,k,159,294)}
    const ROW = 190;
    const list = new ScrollList({
      x: -415, y: 335, w: 820, h: 945, rowH: ROW, count: keys.length,
      build: i => this.saveRow(keys[i], mode, () => {
        const k = keys[i], s = this.saves[k];choose(k);
        if (mode === 'load') {
          if (!s) return;
          this.confirm(t('shell_load'), t('shell_load_confirm_msg', this.slotName(k)), [[t('shell_load_confirm_btn'), () => { this.closeDialogs(); this.loadSave(s); }], [t('shell_cancel'), null]]);
        } else {
          const doSave = () => {
            const p = this.point();
            if (!p) return;
            p.thumb = this.snapshot || this.capture();
            p.thumbPlain = !!p.thumb;
            this.saves[k] = p;choose(k);
            this.persist();
            list.refresh();
            this.toast(t('shell_save_done'));
          };
          if (s) this.confirm(t('shell_save'), t('shell_overwrite_confirm_msg', this.slotName(k)), [[t('shell_overwrite_confirm_btn'), doSave], [t('shell_cancel'), null]]);
          else doSave();
        }
      },()=>choose(keys[i])),
    });
    d.body.addChild(list.view);
    d.list = list;
    const close = commonButton(t('gallery_bg_select_close'), () => this.closeDialog(d), { w: 546 });
    close.position.set(0, 1360);
    d.body.addChild(close);
    d.onClose = () => list.destroy();
  }

  slotName(k) { return k === 'auto' ? t('shell_autosave') : k === 'quick' ? t('shell_quicksave') : `No.${pad2(+k.slice(1))}`; }

  saveRow(k, mode, onTap, onFocus) {
    const s = this.saves[k];
    const v = new PIXI.Container();
    const face = new PIXI.Container();
    v.addChild(face);
    face.addChild(imgAt('menu_home_chara_base', 410, 90, 810, 176));
    // the thumbnail (3:4 stage) at the left
    const th = new PIXI.Container();
    th.position.set(80, 90);
    th.addChild(imgAt('img_base_common_01', 0, 0, 118, 156, { tint: 0x2a2633 }));
    let thumbnail;
    if (s?.thumb) {
      thumbnail = PIXI.Sprite.from(s.thumb);
      thumbnail.anchor.set(0.5); thumbnail.width = 112; thumbnail.height = 150;
      th.addChild(thumbnail);
    }
    face.addChild(th);
    labelAt(face, this.slotName(k), 260, 40, { size: 34, color: k === 'auto' ? '#c0508a' : k === 'quick' ? '#5b46a6' : '#51505a', w: 220, align: 'left' });
    if (s) {
      const sec = this.story.find(x => x.id === s.section);
      labelAt(face, stamp(s.time), 600, 40, { size: 28, color: '#8a8794', w: 360, align: 'right', font: 'DB' });
      const title = labelAt(face, sec ? this.sectionLabel(sec) : `#${s.section}`, 470, 88, { size: 32, color: '#51505a', w: 620, align: 'left', font: 'B', min: 20, ellipsis: true });
      const preview = labelAt(face, '—', 470, 134, { size: 26, color: '#6c6878', w: 620, align: 'left', font: 'DB', ellipsis: true });
      this.bindSavePreview(preview, sec, s, text => {
        if (sec) title.set(this.sectionLabel(sec));
        return text.slice(0, 34) || '—';
      }, thumbnail);
    } else {
      labelAt(face, 'NO DATA', 470, 100, { size: 36, color: '#b0acbb', w: 620, align: 'left' });
      if (mode === 'load') face.alpha = 0.6;
    }
    v.on('pointerover',onFocus);button(v, onTap, { hit: new PIXI.Rectangle(5, 2, 810, 176), press: face });
    return v;
  }

  loadSave(s) {
    const sec = this.story.find(x => x.id === s.section);
    if (!sec) { this.toast(t('shell_save_missing')); return; }
    this.startStory(sec, s.line, { points: s.points, resume: true, loaded: true });
  }

  // back (a right click, Esc, Backspace) while the shell has the input: an open dropdown, else the top dialog, else the
  // screen before (sections -> story -> home; the other screens -> home)
  // (toggle: a right click, which on home hides or shows the menus; Esc only brings them back)
  suppressContextMenu() { this._skipCtxUntil = performance.now() + 400; }
  consumeContextMenu() {
    if (performance.now() < (this._skipCtxUntil || 0)) { this._skipCtxUntil = 0; return true; }
    return false;
  }

  back({ toggle = false } = {}) {
    const d = this.dialogs.at(-1);
    if (d?.closePopup) { d.closePopup(); return; }
    if (d) { const cancel = d.onCancel; this.closeDialog(d); cancel?.(); return; }
    if (this.screen === 'home') {
      if (toggle) this.current?.zoomToggle?.();
      else this.current?.zoomBack?.();
      return;
    }
    if (this.screen === 'sections') this.show('story');
    else if (this.screen === 'chart') { click('cancel'); this.show('sections', this.current.section.chapter); }
    else if (this.screen && this.screen !== 'home' && this.screen !== 'game') { click('cancel'); this.show('home'); }
  }

  // keys while the shell has the input; returns true when handled
  key(e) {
    if (this.dialogs.length) {
      const d = this.dialogs.at(-1);
      if (d.keys?.(e)) return true;
      if (e.key === 'Escape' || e.key === 'Backspace') { this.back(); return true; }
      if ((e.key === 'Enter' || e.key === ' ') && d.primary) { d.primary(); return true; }
      return true;
    }
    if (this.screen === 'game') {
      if (e.key === 'Escape' || e.key === 'm') { this.openMenu(); return true; }
      return false;
    }
    if (this.current?.keys?.(e)) return true;
    if (e.key === 'Escape' || e.key === 'Backspace') { this.back(); return true; }
    if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); return true; }
    return true;
  }
}

// where each scene starts: the first line of the scene met walking the script from its first line (all branches, breadth first)
export function sceneStarts(lines) {
  const by = new Map(lines.map(x => [x.scenario_id, x]));
  const first = new Map(), seen = new Set(), queue = [lines[0]?.scenario_id];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id) || !by.has(id)) continue;
    seen.add(id);
    const x = by.get(id), sc = x._src?.scene;
    if (sc != null && !first.has(sc)) first.set(sc, id);
    for (const b of x.branch_list) {
      const tr = b.transition_list?.[0];
      if (tr && tr.next_scenario_label !== 'FINISH') queue.push(tr.next_scenario_id);
    }
  }
  for (const x of lines) if (x._src?.scene != null && !first.has(x._src.scene)) first.set(x._src.scene, x.scenario_id);
  return first;
}

// The routes between a section's scenes, from its script: scene a -> scene b when a line of a branches into a line of b.
// The value is the choice's first line where a choice leads there (the flowchart's wrap-up label), else null.
export function sceneEdges(lines) {
  const by = new Map(lines.map(x => [x.scenario_id, x]));
  const edges = new Map();
  for (const x of lines) {
    const a = x._src?.scene;
    if (a == null) continue;
    const choice = x.branch_list.length > 1;
    for (const br of x.branch_list) {
      const tr = br.transition_list?.[0];
      if (!tr || tr.next_scenario_label === 'FINISH') continue;
      const b = by.get(tr.next_scenario_id)?._src?.scene;
      if (b == null || b === a) continue;
      const m = edges.get(a) || new Map();
      edges.set(a, m);
      const text = choice ? (br.msg_quote_subject || br.msg_quote || '').split('\n')[0].replace(/[　\s]+$/, '') : '';
      if (!m.has(b) || (text && !m.get(b))) m.set(b, text ? (text.length > 13 ? `${text.slice(0, 12)}…` : text) : null);
    }
  }
  return edges;
}

// Complete in gold (the client's section and scene cells), its shadow under it
function completeMark(parent, x, y) {
  const c = new PIXI.Container();
  c.position.set(x, y);
  labelAt(c, 'Complete', 2, 3, { size: 30, color: '#3a2a10', w: 200, font: 'B' }).view.alpha = 0.6;
  labelAt(c, 'Complete', 0, 0, { size: 30, color: '#f6dc8a', w: 200, font: 'B' });
  parent.addChild(c);
  return c;
}

function facet(w,h,on=false){
  const g=new PIXI.Graphics(),x=w/2,y=h/2,a=Math.min(22,h*.28,w*.26)
  g.lineStyle(2,on?0xffdf97:0xcbb4ef,.95).beginFill(on?0x68467f:0x2b1c40,.95)
    .drawPolygon([-x,-y+a,-x+a,-y,x-a,-y,x,-y+a,x,y-a,x-a,y,-x+a,y,-x,y-a]).endFill()
  g.lineStyle(0).beginFill(0xb99ce9,.19).drawPolygon([-x,-y+a,-x+a,-y,x-a,-y,-x+a,y]).endFill()
  g.beginFill(0xf0dfff,.16).drawPolygon([x,y-a,x-a,y,-x+a,y,x,y*.38]).endFill()
  g.beginFill(0xffffff,.2).drawPolygon([x-a,-y,x,-y+a,x-a*2,-y+a*.5]).endFill()
  return g
}
function crystal(face,w,h,text,size=34,on=false){
  face.addChild(facet(w,h,on))
  const l=label(text,{size,w:w-20,h:h-6,min:15,font:'DB',color:on?'#fff1bc':'#fffaff'})
  l.view.position.set(10-w/2,3-h/2);face.addChild(l.view)
  return face
}
function localLabel(ru,en,ja,es,fr,pt,vi){return ({ru,en,ja,es,fr,pt,vi})[getLang()]||en}

function diamond(x,y,r){
 const g=new PIXI.Graphics().lineStyle(3,0xe4ceff).beginFill(0x684899).drawPolygon([-r,0,0,-r,r,0,0,r]).endFill()
 g.lineStyle(0).beginFill(0xc6a6ec).drawPolygon([-r,0,0,-r,0,0]).endFill()
 g.lineStyle(2,0xfff4ff).drawPolygon([-r*.6,0,0,-r*.6,r*.6,0,0,r*.6]);g.position.set(x,y);return g
}
