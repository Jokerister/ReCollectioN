// Scene layers below the UI: background, Live2D character card, anime movie.
// Plus audio: looping BGM (loop points from the .awb) and voice with lip sync.
import { playMedia, stopTrackingMedia } from './media-lifecycle.js';
import * as PIXI from 'pixi.js';
import { skipping } from './clock.js';
import { Live2DModel } from 'pixi-live2d-display/cubism4';
import { Animator } from './live2d_motion.js';
import { BackgroundFx } from './bgfx.js';
import { FxEffect, loadFx } from './fx.js';
import { getLang } from './i18n.js';

let _ambientActive = 0, _ambientUrl = '';
export function setAmbientBg(url) {
  if (!url || url === _ambientUrl || typeof document === 'undefined') return;
  const wrap = document.getElementById('ambient-bg');
  if (!wrap) return;
  const layers = wrap.querySelectorAll('.ab-layer');
  if (layers.length < 2) return;
  _ambientUrl = url;
  const next = 1 - _ambientActive;
  layers[next].style.backgroundImage = `url("${url}")`;
  layers[next].style.opacity = '1';
  layers[_ambientActive].style.opacity = '0';
  _ambientActive = next;
}

Live2DModel.registerTicker(PIXI.Ticker);
// The Cubism Core heap starts at 16 MB and moves to a bigger buffer when a model load needs more (Stage.rebindHeap); about
// 1.7 MB a model. Reserved up front so a long session rarely moves it; the core rounds the request up to the next power of
// two above it (128 MB asked gives 256 MB; on Android 32 MB gives 64 MB). ?cubismmb=16: the core's default, to test the move.
const Q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const ANDROID = Q.get('platform') === 'android';
const MAX_CACHED_MODELS = ANDROID ? 5 : 24;
const MAX_BG_TEXTURES = ANDROID ? 6 : 16;
Live2DCubismCore.Memory.initializeAmountOfMemory(
  (+Q.get('cubismmb') || (ANDROID ? 32 : 128)) * 1024 * 1024);
const LIVE_MODELS = new Set();                        // loaded models, for Stage.rebindHeap

// The canvas scaler matches width (1080); the recordings show a 3:4 screen, so
// the panel is 1080x1440 (814x1080 in the recordings, scale 1080/814).
export const W = 1080, H = 1440;
// Screen effects (background prefabs such as the black fog): world units to the screen's height, one value for all of
// them. Fitted on the black fog against the real client (probe_state2, 2026-11-16, after the noise fix in bgfx.js): no
// size fits both of its states (state 0 wants about 5.0, state 1 about 5.4-6); 5.4 is state 1's, which 65 of the 73
// fog lines use (four runs pooled: state 1 +0.6 levels, state 0 11 too dark). docs/notes/v4-fog.md
const EFFECT_UNITS = 5.4;
export const REC = W / 814;
export const BG_SCALE = 920 / 814;

// quake,<mode>[,S|M|L[,H|V]] (CommandUtil.Quake, CardQuakeController; docs/client-spec.md sections 1 and 7): the
// controller's Animator plays a clip (ui/anims/CardQuake_*.json, tools/extract_ui_anims.py) that drives QuakeParam and
// QuakeParamSub; LateUpdate moves the card view (background, card and effects; the UI stays) by
// H: (QuakeParam * MagnitudeH, QuakeParamSub * MagnitudeV) * scale, V: (QuakeParamSub * MagnitudeH, QuakeParam * MagnitudeV) * scale
// in canvas units (the canvas matches width 1080: stage units). Values from adv_in_game_ui.prefab.
const QUAKE = { magH: 100, magV: 60, scale: { s: 0.6, m: 1.0, l: 1.5 },
                clip: { cardquake: 'normal', cardquakemiddle: 'middle', cardquakeloopon: 'loop_in', cardquakeloopoff: 'loop_out' } };

// character family of a model id: outfits share one (emilia_hood01 -> emilia); generic
// NPCs are their own (citizen_girl01 -> citizen_girl)
const NPC = /^(citizen|villager|yubisaki)_/;
export const family = id => (NPC.test(id) ? id.replace(/\d+$/, '') : id.match(/^[a-z]+/)[0]);
// LipMotion.CalcTalkTime: seconds of game time a text line moves the mouth (LIP_SPEED_VALUE 0.1 per character, at least
// LIP_TIME_MIN 0.5), divided by ADVPlayer.GetTimeScale (the speed mode's 5, or 1)
// Tear down any Web Audio / MediaStream / live-set hooks and immediately release the element's Chromium WebMediaPlayer.
export function releaseMedia(a) {
  if (!a) return;
  stopTrackingMedia(a);
  const rel = a.__release;
  a.__release = null;
  if (rel) { try { rel(); } catch {} }
  try { a.pause(); } catch {}
  a.onended = null;
  a.onerror = null;
  a.removeAttribute('src');
  try { a.load(); } catch {}
}

export const talkTime = (chars, timeScale = 1) => {
  const eff = chars * (getLang() !== 'ja' ? 0.45 : 1);
  return eff > 0 ? Math.max(eff * 0.1, 0.5) / timeScale : 0;
};

// Card placement on the 1080x1440 panel, calibrated against the recordings
// (Shion, prologue 4:24: eyes at 38% of the height). Model is drawn `height`
// px tall with its top edge at `top`.
const CARD = { centerX: W / 2, top: 155, height: 3276 };

// Character slots, read from the client: ui_charaposition.prefab's Animator (controller CharaPosition) has one constant
// clip per cast size setting Pos1-Pos5 (curve path hashes = CRC32 of the names). Chara1: Pos1 at x 0. Chara2: Pos1 and
// Pos2 at x -0.8 / +0.8, scale 0.6. Chara3: Pos1-Pos3 at x -1 / 0 / +1, scale 0.5. Every other slot is parked at x 15-27,
// off screen; there is no Chara4, so a fourth entry is never seen (calibration 9901 C11). ADVUtil.SetLive2D puts entry i
// on Pos<i+1>. [x in world units, scale] per slot.
const SLOTS = [null, [[0, 1]], [[-0.8, 0.6], [0.8, 0.6]], [[-1, 0.5], [0, 0.5], [1, 0.5]]];
// How the client's world maps onto the panel, fitted against real-client captures of calibration 9901 (S4, 2026-11-15;
// headless compare, scene correlation):
// bg / card - zoom of the background and of the characters about the panel centre, relative to the viewer's own
//   placement (fitted earlier on the くりあ recordings, an older client). The background-only line: 0.99 at 1/0.9, 0.64
//   at 1. Single cards: 0.92 / 0.96 (Subaru, Reinhard) at card zoom 1, so only the background zooms
// ppu - panel pixels per world unit (slot offsets); pivotY - the panel row a slot's scale is taken about. Grid on the
//   2- and 3-card lines 5-11: ppu 230/260/290 x pivot 600/720/840, then 250/265/275 x 690/720/750; best 265-275 at
//   720 (mean 0.836 vs 0.68 at the first guess), the panel centre
// (query parameters override them, for fitting: ?bgzoom=&cardzoom=&ppu=&pivot=)
const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
// bgx, bgy / cardx, cardy: shifts of the background / card layer in stage pixels (y down) after the zoom.
// Refitted 2026-11-17 against the real client with the scenario known (fidelity.js &fit=1, renders at the client's own
// 1080 x 1440 then scaled down; 32 frames of cl_cal_motions): background 1.1096 (was 1/0.9), card layer 1.002 and 5 px
// higher, 1 px right; scene correlation 0.963 -> 0.973, and on the held-out cl_mlong_x1 0.976
export const CLIENT_FRAME = { bg: num('bgzoom', 1.10961), card: num('cardzoom', 1.002), ppu: num('ppu', 270), pivotY: num('pivot', H / 2),
  bgx: num('bgx', 0), bgy: num('bgy', 0), cardx: num('cardx', 1), cardy: num('cardy', -5) };
// the story channel's phone captures (st_, normalize_recording.py): the tall screen draws the background 1.0645 times
// larger against the characters than the 3:4 one
export const ST_FRAME = { ...CLIENT_FRAME, bg: CLIENT_FRAME.bg * 1.0645 };
// the framing of a recording of the newer client
export const newerFrame = video => (/^st_/.test(video || '') ? ST_FRAME : CLIENT_FRAME);
export const KR_FRAME = { ...CLIENT_FRAME, bg: 1, card: 1, bgx: 0, bgy: 0, cardx: 0, cardy: 0 };
const MASK_SIZE = num('masksize', 256);

// Scene lighting, as the game's Live2D shader (Stella/Live2D Cubism/Rigel-Unlit) does it
// with the background's ADVLightingScriptableObject (clut/index.json). Backgrounds are not
// lit: their sprite shader reads none of the light, and unlit they match the recordings'
// side strips best (32 backgrounds: mean error 16.2 per pixel, 18.6 with the light blended in
// at the table's blendColor alpha, which the Live2D shader uses for its flow map instead)
//   colour  = LUT(texture colour)                     1024x32 strip, 32 blue slices
//   light   = mix(fadeColor, color, clamp(y * fade + offset) * colorScale) * scale
//   output  = sRGB(linear(colour) * light)            y: 0 at the bottom of the screen
// The game evaluates the light per vertex; here per pixel of the card layer.
// color / fadeColor are global shader colours (Shader.SetGlobalColor): the game renders in
// linear space, so Unity hands them to the shader linearised (linearColor below). Unconverted,
// night blue (024c: 0.33, 0.50, 1.0) came out grey: a face (139,153,193) where the game
// shows (84,128,236).
// _ViewportScaleY / _ViewportOffsetY are set at runtime (ColorShiftSetter); fitted on 92
// confident card lines over 32 backgrounds, by the mean colour of the character's top and
// bottom halves: error 10.5 at (0.7, 0) against 12.1 unconverted at the old (1.15, -0.22),
// lower for every LUT and both recording sources (night blue in the originals 21.7 -> 5.9)
export const VIEWPORT = [0.7, 0];
const linearColor = c => c.slice(0, 3).map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
const CARD_FRAG = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform sampler2D lut;
uniform highp vec4 inputSize;     // highp: shared with the vertex shader, or the program fails to link
uniform highp vec4 outputFrame;
uniform float screenH;
uniform vec3 color;
uniform vec3 fadeColor;
uniform float fade;
uniform float offset;
uniform float colorScale;
uniform float scale;
uniform vec2 viewport;             // _ViewportScaleY, _ViewportOffsetY
uniform float linearIn;            // 1: the card layer was drawn in linear light (?l2dlinear=1), back to sRGB first
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord);
  if (c.a <= 0.0) { gl_FragColor = c; return; }
  vec3 s = clamp(c.rgb / c.a, 0.0, 1.0);
  if (linearIn > 0.5) s = toSRGB(s);
  float b = s.b * 31.0, slice = floor(b);
  vec2 uv = vec2((s.r * 31.0 + 0.5) / 1024.0 + slice / 32.0, 1.0 - (s.g * 31.0 + 0.5) / 32.0);   // image rows run top-down
  vec3 graded = mix(texture2D(lut, uv).rgb, texture2D(lut, uv + vec2(1.0 / 32.0, 0.0)).rgb, b - slice);
  float y = (1.0 - (vTextureCoord.y * inputSize.y + outputFrame.y) / screenH) * viewport.x + viewport.y;
  vec3 light = mix(fadeColor, color, clamp(y * fade + offset, 0.0, 1.0) * colorScale) * scale;
  vec3 lit = toSRGB(toLinear(graded) * light);
  gl_FragColor = vec4(lit * c.a, c.a);
}`;

// profileset,<name> (ADVPlayer.SetPPSProfile): a global post-process volume over the scene, not over the UI.
// sepia is ImageEffectSepia (pps_profile_sepia: weight 0.829, colour 1 / 0.816 / 0.392; BT.709 luminance in gamma space,
// 3/255 against cl_lib_b07). negative is the curve fitted on the same capture's background strips (b, g, r), steeper
// than 1 - x. The other profiles (day, evening, battle, ...) differ by a few percent and are not drawn.
const PROFILE_FRAG = `
precision mediump float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform float negative;
void main() {
  vec4 c = texture2D(uSampler, vTextureCoord);
  if (c.a <= 0.0) { gl_FragColor = c; return; }
  vec3 x = clamp(c.rgb / c.a, 0.0, 1.0);
  vec3 sepia = mix(x, dot(x, vec3(0.2126729, 0.7151522, 0.0721750)) * vec3(1.0, 0.8160377, 0.3915094), 0.829);
  vec3 inverted = vec3(0.977, 0.975, 0.955) - vec3(1.099, 1.107, 1.089) * x;
  gl_FragColor = vec4(clamp(mix(sepia, inverted, negative), 0.0, 1.0) * c.a, c.a);
}`;

export class Stage {
  constructor(app) {
    this.app = app;
    this.root = new PIXI.Container();
    this.bgLayer = new PIXI.Container();
    this.bgEffectLayer = new PIXI.Container();    // persistent effects behind cards (e.g. adv_ef_invisible_big_dark_smoke)
    this.cardLayer = new PIXI.Container();
    this.movieLayer = new PIXI.Container();
    this.effectLayer = new PIXI.Container();      // screen effects over the scene, under the UI
    this.oneShots = new Set();                    // playfx effects running (FxEffect)
    this.quakeOffset = [0, 0];
    this.quakeClips = {};
    for (const c of ['normal', 'middle', 'loop_in', 'loop', 'loop_out']) {
      fetch(`/ui/anims/CardQuake_${c}.json`).then(r => r.json()).then(a => { this.quakeClips[c] = a; }).catch(() => {});
    }
    this.effectUnits = EFFECT_UNITS;
    this.root.addChild(this.bgLayer, this.bgEffectLayer, this.cardLayer, this.effectLayer, this.movieLayer);
    // every uniform must exist before the first render: Pixi binds the sampler set it sees then
    // (neutral until the lighting table loads: identity LUT, white light)
    const neutral = () => ({
      screenH: H, viewport: VIEWPORT, lut: this.lut('clut_nop'),
      color: [1, 1, 1], fadeColor: [1, 1, 1], fade: 1, offset: 0, colorScale: 1, scale: 1,
    });
    this.cardFilter = new PIXI.Filter(undefined, CARD_FRAG, neutral());
    this.cardLayer.filters = [this.cardFilter];
    // the filter's buffer covers the whole stage: sized from the layer's bounds, it took each model's bounds, which
    // pixi-live2d-display gives as the model's canvas, and cut off what is drawn above it (emilia_hood01's ears, 4011:33)
    this.cardLayer.filterArea = this.app.screen;
    // ?l2dlinear=1 (vite.config.js linearLive2D): the drawables write linear premultiplied colour, so the card layer's
    // buffer is half-float (8-bit linear would band the dark lines) and the filter converts back to sRGB first
    this.cardFilter.uniforms.linearIn = globalThis.__L2D_LINEAR ? 1 : 0;
    if (globalThis.__L2D_LINEAR) app.renderer.filter.texturePool.textureOptions = { type: PIXI.TYPES.HALF_FLOAT };
    this.bgName = null;
    this.bgLru = new Map();
    this.currentBgUrl = null;
    this.models = new Map();      // character id -> Live2DModel (cached)
    this.modelInstances = new Map();
    this.pinnedModels = new Set();
    this.castEpoch = 0;
    this.current = null;          // { id, model }: the first card on screen
    this.cast = [];               // every card on screen: { id, model, slot }
    this.castKey = '';
    this.blurFilter = new PIXI.filters.BlurFilter(0, 4);
    this.dimFilter = new PIXI.filters.ColorMatrixFilter();
    this.seLoops = [];
    this.seOneshot = new Set();
    this.setFraming(CLIENT_FRAME);
    this.loops = {};
    this.timeScale = 1;
    this.card = { ...CARD };      // default placement
    // per-character placement fitted against the recordings (detect.js); outfits share their family's
    this.placement = {};
    // per-model placement from the client (2026-11-18, viewer/tools/extract_placement.py): the card puts the model
    // under CH_top of AC_base_<id>.prefab, whose scale and position, with the model's canvas, give its size and place.
    // Used first; the fitted family placements only for a model without one. ?placesrc=fit uses the fitted ones.
    this.placementClient = {};
    this.lighting = {};
    const json = url => fetch(url).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
    this.ready = Promise.all([json('/live2d/placement.json'), json('/clut/index.json'), json('/bgfx/index.json'), json('/live2d/placement_client.json'), json('/bgm/loops.json')])
      .then(([p, l, fx, pc, loops]) => {
        this.placement = p; this.lighting = l; this.fxNames = new Set(fx); this.loops = loops || {}; this.setLighting(null);
        if (Q.get('placesrc') !== 'fit') this.placementClient = pc.models || {};
      });
    this.app?.view?.addEventListener?.('webglcontextrestored', () => {
      const activeIds = (this.cast || []).map(c => c.id);
      for (const m of this.modelInstances.values()) {
        try { if (!m.destroyed) m.destroy({ children: true, texture: true, baseTexture: true }); } catch {}
      }
      this.models.clear();
      this.modelInstances.clear();
      this.cardLayer.removeChildren();
      this.cast = [];
      this.current = null;
      this.castKey = '';
      if (activeIds.length) this.setCharacter(activeIds);
    });
    // background effects run on game time (the shared ticker carries the speed mode); playfx effects and quakes on
    // real time: the x5 recordings show a quake as long as at x1 (about 9 frames), so Unity's clock is not scaled
    PIXI.Ticker.shared.add(() => {
      const t = PIXI.Ticker.shared, real = t.deltaMS / (t.speed || 1) / 1000;
      this.fx?.update(t.deltaMS / 1000);
      this.effect?.update(t.deltaMS / 1000);
      for (const e of this.oneShots) if (!e.update(real)) { e.destroy(); this.oneShots.delete(e); }
      this.updateQuake(real);
    });
  }

  // ---- screen effects ---------------------------------------------------------
  // adv_ef_* prefabs (extract_bg_fx.py), e.g. the black fog closing in on a dying Subaru.
  // They are laid out in world units, EFFECT_UNITS to the screen's height, centred.
  // One keeps running while consecutive lines use it.
  // name: 'adv_ef_black_fog' or with an Animator state, 'adv_ef_black_fog:b'.
  // name: '<prefab>' or '<prefab>:<state letter>' (playfxstate). As in the client (probe_state, probe_state2, 2026-11-16): an
  // effect created by playfxstate starts in its default state whatever the trigger (a fresh trigger 1 never closed the fog,
  // nor did repeating it); a different trigger on a later line switches the running effect (0 -> 1 closes the black fog,
  // 0 -> 2 lifts it, 1 -> 0 reopens it slowly); the same trigger again changes nothing.
  async setEffect(name) {
    const [prefab, state] = (name || '').split(':');
    const [curPrefab] = (this.effectName || '').split(':');
    if (name && prefab === curPrefab) {
      if (state && state !== this.effectState) {
        this.effectState = state;
        this.effectName = name;
        const def = await this.effectDef;
        if (def && this.effect && this.effectName === name) this.effect.setState(def, state);
      }
      return;
    }
    if ((name || null) === (this.effectName || null)) return;
    this.effectName = name;
    this.effectState = state || null;
    this.effect?.destroy();
    this.effect = null;
    if (!name) return;
    this.effectDef = fetch(`/bgfx/${prefab}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const def = await this.effectDef;
    if (!def || prefab !== (this.effectName || '').split(':')[0]) return;
    this.effect = new BackgroundFx(def, H / this.effectUnits, this.wideStage ? [-180, 0, 1440, H] : [0, 0, W, H], this.effectState);
    const targetLayer = /^adv_ef_invisible_(big_)?dark_smoke$/.test(prefab) ? this.bgEffectLayer : this.effectLayer;
    targetLayer.addChild(this.effect.view);
  }

  // playfx,<prefab>: a one-shot effect (fx.js), centred on the card view; it runs until its systems are done. All of them,
  // flash02 included, are drawn under the UI: in cl_lib_b01 the buttons and the next bubble stay drawn over flash02's white
  // (the bubble is translucent, which is why a flash also brightens it in the recordings)
  async playFx(name) {
    const epoch = this.fxEpoch = this.fxEpoch || 0;
    const fx = await loadFx(name);
    if (!fx) return;
    const e = new FxEffect(fx.def, H / this.effectUnits, [W / 2, H / 2], fx.meshes);
    if (e.looping && this.fxEpoch !== epoch) { e.destroy(); return; }
    this.effectLayer.addChild(e.view);
    this.oneShots.add(e);
  }

  // Clear looping playfx effects (e.g. adv_ef_minya_preparation, adv_ef_premagic_*, adv_ef_on_fire) on line advance,
  // matching Unity's CardOutDestroy so they never bleed onto subsequent lines.
  clearLoopingFx() {
    this.fxEpoch = (this.fxEpoch || 0) + 1;
    for (const e of [...this.oneShots]) {
      if (e.looping) { e.destroy(); this.oneShots.delete(e); }
    }
  }

  clearFx() {
    this.fxEpoch = (this.fxEpoch || 0) + 1;
    for (const e of this.oneShots) e.destroy();
    this.oneShots.clear();
  }

  // ---- quake -----------------------------------------------------------------
  // mode: cardquake / cardquakemiddle / cardquakeloopon / cardquakeloopoff; scale S/M/L (default M); direction H/V
  // (default V for cardquakemiddle, else H): CommandUtil.GetDefaultScale / GetDefaultDirection
  quake(mode, scale, dir) {
    const clip = QUAKE.clip[(mode || '').trim().toLowerCase()];
    if (!clip) return;
    const k = QUAKE.scale[(scale || '').trim().toLowerCase()] ?? QUAKE.scale.m;
    dir = (dir || '').trim().toLowerCase() || (clip === 'middle' ? 'v' : 'h');
    if (clip === 'loop_out' && !this.quakeState) return;
    this.quakeState = { clip, t: 0, k, dir };      // PlayQuake: params zeroed, the trigger's clip from its start
  }

  updateQuake(dt) {
    const q = this.quakeState;
    if (!q) return;
    let a = this.quakeClips[q.clip];
    if (!a) return;                                 // still loading
    q.t += dt;
    if (q.t >= a.duration) {
      if (q.clip === 'loop_in' || q.clip === 'loop') {   // loop_in runs into the loop until cardquakeloopoff
        q.t = q.clip === 'loop' ? q.t % a.duration : q.t - a.duration;
        q.clip = 'loop';
        a = this.quakeClips.loop;
        if (!a) return;
      } else {
        this.quakeState = null;
        this.setQuakeOffset(0, 0);
        return;
      }
    }
    const at = attr => {
      const v = a.curves.find(c => c.attr === attr)?.values;
      if (!v?.length) return 0;
      const f = Math.min(v.length - 1, q.t * a.fps), i = Math.floor(f), j = Math.min(v.length - 1, i + 1);
      return v[i] + (v[j] - v[i]) * (f - i);
    };
    const p = at('QuakeParam'), sub = at('QuakeParamSub');
    const [x, y] = q.dir === 'v' ? [sub, p] : [p, sub];
    this.setQuakeOffset(x * QUAKE.magH * q.k, y * QUAKE.magV * q.k);
  }

  // anchoredPosition offset of the card view (y up)
  setQuakeOffset(dx, dy) {
    this.quakeOffset = [dx, dy];
    const f = this.frame || {};
    for (const [layer, ox, oy] of [[this.bgLayer, f.bgx, f.bgy], [this.bgEffectLayer, f.bgx, f.bgy], [this.effectLayer, f.bgx, f.bgy], [this.cardLayer, f.cardx, f.cardy]]) {
      layer.position.set(W / 2 + dx + (ox || 0), H / 2 - dy + (oy || 0));
    }
  }

  stopQuake() {
    this.quakeState = null;
    this.setQuakeOffset(0, 0);
  }

  // ---- background ----------------------------------------------------------
  refreshWideLayout() {
    this.refreshBgWidth();
    if (this.cardLayer) this.cardLayer.filterArea = this.app.screen;
    if (this.root.filters) this.root.filterArea = this.app.screen;
    for (const c of this.cast) this.place(c.model, c.id, c.slot, this.cast.length);
  }

  refreshBgWidth() {
    const s = this.bgSprite;
    if (!s || s.destroyed || !this.bgIsSquare) return;
    const wTarget = this.wideStage ? 1440 : W;
    s.width = wTarget * BG_SCALE;
    s.height = H * BG_SCALE;
    s.position.set((W - s.width) / 2, (H - s.height) / 2);
  }

  async setBackground(name) {
    if (!name || name === this.bgName) return;
    this.bgName = name;
    await this.ready;
    this.setLighting(name);
    const pic = name.startsWith('adv_pic_');
    const url = pic ? `/pic/${name}.png` : `/bg/${name}.png`;
    const [tex, fx] = await Promise.all([
      PIXI.Texture.fromURL(url).catch(() => null),
      this.fxNames.has(name) ? this.bgfxJson(name) : null,
    ]);
    if (name !== this.bgName) return;                  // superseded while loading
    this.fx?.destroy();
    this.fx = null;
    this.bgSprite = null;
    this.bgLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    if (!tex) return;
    this.currentBgUrl = url;
    this.bgLru.delete(url);
    this.bgLru.set(url, tex);
    while (this.bgLru.size > MAX_BG_TEXTURES) {
      const oldestKey = this.bgLru.keys().next().value;
      if (oldestKey === this.currentBgUrl) break;
      const oldTex = this.bgLru.get(oldestKey);
      this.bgLru.delete(oldestKey);
      if (oldTex && oldTex !== tex && !oldTex.destroyed) oldTex.destroy(true);
    }
    setAmbientBg(url);
    if (pic) {
      this.bgIsSquare = false;
      // anime pictures (adv_pic_*) are framed like the anime clips: a square on black, tagged
      this.bgLayer.addChild(new PIXI.Graphics().beginFill(0).drawRect(-180, 0, 1440, H).endFill(), ...this.clipFrame(tex));
      return;
    }
    // the square texture is stretched to the screen's aspect with 13% overscan,
    // centred: fitted against the recordings (920x1220 in the 814x1080 panel,
    // backstreet and forest frames both, corr 0.92 / 0.83)
    const s = new PIXI.Sprite(tex);
    this.bgSprite = s;
    this.bgIsSquare = !name.startsWith('adv_still_');
    if (this.bgIsSquare) {
      this.refreshBgWidth();
    } else {
      s.width = W * BG_SCALE;
      s.height = H * BG_SCALE;
      s.position.set((W - s.width) / 2, (H - s.height) / 2);
    }
    this.bgLayer.addChild(s);
    // the prefab's particle systems / shader quads, laid over the quad (1 unit = its width)
    if (fx) {
      this.fx = new BackgroundFx(fx, s.width, [s.x, s.y, s.width, s.height]);
      this.bgLayer.addChild(this.fx.view);
    }
  }


  // neighbouring pixels jump between LUT slices, so mipmaps would blur the lookup
  lut(name) {
    return PIXI.Texture.from(`/clut/${name}.png`, { mipmap: PIXI.MIPMAP_MODES.OFF, scaleMode: PIXI.SCALE_MODES.LINEAR, wrapMode: PIXI.WRAP_MODES.CLAMP });
  }

  // ColorShiftSetter: CLUT_<background>, else CLUT_nop (m_reverse swaps _GlobalColor and _GlobalFadeColor)
  setLighting(bg) {
    const l = this.lighting[bg?.toLowerCase()] || this.lighting.nop;
    if (!l) return;
    const col = l.reverse ? l.fadeColor : l.color;
    const fadeCol = l.reverse ? l.color : l.fadeColor;
    const u = {
      lut: this.lut(l.lut || 'clut_nop'), color: linearColor(col), fadeColor: linearColor(fadeCol),
      fade: l.fade, offset: l.offset, colorScale: l.colorScale, scale: l.scale,
    };
    Object.assign(this.cardFilter.uniforms, u);
  }

  // Models whose .moc3 defaults an option parameter to 1.0 while the client AnimatorController's option layer
  // defaults to *_off (subaru_quest01 wings, subaru_robe01 hood during non-idle acts, elsa_magical01 wings).
  static DEFAULT_OPTIONS = {
    subaru_quest01: ['AC_subaru_quest01_face_option06_off'],
    subaru_robe01:  ['AC_subaru_robe01_face_option05_off'],
    elsa_magical01: ['AC_elsa_magical01_option02_off'],
  };

  // ---- characters ----------------------------------------------------------
  // copy: the nth extra instance of the same model, for a cast that names it more than once (three dog beasts side by side)
  async model(id, copy = 0) {
    const key = copy ? `${id}#${copy}` : id;
    if (this.models.has(key)) {
      const existing = this.models.get(key);
      this.models.delete(key);
      this.models.set(key, existing);
      return existing;
    }
    const promise = Live2DModel.from(`/live2d/${id}/${id}.model3.json`, { autoInteract: false, autoUpdate: true })
      .then(async m => {
        m.animator = new Animator(m, id);
        m.animator.timeScale = this.timeScale;     // the speed mode's Time.timeScale, also for a model loaded after it was set
        // clipping masks (eyes, irises, mouth are drawn through them): pixi-live2d-display renders them into a
        // 256 x 256 buffer, which blurs those edges (?masksize= overrides, for fitting)
        m.internalModel.renderer?.setClippingMaskBufferSize?.(MASK_SIZE);
        this.rebindHeap(m);
        const defOpts = Stage.DEFAULT_OPTIONS[id];
        if (defOpts) await Promise.all(defOpts.map(o => m.animator.playOption(o, 0)));
        this.modelInstances.set(key, m);
        m.once('destroy', () => { if (this.modelInstances.get(key) === m) this.modelInstances.delete(key); });
        this.pruneModels(new Set([key]));
        return m;
      })
      .catch(e => {
        if (this.models.get(key) === promise) this.models.delete(key);
        this.modelInstances.delete(key);
        console.warn('live2d', id, e);
        return null;
      });
    this.models.set(key, promise);
    return promise;
  }

  pruneModels(protectedKeys = null) {
    if (this.models.size <= MAX_CACHED_MODELS) return;
    const active = new Set((this.cast || []).map(c => c.model));
    for (const key of [...this.models.keys()]) {
      if (this.models.size <= MAX_CACHED_MODELS) break;
      if (protectedKeys?.has(key) || this.pinnedModels?.has(key)) continue;
      const m = this.modelInstances.get(key);
      if (!m || m.parent != null || active.has(m)) continue;
      this.models.delete(key);
      this.modelInstances.delete(key);
      const baseId = key.replace(/#\d+$/, '');
      const shared = [...this.models.keys()].some(k => k.replace(/#\d+$/, '') === baseId);
      if (!m.destroyed) m.destroy({ children: true, texture: !shared, baseTexture: !shared });
    }
  }

  // A model load can move the Cubism Core heap (Animator.heap): every model still on an older heap is given views on the
  // new one, or it stands still. The heap only grows, so the largest buffer is the current one.
  rebindHeap(m) {
    const live = LIVE_MODELS;                         // every Stage's (detection keeps one of its own)
    live.add(m);
    m.once('destroy', () => live.delete(m));
    let heap = null;
    for (const x of live) { const b = x.animator.heap(); if (!heap || b.byteLength > heap.byteLength) heap = b; }
    let n = 0;
    for (const x of live) if (x.animator.heap() !== heap) { x.animator.rebind(); n++; }
    if (n) console.warn(`Cubism heap grew to ${heap.byteLength >> 20} MB: ${n} model(s) moved onto it`);
  }

  get animator() { return this.current?.model?.animator; }

  // The scene's framing: the client's (CLIENT_FRAME, default) or the くりあ recordings' (KR_FRAME). The background and
  // its effects zoom with frame.bg, the characters with frame.card, both about the panel centre.
  setFraming(frame) {
    this.frame = frame;
    for (const [layer, z] of [[this.bgLayer, frame.bg], [this.bgEffectLayer, frame.bg], [this.effectLayer, frame.bg], [this.cardLayer, frame.card]]) {
      layer.pivot.set(W / 2, H / 2);
      layer.scale.set(z);
    }
    this.setQuakeOffset(...this.quakeOffset);
    for (const c of this.cast) this.place(c.model, c.id, c.slot, this.cast.length);
  }

  // ids: one id, a list (the line's `character` entries, as the client shows them all), or null for nobody
  async setCharacter(ids, fromSwap = false) {
    ids = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
    const key = ids.join('\n');
    if (key === this.castKey) return;
    const epoch = fromSwap ? this.castEpoch : ++this.castEpoch;
    await this.ready;
    if (epoch !== this.castEpoch) return;
    const requestedKeys = new Set(ids.map((id, i) => {
      const copy = ids.slice(0, i).filter(x => x === id).length;
      return copy ? `${id}#${copy}` : id;
    }));
    for (const k of requestedKeys) this.pinnedModels.add(k);
    try {
      const models = await Promise.all(ids.map((id, i) => this.model(id, ids.slice(0, i).filter(x => x === id).length)));
      if (epoch !== this.castEpoch) return;
      this.cardLayer.removeChildren();
      this.castKey = key;
      const before = new Set((this.cast || []).map(c => c.model));
      this.cast = ids.map((id, slot) => ({ id, model: models[slot], slot })).filter(c => c.model && !c.model.destroyed);
      // a card that comes on starts in the controller's default state, the idle loop; one that stays keeps its motion
      for (const c of this.cast) if (!before.has(c.model)) c.model.animator?.idle();
      this.current = this.cast[0] || null;
      for (const c of this.cast) {
        if (c.slot >= 3) continue;                       // Pos4/Pos5: parked off screen
        this.place(c.model, c.id, c.slot, ids.length);
        this.cardLayer.addChild(c.model);
      }
    } finally {
      for (const k of requestedKeys) this.pinnedModels.delete(k);
    }
    this.pruneModels(requestedKeys);
  }

  // A fresh instance of a model. After many renders an instance can silently stop updating
  // its drawn pose (seen in long detection runs: every motion rendered identically).
  async reloadCharacter(id) {
    const old = this.models.get(id);
    this.models.delete(id);
    this.modelInstances.delete(id);
    if (this.current?.id === id) { this.cardLayer.removeChildren(); this.current = null; this.cast = []; this.castKey = ''; }
    (await old)?.destroy({ children: true });      // textures stay cached for the new instance
    await this.setCharacter(id);
  }

  // Switching characters, as in the recordings (02 11:51.7, ton01 -> emilia01): the old card
  // and the screen dissolve into the blurred background (2 frames), that holds for
  // ~0.3 s, then the new card fades in as the blur clears (~0.13 s). Game time.
  // A background change set with deferBackground() is made inside the same dissolve, forcing it when the cast stays: the client
  // dims and blurs the picture, holds, then brings the new background back with the cards (cal_cards 13->14, 15->16: 0.9-1.1 s
  // from line to line against 0.4-0.5 s without the change).
  deferBackground(name) { this.pendingBg = name; }

  // An empty, black stage: no background, cards, effects or clip (play mode, before a new section or start point, so the
  // previous one's picture does not show between the title card and the first line). A background still loading is dropped
  // when it arrives (setBackground checks bgName).
  // the scene's colour profile: 'sepia', 'negative', or anything else for none
  setProfile(name) {
    const on = name === 'sepia' || name === 'negative';
    if (!on) { this.root.filters = null; return; }
    this.profileFilter ??= new PIXI.Filter(undefined, PROFILE_FRAG, { negative: 0 });
    this.profileFilter.uniforms.negative = name === 'negative' ? 1 : 0;
    this.root.filterArea = this.app.screen;
    this.root.filters = [this.profileFilter];
  }

  destroyPressCard() {
    const p = this.pressCard;
    this.pressCard = null;
    if (!p) return;
    if (p.card && !p.card.destroyed) p.card.destroy({ children: true });
    p.shot?.destroy(true);
  }

  clear() {
    this.castEpoch++;
    this.setProfile(null);
    this.pendingBg = null;
    this.bgName = null;
    this.fx?.destroy();
    this.fx = null;
    this.destroyPressCard();
    this.bgLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    this.bgLayer.filters = null;
    this.cardLayer.removeChildren();
    this.cardLayer.alpha = 1;
    this.effectLayer.alpha = 1;
    this.cast = [];
    this.current = null;
    this.castKey = '';
    this.setLighting(null);
    this.setEffect(null);
    this.clearFx();
    this.stopMovie();
  }

  // onSet: called once the new cast is set, before it fades in: the line's motions start with the card, as the client passes
  // them with it (ADVUtil.SetLive2D(character, motion)); returns whether it was called (an unchanged cast with no background
  // to dissolve returns at once)
  async swapCharacter(id, onSet = null) {
    const key = (Array.isArray(id) ? id : [id]).filter(Boolean).join('\n');
    const bg = this.pendingBg;
    this.pendingBg = null;
    if (key === this.castKey && !bg) return false;
    if (Array.isArray(id) && !id.length) id = null;
    const epoch = ++this.castEpoch;
    const blur = this.blurFilter;
    blur.blur = 0;
    this.bgLayer.filters = [blur];
    const BLUR = 24;
    await this.tween(67, k => { if (epoch === this.castEpoch) { blur.blur = BLUR * k; this.cardLayer.alpha = 1 - k; } });
    if (epoch !== this.castEpoch) { this.bgLayer.filters = null; this.cardLayer.alpha = 1; return false; }
    await Promise.all([this.tween(300, () => {}), bg ? this.setBackground(bg) : null,
      ...(Array.isArray(id) ? id : [id]).filter(Boolean).map(i => this.model(i))]);
    if (epoch !== this.castEpoch) { this.bgLayer.filters = null; this.cardLayer.alpha = 1; return false; }
    if (key === this.castKey) this.castKey = null;                  // a forced dissolve sets the same cast again
    await this.setCharacter(id, true);
    if (epoch !== this.castEpoch) { this.bgLayer.filters = null; this.cardLayer.alpha = 1; return false; }
    onSet?.();
    await this.tween(133, k => { if (epoch === this.castEpoch) { blur.blur = BLUR * (1 - k); this.cardLayer.alpha = k; } });
    if (epoch !== this.castEpoch) { this.bgLayer.filters = null; this.cardLayer.alpha = 1; return false; }
    this.bgLayer.filters = null;
    this.cardLayer.alpha = 1;
    return !!onSet;
  }

  // Dialogue choice (CardBehaviour, driven by the slider): on press the scene shrinks into a
  // white-framed card over the blurred, darkened background; on selection the card drops
  // away and the screen stays blurred and empty until the next line brings the card back.
  // Geometry from the recordings (02 10:00.2): the card shows panel rows 188-1005 at 0.661,
  // framed at x 140, y 360 (814x1080 panel px).
  async cardPress() {
    this.destroyPressCard();
    const shot = PIXI.RenderTexture.create({ width: W, height: H });
    this.app.renderer.render(this.root, { renderTexture: shot });
    const k = 0.661, top = 188 * REC, rows = 817 * REC;
    const card = new PIXI.Container();
    const frame = new PIXI.Graphics().beginFill(0xffffff, 0.9).drawRect(-6, -6, W * k + 12, rows * k + 12).endFill();
    const pic = new PIXI.Sprite(new PIXI.Texture(shot.baseTexture, new PIXI.Rectangle(0, top, W, rows)));
    pic.scale.set(k);
    card.addChild(frame, pic);
    card.pivot.set(W * k / 2, rows * k / 2);
    card.position.set(W / 2, 360 * REC + rows * k / 2);
    this.pressCard = { card, shot, prevFilters: this.bgLayer.filters };
    const blur = this.blurFilter, dim = this.dimFilter;
    blur.blur = 0;
    dim.brightness(1, false);
    this.bgLayer.filters = [blur, dim];
    this.cardLayer.alpha = 0;
    this.effectLayer.alpha = 0;
    this.root.addChild(card);
    await this.tween(100, t => {
      if (this.pressCard?.card !== card || card.destroyed) return;
      blur.blur = 24 * t;
      dim.brightness(1 - 0.4 * t, false);
      card.scale.set(1 / k + (1 - 1 / k) * t);
    });
  }

  // the press undone (play mode: a choice let go of with no option selected, or cancelled by dragging up): the card grows
  // back into the scene as the blur clears, and the scene is as it was
  async cardUnpress() {
    const p = this.pressCard;
    if (!p) return;
    this.pressCard = null;
    const [blur, dim] = this.bgLayer.filters || [];
    const k = 0.661;
    await this.tween(100, t => {
      if (p.card.destroyed) return;
      if (blur) blur.blur = 24 * (1 - t);
      dim?.brightness?.(0.6 + 0.4 * t, false);
      p.card.scale.set(1 + (1 / k - 1) * t);
    });
    this.bgLayer.filters = p.prevFilters || null;
    this.cardLayer.alpha = this.effectLayer.alpha = 1;
    if (!p.card.destroyed) p.card.destroy({ children: true });
    p.shot.destroy(true);
  }

  // the card falls toward the chosen side and fades (02 10:00.5-10:00.6)
  async cardDrop(side) {
    const p = this.pressCard;
    if (!p) return;
    this.pressCard = null;
    const x0 = p.card.x, y0 = p.card.y, dir = side ? 1 : -1;
    const run = this.tween(200, t => {
      if (p.card.destroyed) return;
      p.card.position.set(x0 + dir * 60 * t, y0 + 40 * t);
      p.card.rotation = dir * 0.06 * t;
      p.card.alpha = 1 - t;
    }).then(() => {
      if (!p.card.destroyed) p.card.destroy({ children: true });
      p.shot.destroy(true);
      if (this.cardDropping === run) this.cardDropping = null;
    });
    this.cardDropping = run;
    await run;
  }

  // the next line brings the card back as the blur clears (02 10:04.0), with its own
  // character if it changes
  async cardReturn(id) {
    if (this.pressCard) await this.cardDrop(0);
    else if (this.cardDropping) await this.cardDropping;
    if (id !== undefined && (this.current?.id ?? null) !== (id ?? null)) await this.setCharacter(id);
    const [blur, dim] = (this.bgLayer.filters || []).slice(-2);
    await this.tween(133, t => {
      if (blur) blur.blur = 24 * (1 - t);
      dim?.brightness?.(0.6 + 0.4 * t, false);
      this.cardLayer.alpha = this.effectLayer.alpha = t;
    });
    this.bgLayer.filters = null;
  }

  tween(ms, f) {
    return new Promise(resolve => {
      let t = 0;
      const step = () => {
        t += PIXI.Ticker.shared.deltaMS;
        if (skipping()) t = ms;                        // fast-forward (clock.js): straight to the end
        const k = ms > 0 ? Math.min(1, t / ms) : 1;
        f(k);
        if (t >= ms) { PIXI.Ticker.shared.remove(step); resolve(); }
      };
      PIXI.Ticker.shared.add(step);
    });
  }

  // a model in slot `slot` of an n-card cast: its single-card placement, scaled by the slot's scale about
  // (panel centre, pivotY) and moved by the slot's x offset (with optional per-n multi-card overrides)
  place(m = this.current?.model, id = this.current?.id, slot = 0, n = 1) {
    if (!m) return;
    const c = this.placementClient[id] || this.placement[family(id)] || this.card;
    const [x, s] = SLOTS[Math.min(Math.max(n, 1), 3)][slot] || [16, 1];
    const f = this.frame;
    const ov = n > 1 && c.multi?.[n];
    const wideMulti = this.wideStage && n > 1;
    const xEff = wideMulti ? x * (n === 2 ? 1.35 : 1.32) : x;
    const sEff = wideMulti ? s * (n === 2 ? 1.18 : 1.16) : s;
    const height = ov ? (wideMulti ? ov.height * 1.12 : ov.height) : c.height * sEff;
    const top = ov ? (wideMulti ? f.pivotY + (ov.top - f.pivotY) * 1.12 : ov.top) : f.pivotY + (c.top - f.pivotY) * sEff;
    const cx = ov ? W / 2 + xEff * f.ppu : W / 2 + (c.centerX - W / 2) * sEff + xEff * f.ppu;
    m.scale.set(height / m.internalModel.originalHeight);
    m.anchor.set(0.5, 0);
    m.position.set(cx, top);
  }

  // the card a motion belongs to (slot when given and matching, else AC_<id>_..., else the first one)
  cardFor(name, slot = null) {
    const low = (name || '').trim().toLowerCase();
    if (slot != null && this.cast[slot]) {
      const c = this.cast[slot];
      if (!low || low.startsWith(`ac_${c.id.toLowerCase()}_`)) return c;
    }
    return this.cast.find(c => low.startsWith(`ac_${c.id.toLowerCase()}_`)) || this.current;
  }

  // one character's motion entry: names separated by commas, each to its layer (Motion.PlayMotion; the face layer is
  // cleared first and set again only by a face_* name in the entry)
  // the option names of a motion entry alone (player.js plays them on every line, beside whatever act it chose)
  playOptions(entry, slot = null) {
    for (const n of (entry || '').split(',').map(s => s.trim()).filter(s => /option/i.test(s)))
      this.cardFor(n, slot)?.model?.animator?.playOption(n);
  }

  playMotion(name, slot = null) {
    if (!name) return;
    const names = name.split(',').map(s => s.trim()).filter(Boolean);
    const anim = this.cardFor(names[0], slot)?.model?.animator;
    if (!anim) return;
    const hasFace = names.some(n => /_face_/i.test(n) && !/option/i.test(n));
    const hasAct = names.some(n => !/_face_/i.test(n) && !/option/i.test(n));
    if (!hasFace && hasAct) anim.clearFace?.();
    for (const n of names) {
      if (/option/i.test(n)) anim.playOption(n);          // the option layer (live2d_motion.js), never cleared
      else if (/_face_/i.test(n)) anim.playFace(n);
      else anim.play(n);
    }
  }

  // unvoiced speech: LipMotion.PlayForText talks for CalcTalkTime = max(chars*0.1, 0.5) / ADVPlayer.GetTimeScale seconds
  // of game time (WaitForSeconds): the speed mode's time scale divides it, so at x5 the mouth moves a fifth as long
  talkText(chars, id = null, slot = null) {
    const c = (slot != null && this.cast[slot]) ? this.cast[slot]
      : (id ? this.cast.find(x => x.id === id) : this.current);
    c?.model?.animator?.startTalk(talkTime(chars, this.timeScale || 1));
  }

  // ---- anime clips -----------------------------------------------------------
  // geometry [size, top]: the clip square's displayed size and top edge in the
  // 814x1080 recording panel (match_movies.py), scaled by REC.
  playMovie(name, geometry, onEnd) {
    this.stopMovie();
    const video = document.createElement('video');
    video.src = `/movie/${name}.webm`;
    video.playsInline = true;
    const black = new PIXI.Graphics().beginFill(0).drawRect(-180, 0, 1440, H).endFill();
    const frame = this.clipFrame(PIXI.Texture.from(video, { resourceOptions: { autoPlay: false } }), geometry);
    this.movieSprite = frame[0];
    this.movieLayer.addChild(black, ...frame);
    video.onended = () => { this.stopMovie(); onEnd?.(); };
    playMedia(video).catch(() => onEnd?.());
    this.movie = video;
    this.onMovieChange?.();
    return video;
  }

  // a square clip or picture at its recording geometry, with the "ANIME" tag
  // (Card/.../img_anime: ic_anim_tag at 1.5x) in its top-left corner
  clipFrame(tex, geometry) {
    const s = new PIXI.Sprite(tex);
    const [rawSize, top] = geometry || [814, 133];
    const size = this.narrowStage ? rawSize * (810 / W) : rawSize;
    s.width = s.height = size * REC;
    s.position.set((W - size * REC) / 2, top * REC);
    const tag = PIXI.Sprite.from('/ui/ic_anim_tag.png');
    tag.scale.set(0.75 * REC);
    tag.position.set(s.x + 10, s.y + 10);
    return [s, tag];
  }

  // comparison: hold the playing clip on its frame at t seconds (drawn), returning a
  // function that lets it play on; timers are too coarse in a hidden page to catch it
  async holdMovie(t) {
    const v = this.movie;
    if (!v) return null;
    stopTrackingMedia(v);
    v.pause();
    v.currentTime = t;
    await new Promise(r => v.addEventListener('seeked', r, { once: true }));
    this.movieSprite.texture.baseTexture.resource.update();
    this.app.render();
    return () => playMedia(v).catch(() => {});
  }

  stopMovie() {
    if (this.movie) { releaseMedia(this.movie); this.movie = null; }
    if (this.movieSprite) { this.movieSprite.texture?.destroy(true); this.movieSprite = null; }
    for (const c of this.movieLayer.removeChildren()) {
      if (!c.destroyed) c.destroy({ children: true });
    }
    this.onMovieChange?.();
  }

  // ---- preloading (play mode: Player.preload, a few lines ahead) -----------------------------------------
  bgfxJson(name) {
    const cache = this.bgfxCache ||= new Map();
    if (!cache.has(name)) cache.set(name, fetch(`/bgfx/${name}.json`).then(r => r.json()).catch(() => null));
    return cache.get(name);
  }

  // the texture lands in Pixi's cache (Texture.fromURL), so setBackground finds it loaded
  async preloadBackground(name) {
    if (!name) return;
    await this.ready;
    PIXI.Texture.fromURL(name.startsWith('adv_pic_') ? `/pic/${name}.png` : `/bg/${name}.png`).catch(() => null);
    if (this.fxNames?.has(name)) this.bgfxJson(name);
  }

  // an audio element buffering ahead; takeAudio hands it out once (an element plays once, and a voice's is wired to its analyser)
  preloadAudio(url) {
    if (ANDROID) return;
    const cache = this.audioCache ||= new Map();
    if (cache.has(url)) return;
    const a = new Audio();
    a.preload = 'auto';
    a.src = url;
    cache.set(url, a);
    while (cache.size > 20) {
      const k = cache.keys().next().value;
      const old = cache.get(k);
      cache.delete(k);
      releaseMedia(old);
    }
  }

  takeAudio(url) {
    const a = this.audioCache?.get(url);
    if (!a) return new Audio(url);
    this.audioCache.delete(url);
    return a;
  }

  // ---- audio -------------------------------------------------------------------
  retryPendingBgm() {
    const name = this.pendingBgm;
    if (!name || this.bgm) return;
    this.pendingBgm = null;
    this.playBgm(name);
  }

  playBgm(name) {
    if (!name) return;
    if (name === this.bgmName && this.bgm) return;
    this.bgmName = name;
    this.pendingBgm = null;
    releaseMedia(this.bgm);
    const a = this.takeAudio(`/bgm/${name}.ogg`);
    a.volume = 0.5;
    a.addEventListener('timeupdate', () => {
      const loop = this.loops?.[name];
      if (this.bgm === a && loop && a.currentTime >= loop.end - 0.05) a.currentTime = loop.start;
    });
    a.addEventListener('ended', () => {
      if (this.bgm !== a) return;
      const loop = this.loops?.[name];
      a.currentTime = loop ? loop.start : 0;
      playMedia(a, { retryOnGesture: true }).catch(() => {});
    });
    const failBgm = () => {
      if (this.bgm === a) {
        this.bgm = null;
        this.bgmName = null;
      }
      releaseMedia(a);
    };
    a.addEventListener('error', () => {
      console.error('AUDIO_ERR bgm', name, a.error?.code, a.error?.message || '');
      failBgm();
    }, { once: true });
    playMedia(a, { retryOnGesture: true }).catch(err => {
      if (err?.name !== 'AbortError') console.error('AUDIO_PLAY_ERR bgm', name, err?.name || err);
      const wasActive = this.bgm === a;
      failBgm();
      if (wasActive && err?.name === 'NotAllowedError') {
        this.pendingBgm = name;
        const retry = () => {
          window.removeEventListener('pointerdown', retry, true);
          window.removeEventListener('keydown', retry, true);
          this.retryPendingBgm();
        };
        window.addEventListener('pointerdown', retry, true);
        window.addEventListener('keydown', retry, true);
      }
    });
    this.bgm = a;
  }

  // ADV sound effects (se on a line, detect_sfx.py): one-shots play over each other; a
  // *_loop effect (ambience, a carriage) loops until the stopse command
  playSe(name, volume = 0.6) {
    const a = this.takeAudio(`/se/${name}.ogg`);
    a.volume = volume;
    a.loop = name.endsWith('_loop');
    if (a.loop) {
      this.seLoops.push(a);
      const cleanupLoop = () => {
        const i = this.seLoops.indexOf(a);
        if (i >= 0) this.seLoops.splice(i, 1);
        releaseMedia(a);
      };
      a.addEventListener('error', cleanupLoop, { once: true });
      playMedia(a, { retryOnGesture: true, onResumeError: cleanupLoop }).catch(cleanupLoop);
    } else {
      this.seOneshot.add(a);
      const cleanup = () => { this.seOneshot.delete(a); releaseMedia(a); };
      a.addEventListener('ended', cleanup, { once: true });
      a.addEventListener('error', cleanup, { once: true });
      playMedia(a, { onResumeError: cleanup }).catch(cleanup);
    }
  }

  stopSe() {
    for (const a of this.seLoops || []) releaseMedia(a);
    this.seLoops = [];
    for (const a of this.seOneshot || []) releaseMedia(a);
    this.seOneshot?.clear();
  }

  // stopbgm fades the music out (AudioManager.StopBGM(fade = 1)) on wall-clock time so
  // pausing PIXI tickers during full-screen movies never leaves BGM playing at full volume.
  stopBgm(fade = 1) {
    const a = this.bgm;
    this.bgm = null; this.bgmName = null; this.pendingBgm = null;
    if (!a) return;
    if (!(fade > 0)) { releaseMedia(a); return; }
    const v0 = a.volume;
    const ms = fade * 1000;
    const t0 = performance.now();
    const id = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      try { a.volume = v0 * (1 - k); } catch {}
      if (k >= 1) {
        clearInterval(id);
        releaseMedia(a);
      }
    }, 30);
    const prevRelease = a.__release;
    a.__release = () => {
      clearInterval(id);
      prevRelease?.();
    };
  }

  // A voice's level for lip sync (RMS over the last 512 samples; 0 once paused). On Android WebView, captureStream()
  // can mute or stall HTMLAudioElement output, so mobile uses a lightweight rhythm while the audio element plays.
  voiceMeter(a) {
    const rhythm = () => (!a || a.paused || a.ended ? 0 : 0.14 + 0.09 * Math.abs(Math.sin(performance.now() * 0.018)));
    if (ANDROID) return rhythm;
    let an = null, buf = null, src = null, stream = null, released = false;
    try {
      const ctx = this.audioCtx ||= new AudioContext({ latencyHint: 'playback' });
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (typeof a.captureStream !== 'function' && ctx.state !== 'running') return rhythm;
      an = ctx.createAnalyser();
      an.fftSize = 512;
      buf = new Float32Array(an.fftSize);
      const onPlaying = () => {
        if (released || src) return;
        try {
          const s = a.captureStream();
          if (!s.getAudioTracks().length) return;
          stream = s;
          src = ctx.createMediaStreamSource(s);
          src.connect(an);
        } catch { /* no level */ }
      };
      if (typeof a.captureStream === 'function') {
        // the stream has its audio track once the element plays
        a.addEventListener('playing', onPlaying, { once: true });
      } else {
        src = ctx.createMediaElementSource(a);
        src.connect(an); an.connect(ctx.destination);
      }
      const prevRelease = a.__release;
      a.__release = () => {
        released = true;
        a.removeEventListener('playing', onPlaying);
        if (src) { try { src.disconnect(); } catch {} src = null; }
        if (an) { try { an.disconnect(); } catch {} an = null; }
        if (stream) {
          for (const t of stream.getTracks()) { try { t.stop(); } catch {} }
          stream = null;
        }
        prevRelease?.();
      };
    } catch { return rhythm; }
    return () => {
      if (released || a.paused || !src || !an) return 0;
      an.getFloatTimeDomainData(buf);
      let rms = 0;
      for (const v of buf) rms += v * v;
      return Math.sqrt(rms / buf.length);
    };
  }

  stopVoice() {
    const a = this.voice;
    this.voice = null;
    const fin = this.voiceFinish;
    this.voiceFinish = null;
    if (fin) fin(0);
    if (a) releaseMedia(a);
  }

  // returns a promise that resolves when the voice ends (or immediately if missing)
  playVoice(clip) {
    this.stopVoice();
    if (!clip) return Promise.resolve(0);
    const a = this.takeAudio(`/voice/${clip}.ogg`);
    this.voice = a;
    // voice RMS feeds the game's LipSync filter (live2d_motion.js) via the talk layer
    const meter = this.voiceMeter(a);
    const level = () => (this.voice !== a || !meter ? 0 : meter());
    const anim = this.animator;
    return new Promise(resolve => {
      let settled = false;
      let watchdog = null;
      const armWatchdog = ms => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          if (!settled && a.paused) { done(0); return; }
          if (!settled && !a.ended && isFinite(a.duration) && a.currentTime < a.duration - 0.1) {
            armWatchdog(5000);
          } else {
            done(a.duration || 0);
          }
        }, ms);
      };
      const done = d => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        if (this.voiceFinish === done) this.voiceFinish = null;
        if (this.voice === a) this.voice = null;
        if (anim?.voiceLevel === level) anim.stopTalk();
        releaseMedia(a);
        resolve(d);
      };
      this.voiceFinish = done;
      armWatchdog(30000);
      a.addEventListener('loadedmetadata', () => {
        if (!settled && isFinite(a.duration) && a.duration > 0) armWatchdog((a.duration + 6) * 1000);
      }, { once: true });
      a.addEventListener('abort', () => done(0), { once: true });
      a.onended = () => done(a.duration || 0);
      a.onerror = () => { console.error('AUDIO_ERR voice', clip, a.error?.code); done(0); };
      playMedia(a, { onResumeError: () => done(0) })
        .then(() => { if (!settled && this.voice === a) anim?.startTalk(null, level); })
        .catch(() => done(0));
    });
  }

  playVoiceCue(cue) {
    this.stopVoice();
    if (!cue) return;
    const a = this.takeAudio(`/voice/${cue}.ogg`);
    this.voice = a;
    const cleanup = () => { if (this.voice === a) this.voice = null; releaseMedia(a); };
    a.onended = cleanup;
    a.onerror = cleanup;
    playMedia(a, { onResumeError: cleanup }).catch(cleanup);
  }

  // the speed mode scales the game's clock (text, waits, motions, effects); clips, music,
  // voices and sound effects play at their own speed, as in straightbet's x5 recordings
  // (clips run their full length, and voices and music fingerprint at x1)
  setTimeScale(s) {
    this.timeScale = s;
    PIXI.Ticker.shared.speed = s;
    for (const p of this.models.values()) p.then(m => { if (m) m.animator.timeScale = s; });
  }
}
