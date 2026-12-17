// ADV commands: the per-line command[0..2] strings, run as the client does (docs/client-spec.md sections 1 and 2).
//
// Tokenising (CommandUtil.ExecCommand): the string is lower-cased, "<br>" becomes a newline, every double quote is deleted,
// it is split on newlines into commands and each command on commas; args[0] is the name (not trimmed, so " wait" does not
// match), the arguments are trimmed where they are parsed. Commands of one slot run one after the other, a blocking one
// (wipeout, wipein, wait, tap, cardout, an item cut-in) holds the rest and the phase. A name without a handler is ignored and the next
// command runs (the client's behaviour for an unknown name is not established; ignoring it is the safe reading).
//
// Slots (Director): 0 after the line's background / music / sound / characters are set and before the card comes in,
// 1 after the card is in and before the text, 2 when the text has finished typing and before the wait for the player.
// Nothing runs when a line is left. The player calls run(line, slot) at those moments. Slot 2 starts when the typing
// ends: the client's slot-2 cut-in in cl_lib_b00 (cutin|2) shows at 1.37 s on a 13-character line, and a slot-2
// `wait,N` makes the auto interval 0.101 x chars + N + 0.05 s on 178 library lines (docs/notes/v1-effects.md).
import * as PIXI from 'pixi.js';
import { everyTick, sleep, skipping } from './clock.js';
import { W, H, REC } from './stage.js';

export function parseCommand(cell) {
  if (!cell) return [];
  return cell.toLowerCase().replaceAll('<br>', '\n').replaceAll('"', '').split('\n').filter(l => l !== '').map(l => l.split(','));
}

// the line's profileset argument (the last one), or null. The client reads it from command[] as the line is set up
// (ADVPlayer.SetPPSProfile) and keeps the profile until another profileset; here it holds for its line, so every line
// under a profile names it (the published data does) and a jump into the middle of a flashback shows it.
export function profileOf(line) {
  let name = null;
  for (const cell of line.command || []) for (const a of parseCommand(cell)) if (a[0] === 'profileset') name = (a[1] || '').trim();
  return name;
}

// does any slot (or only `slot`) of the line hold command `name`
export function hasCommand(line, name, slot = null) {
  return (line.command || []).some((cell, i) => (slot == null || i === slot) && parseCommand(cell).some(a => a[0] === name));
}

// CommandUtil.WIPE_OUT_DEFAULT is fade_color_black; the textures (fade_color_*.png in the bundle) are 32x32 swatches of
// one colour (red, blue and yellow carry partial alpha; the colour is what the wipe uses)
const FADE_COLORS = { fade_color_black: 0x000000, fade_color_white: 0xffffff, fade_color_red: 0xea1919,
                      fade_color_blue: 0x1c86f3, fade_color_yellow: 0xf7d415 };

// The client's built-in side wipes (tools/extract_wipes.py -> public/ui/wipes.json): WipeAPI draws Resources/Prefabs/Transition/<name>, a
// full-screen image of the fade colour cut by a rule texture, cover(x) = clamp((rule(x) - 1 + p * (1 + 1/scale)) * scale, 0, 1). p runs
// 0 -> 1 over 0.65 s on wipeout and back on wipein (the curve is the client capture probe_wipe's). The recordings' mid-scene sweeps (in from
// the right, back out from the left, about 0.55 s of ramp) are this wipe_side_l. docs/client-spec.md, wipeout.
let WIPES = null;
const loadWipes = () => (WIPES ??= fetch('/ui/wipes.json').then(r => r.json()).catch(() => ({})));
const STRIPS = 135;                                   // columns drawn per frame (8 px at 1080)

// Item cut-in: playfx,adv_cutin_item<NNN> (docs/notes/d4-effects.md). The picture is the item's own PNG on the prefab's Quad; the prefab's
// ADV_cutin_in clip slides it in from x = -4 units to 0 in 0.5 s (cubic coefficients extracted by tools/extract_cutin.py, public/cutin/).
// Size and unit are fitted on 43 recordings of 7 items (the picture is centred, 0.40-0.44 of its 1024 px at 1/4 of the 814 px panel): the picture is
// 450 recording px wide and one world unit is 225 recording px. It stays until the next line starts (the recordings show it to the window's end);
// the out clip is not played because no playfxstate was found. It is drawn when the command runs: the recordings show the picture about 1.5 s
// after the typing ends, which the client does only with a `wait` before the command (the published data has none yet).
const CUTIN_PX = 450 * REC, CUTIN_UNIT = 225 * REC;
const CUTIN_AUTO_OUT = 3;                         // CutinManager.AUTO_OUT_TIME (dump.cs)

// playfxstate,<fx>,<n>: CommandUtil.PlayAnimFXState fires the Animator trigger named "<n>" (Int32.Parse, numeric only). The black fog's
// controller (adv_ef_black_fog.prefab) has Any State transitions on triggers "0" -> ADV_ef_black_fog_a (0.25 s blend), "1" -> _b
// (0.019 s), "2" -> _c (0.005 s); the default state is _a.
const fxState = n => String.fromCharCode(97 + Math.max(0, Math.min(25, n | 0)));

function cubicAt(keys, t) {
  let k = keys[0];
  for (const key of keys) if (key[0] <= t) k = key;
  const dt = t - k[0];
  return ((k[1] * dt + k[2]) * dt + k[3]) * dt + k[4];
}

export class CommandRunner {
  constructor(player) {
    this.player = player;
    this.wipe = { prefab: '', texture: '' };          // what the previous wipe set (wipein reuses it, CommandUtil.Wipe)
    this.wipeSeq = 0;
    this.layer = null;
    this.epoch = 0;                                   // counts lines: a delayed effect checks it
    this.junction = false;                            // View.mIsShowJunction: the choice UI shows the 分岐発生 telop
  }

  // the overlay lives between the card view and the UI: the recordings' wipe covers the background and character (and the
  // points bar) while the text bubble and the buttons stay drawn
  ensureLayer() {
    if (this.layer) return this.layer;
    const p = this.player;
    this.layer = new PIXI.Container();
    this.layer.visible = false;
    this.cover = new PIXI.Graphics();
    this.layer.addChild(this.cover);
    p.app.stage.addChildAt(this.layer, Math.max(0, p.app.stage.getChildIndex(p.uiLayer)));
    return this.layer;
  }

  // Run command[slot] of a line: resolves when every command has finished.
  async run(line, slot, token) {
    const cmds = parseCommand(line.command?.[slot]);
    for (const args of cmds) {
      if (token !== this.player.token) return;
      const h = this.handlers[args[0]];
      if (h) await h.call(this, args, line, token);
      // unknown name: ignored (the line goes on)
    }
  }

  // state that belongs to one line (the junction flag is set again by each line's own command; a cut-in goes with the line)
  reset() {
    this.junction = false;
    this.epoch = (this.epoch || 0) + 1;
    this.cutin?.destroy({ children: true });
    this.cutin = null;
  }

  stop() {
    this.wipeSeq = (this.wipeSeq || 0) + 1;
    this.wipe = { prefab: '', texture: '' };
    this.coverAll(false);
    this.reset();
  }

  // playfx,<name>[,x,y,z]: item cut-ins (adv_cutin_item<NNN>), the black fog (stage.setEffect: it lasts this line, as playfxstate
  // keeps it) and the one-shot prefabs extracted to bgfx/ (stage.playFx). Other names are ignored and do not block.
  // A cut-in blocks: CutinManager holds the command for AUTO_OUT_TIME (3 s) after its in clip, and the line advances when it
  // ends, the cut-in going with the line (real client, cal_flow F14/F15: slid in 44.78 s, gone 48.63 s; library batch 07:
  // cut-in + wait,3000 runs typing + 7.1 s) (docs/notes/v2-client-calibration.md).
  // The x, y, z offsets are not applied (no line uses them).
  async playfx(args) {
    const name = (args[1] || '').trim();
    if (/^adv_ef_(black_fog|white_fog0[1-3]|invisible_(big_)?dark_smoke)$/.test(name)) { this.player.stage.setEffect(name); return; }
    if (!/^adv_cutin_item\d+$/.test(name)) { this.player.stage.playFx(name); return; }
    const epoch = this.epoch;
    const [anim, tex] = await Promise.all([
      fetch('/cutin/adv_cutin_item.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
      PIXI.Texture.fromURL(`/cutin/${name}.png`).catch(() => null),
    ]);
    if (!anim || !tex || epoch !== this.epoch) return;                                  // the line was left while loading
    this.cutin?.destroy({ children: true });
    const sp = new PIXI.Sprite(tex);
    sp.anchor.set(0.5);
    sp.width = sp.height = CUTIN_PX;
    const holder = new PIXI.Container();
    holder.addChild(sp);
    holder.position.set(W / 2 - CUTIN_UNIT * 4, H / 2);
    this.player.stage.effectLayer.addChild(holder);
    this.cutin = holder;
    const keys = anim.clips.ADV_cutin_in.x, t0 = performance.now(), scale = this.player.timeScale;
    everyTick(() => {
      if (this.cutin !== holder || holder.destroyed) return false;
      const t = (performance.now() - t0) / 1000 * scale;
      holder.x = W / 2 + cubicAt(keys, Math.min(t, anim.clips.ADV_cutin_in.length)) * CUTIN_UNIT;
      return t < anim.clips.ADV_cutin_in.length;
    });
    await sleep((anim.clips.ADV_cutin_in.length + CUTIN_AUTO_OUT) * 1000 / scale);
  }

  get handlers() {
    return {
      stopbgm: () => { this.player.stage.stopBgm(); },
      se: args => { const n = (args[1] || '').trim(); if (n) this.player.stage.playSe(n); },
      stopse: () => { this.player.stage.stopSe(); },
      // the telop's entry clip (adv_appearance_branch_entry, 0.267 s) holds the slot: cal_flow F12 ran typing + 1.72 s
      setjunction: () => { this.junction = true; return sleep(267 / this.player.timeScale); },
      playfx: args => this.playfx(args),
      // the fog: a line that repeats playfxstate keeps it; the player clears it on the first line without (probe_fog, probe_keep)
      playfxstate: args => {
        const name = (args[1] || '').trim(), n = parseInt(args[2], 10);
        if (/^adv_ef_(black_fog|white_fog0[1-3]|invisible_(big_)?dark_smoke)$/.test(name) && Number.isFinite(n)) this.player.stage.setEffect(`${name}:${fxState(n)}`);
      },
      quake: args => { this.player.stage.quake(args[1], args[2], args[3]); },
      // wait,<ms> (library lines: wait,1500 is 1.5 s); the client skips it in speed mode (docs/findings.md, client behaviour)
      wait: async args => {
        const ms = parseInt(args[1], 10);
        if (!(ms > 0) || this.player.speed) return;
        await sleep(ms);
      },
      wipeout: (args, _line, token) => this.doWipe(true, args, token),
      wipein: (args, _line, token) => this.doWipe(false, args, token),
    };
  }

  // wipeout,<prefab>,<texture>,<n> / wipein: empty arguments fall back to what the previous wipe set; "off" clears. As in the client
  // (CommandUtil.Wipe): a side wipe (wipe_side_l / _r) is drawn from its rule; wipe_adv_effect plays the bundle prefab named in the
  // texture field through WipeMediator (adv_ef_flower_wipe; not drawn here, the data has none); any other or empty name draws nothing
  // and the line goes on at once (bare `wipeout` shows nothing in the real client). n is parsed by the client and ignored here.
  async doWipe(out, args, token = null) {
    const seq = ++this.wipeSeq;
    const a = args.map(x => x.trim());
    if (a[1] === 'off') { this.setCover(0); this.ensureLayer().visible = false; return; }
    if (a[1]) this.wipe.prefab = a[1];
    if (a[2]) this.wipe.texture = a[2];
    const wipes = await loadWipes();
    if (seq !== this.wipeSeq || (token != null && token !== this.player.token)) return;
    const rule = this.wipe.prefab ? wipes[this.wipe.prefab] : null;
    if (this.wipe.prefab && !rule) return;
    this.rule = rule;
    this.color = FADE_COLORS[(this.wipe.texture || 'fade_color_black').replace(/\.png$/, '')] ?? 0x000000;
    const layer = this.ensureLayer();
    layer.visible = true;
    const P = wipes.p;
    const dur = rule ? P[P.length - 1][0] : 0.45;
    const pAt = s => {                                // the capture's p curve, linear between its frames
      if (!rule) return Math.max(0, Math.min(1, s / dur));
      let i = 1;
      while (i < P.length - 1 && P[i][0] < s) i++;
      const [s0, p0] = P[i - 1], [s1, p1] = P[i];
      return p0 + (p1 - p0) * Math.max(0, Math.min(1, (s - s0) / (s1 - s0)));
    };
    await new Promise(resolve => {
      const t0 = performance.now();
      everyTick(() => {
        if (seq !== this.wipeSeq || (token != null && token !== this.player.token)) { resolve(); return false; }
        const s = skipping() ? dur : Math.min(dur, (performance.now() - t0) / 1000);
        this.setCover(out ? pAt(s) : pAt(dur - s));
        if (s >= dur) { resolve(); return false; }
      });
    });
    if (seq !== this.wipeSeq || (token != null && token !== this.player.token)) return;
    if (!out) { this.setCover(0); layer.visible = false; }
  }

  // p: the wipe's progress 0..1 (1 = covered). Columns of the rule are drawn with their cover as alpha.
  setCover(p) {
    const g = this.cover;
    g.clear();
    if (p <= 0) return;
    const color = this.color ?? 0;
    const wide = !!this.player.stage.wideStage;
    const x0 = wide ? -180 : 0, cw = wide ? 1440 : W;
    if (!this.rule) { g.beginFill(color, Math.min(1, p)).drawRect(x0, 0, cw, H).endFill(); return; }
    if (p >= 1) { g.beginFill(color).drawRect(x0, 0, cw, H).endFill(); return; }
    const { rule, scale } = this.rule, n = rule.length, w = cw / STRIPS;
    for (let i = 0; i < STRIPS; i++) {
      const r = rule[Math.min(n - 1, Math.floor((i + 0.5) / STRIPS * n))];
      const c = Math.max(0, Math.min(1, (r - 1 + p * (1 + 1 / scale)) * scale));
      if (c > 0.003) g.beginFill(color, c).drawRect(x0 + i * w, 0, w + 0.5, H).endFill();
    }
  }

  // black out immediately, no animation (line start of a wipe-out that is already running)
  coverAll(on) {
    if (!on) this.wipeSeq = (this.wipeSeq || 0) + 1;
    const layer = this.ensureLayer();
    layer.visible = on;
    if (on) this.setCover(1);
    else this.setCover(0);
  }
}
