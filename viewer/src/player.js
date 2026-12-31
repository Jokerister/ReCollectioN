// Scenario playback engine: walks a scenario_list (ScenarioData[]) the way
// Stella.Scenes.ADV2.ADVPlayer does, with timings from ui/behaviour.json.
import * as PIXI from 'pixi.js';
import { after, sleep, everyTick, skipping, setSkipping } from './clock.js';
import { instantiate, TMPText, animate, loadClip } from './unityui.js';
import { W, H, REC, family, releaseMedia } from './stage.js';
import { playMedia } from './media-lifecycle.js';
import { CommandRunner, hasCommand, parseCommand, profileOf } from './commands.js';
import { getLang, onLangChange, t, tr, trSpeaker, trRoute, loadScenarioOverlay, trLine, hasCJK } from './i18n.js';
import { settings, saveSettings, isAndroid, getVis, label } from './shell/ui.js';

let cachedCanPlayH264 = null;
function canPlayH264() {
  if (cachedCanPlayH264 !== null) return cachedCanPlayH264;
  try {
    const v = document.createElement('video');
    cachedCanPlayH264 = Boolean(v.canPlayType?.('video/mp4; codecs="avc1.4D4028, mp4a.40.2"'));
  } catch {
    cachedCanPlayH264 = false;
  }
  return cachedCanPlayH264;
}

// a dialogue choice, measured from the line going out (02 10:02.0): press 1.8 s before,
// select (handle past the collider) 1.5 s, decide 1.2 s; the screen then stays blurred
// and empty for CHOICE_HOLD until the next line's card comes in (02 10:04.0)
const CHOICE_TIMES = { press: 1.8, select: 1.5, decide: 1.2 };
const CHOICE_HOLD = 1.9;
// Card_Init step (ADVPlayer.CardIn) before command[1], on every line. Real client (calibration captures, 2026-11-16; from a line's last
// settled frame to the next line's first ink): no cards on either line 0.37 s (the bubble's 0.167 s out clip, then 0.2 s);
// same cast 0.50 s; a card change (in, out or another cast) 0.95-1.0 s: blur in 0.1 s, hold 0.35 s, the new card in as the
// blur clears 0.17 s, then 0.3 s to the text. The viewer's card swap is 0.5 s; this hold is the rest. Fitted on 9901 (cards),
// checked on 9903 (text) and 9904 (flow) (docs/notes/v2-client-calibration.md, analysis/scripts/v2_intervals.py).
const CARD_IN = 0.2;
// command[2] commands that advance the line when they end (no auto wait): wait, cardout, an item cut-in
const advances = line => hasCommand(line, 'wait', 2) || hasCommand(line, 'cardout', 2)
  || parseCommand(line.command?.[2]).some(a => a[0] === 'playfx' && /^adv_cutin_item\d+$/.test((a[1] || '').trim()));
// a choice no recording timed (server-only sections): open this long before pressing
const CHOICE_DEFAULT = 3;
// the slider (GUI units): slide area width and height; an option's collider (collider_l/_r, a
// GraphicCast rect) is 400 wide centred 340 from the centre, so the handle is over it from 140
// on, just inside the small Subaru at 200 (root_subaru_l/_r). In the recordings the band spans
// the whole screen, not the 1080-wide SafeFrame, and the released handle rests 576 from the
// centre (02 10:00.5)
const SLIDER_W = 1080, SLIDER_H = 140, COLLIDER_X = 340, COLLIDER_W = 400, HANDLE_END = 576;
const HANDLE_SELECT = COLLIDER_X - COLLIDER_W / 2;
// play mode: a held choice is let go of without picking when dragged this far up (GUI units)
const CANCEL_UP = 220;
// Ctrl held (play mode): how long each line stays up while skipping (real ms)
const HOLD_SKIP_MS = 70;

// ADVChoice.GetSelectIconName (docs/client-spec.md section 4): the stat with the largest |gain_points|
// (strictly greater, so ties go to the lowest index); up when that value is >= 1, else down, so an all-zero
// option shows int_down. No gain_points at all: int_up. (Suffix: _02 at rest, as here; _01 while selected,
// _03 on an IF route are not drawn.)
const FACE_STATS = ['int', 'courage', 'nori', 'charm'];
function faceOf(gain) {
  if (!gain) return 'int_up';
  let i = 0;
  for (let k = 1; k < 4; k++) if (Math.abs(gain[k]) > Math.abs(gain[i])) i = k;
  return `${FACE_STATS[i]}_${gain[i] >= 1 ? 'up' : 'down'}`;
}

export class Player extends EventTarget {
  constructor(app, stage, uiLayer) {
    super();
    this.app = app;
    this.stage = stage;
    this.uiLayer = uiLayer;
    this.auto = false;
    this.speed = false;          // ×5 speed mode (SpeedModeTimeScale)
    this.textOption = 0;         // 0 middle, 1 high, 2 instant (AdvOptionManager.TextSpeed)
    this.chooser = null;         // auto mode: (line, branches) -> branch index
    // play mode (main.js, the story menu): a choice always waits for the player, auto mode or not, as in the game;
    // a fork with no option labels (a rebuild artefact: play entry points, OCR variants) plays as a plain line on branch 0
    this.askChoices = false;
    this.skipUnlabelled = false;
    // play mode: the points bar keeps the player's own totals (start value, plus the gain of each choice made) instead of
    // showing, line by line, what the recording's player had (_src.points, which follows that player's choices)
    this.ownPoints = false;
    // play mode: a tap between lines fast-forwards the transitions to the next line (clock.js setSkipping), and with instant text
    // the tap that advances does so too; preloadAhead lines on every branch have their assets loaded while the current one plays
    this.tapSkips = false;
    this.preloadAhead = 0;
    this.preloaded = new WeakSet();
    this.token = 0;
    this.cmds = new CommandRunner(this);     // command[0..2] of each line (commands.js)
    this.heldPanel = null;                   // the bubble kept up through the next line's wipe-out
    this.arrowStop = null;                   // stops the bouncing next-page arrow loop
    this.pendingRoute = null;                // route-change toast text after a route choice
    this.uiMode = 0;                         // 0: full UI, 1: dialogue bubble only, 2: art only (all UI & bubble hidden)
    this._pointsAllowed = false;
    this._movieActive = false;
  }

  get uiHidden() { return this.uiMode === 2; }
  set uiHidden(v) { this.setUiMode(v ? 2 : 0); }

  async init() {
    this.B = await (await fetch('/ui/behaviour.json')).json();
    this.speakers = await (await fetch('/data/speakers.json')).json();
    // SafeFrame (SetCanvasBounds) keeps the GUI in a 1080x1920 design frame,
    // fitted inside the screen: on a 3:4 screen it is scaled 0.75 and centred.
    this.gui = await instantiate('adv_in_game_ui', 1080, 1920, 'Canvas(GUI)', true);
    const k = Math.min(W / 1080, H / 1920);
    this.gui.view.scale.set(k);
    this.gui.view.position.set((W - 1080 * k) / 2, (H - 1920 * k) / 2);
    this.uiLayer.addChild(this.gui.view);
    const hideAll = n => { if (/^root_tutorial|^ADV_|particle/.test(n.name)) n.show(false); n.kids.forEach(hideAll); };
    hideAll(this.gui);
    this.panels = {
      chara: this.gui.find('adv_tell_chara'),
      system: this.gui.find('adv_tell_system'),
      // a speaker's line over a story still (adv_still_*): the client's text panel 2 (View.ShowTextPanel, IsStill),
      // adv_tell_illiustration, animated by the adv_tell_chara controller
      illust: this.gui.find('adv_tell_illiustration'),
      // monster / possessed / beast speech bubble (View.ShowTextPanel panels 3 & 4)
      monster: this.gui.find('adv_tell_monster'),
      monsterIllust: this.gui.find('adv_tell_monster_illiustration'),
    };
    // story scenes show only LOG / AUTO / SPEED (as in the recordings)
    for (const name of ['adv_tell_illiustration', 'adv_tell_monster', 'adv_tell_monster_illiustration',
                        'adv_tell_large_r', 'adv_tell_large_l', 'root_choose', 'root_title',
                        'root_appearance_branch', 'root_reward', 'btn_skip', 'btn_common_sub_04']) {
      this.gui.find(name)?.show(false);
    }
    for (const p of Object.values(this.panels)) {
      p.show(false);
      p.find('root_full_voice')?.show(false);
      p.find('root_page_arrow')?.show(false);
    }
    this.menu = this.gui.find('root_menu');
    this.btnLog = this.gui.find('btn_log');
    this.btnAuto = this.gui.find('btn_auto');
    this.btnSpeed = this.gui.find('btn_adv_speed');
    this.btnMenu = this.gui.find('btn_common_sub_04');     // MENU (play mode: the game shell's in-game menu, openMenu)
    // SKIP is hidden in story scenes; AUTO and SPEED close the gap (170px slots)
    this.btnAuto.view.x -= 170;
    this.btnSpeed.view.x -= 170;
    this.refreshButtons();
    this.setupPoints();
    if(document.body.classList.contains('play')){
      this.dualLine=!!settings.dualLine;
      this.readKeys=[this.btnLog,this.btnAuto,this.btnSpeed,this.btnMenu].map((n,i)=>{
        for(const child of n.view.children)child.renderable=false;
        const face=new PIXI.Container();n.view.addChild(face);
        return {face,n,i};
      });
      this.updateKeys();
      this.uiModeBtn = new PIXI.Container();
      this.gui.view.addChild(this.uiModeBtn);
      this.updateUiModeBtn();
    }
    this.choose = this.gui.find('root_choose');
    this.applyWideLayout();
    this.refreshLocale();
    onLangChange(() => { this.applyBubbleLayout(); this.refreshLocale(); return this.reloadOverlay?.(); });
    this.app.stage.interactive = true;
    this.app.stage.hitArea = { contains: () => true };
    this.stage.onMovieChange = () => this.syncWakeLock();
    let touchSwipe = null;
    this.app.stage.on('pointertap', e => this.onTap(e));
    this.app.stage.on('pointerdown', e => {
      if (e.data.pointerType === 'mouse' && e.data.button === 1 && !this.backlog?.isOpen && !this.blockInput?.()) this.toggleHideUi();
      if (e.data.pointerType === 'touch' && !this.backlog?.isOpen && !this.blockInput?.() && !this.pendingChoice && !this.uiHidden) {
        const p = e.data.getLocalPosition(this.gui.view);
        touchSwipe = { id: e.data.pointerId, x: p.x, y: p.y, t: performance.now() };
      } else {
        touchSwipe = null;
      }
    });
    const clearSwipe = e => { if (touchSwipe && e.data.pointerId === touchSwipe.id) touchSwipe = null; };
    this.app.stage.on('pointerup', e => {
      if (!touchSwipe || e.data.pointerId !== touchSwipe.id) return;
      const start = touchSwipe;
      touchSwipe = null;
      if (this.backlog?.isOpen || this.blockInput?.() || this.pendingChoice || this.uiHidden) return;
      if (performance.now() - start.t > 650) return;
      const p = e.data.getLocalPosition(this.gui.view);
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      if (Math.abs(dy) <= Math.abs(dx) * 1.6) return;
      if (dy < -110 && this.openLog) {
        this.swallowTap = true;
        this.openLog();
      } else if (dy > 130) {
        this.swallowTap = true;
        this.cycleUiMode();
      }
    });
    this.app.stage.on('pointerupoutside', clearSwipe);
    this.app.stage.on('pointercancel', clearSwipe);
  }

  applyBubbleLayout() {
    const { wide, narrow } = getVis();
    const nonJa = getLang() !== 'ja';
    const big = !!settings.largeBubble && nonJa;
    for (const key of ['chara', 'illust', 'system', 'monster', 'monsterIllust']) {
      const p = this.panels?.[key];
      const tell = p?.find('txt_tell');
      if (!tell?.text) continue;
      if (p._origPanelY == null) p._origPanelY = p.view.y;
      if (!tell._origBox) {
        tell._origBox = {
          w: tell.text.w, h: tell.text.h, x: tell.view.x, y: tell.view.y,
          auto: tell.text.c.m_enableAutoSizing,
          min: tell.text.c.m_fontSizeMin, max: tell.text.c.m_fontSizeMax,
        };
      }
      const ob = tell._origBox;
      const isMonster = key === 'monster' || key === 'monsterIllust';
      const hasTail = key === 'chara' || key === 'illust';
      let leftShift = 0, rightGrow = 0, padL = 0, padR = 0;
      if (hasTail) {
        leftShift = wide ? 30 : narrow ? (big ? 25 : 0) : (big ? 40 : 0);
        rightGrow = wide ? 190 : narrow ? (big ? 80 : 0) : (big ? 120 : 0);
        padL = big ? 26 : 0;
        padR = big ? 36 : 0;
        p.view.y = p._origPanelY + 75;
      } else if (isMonster) {
        const half = (wide || big) ? (narrow ? 25 : 40) : 0;
        leftShift = rightGrow = half;
        padL = padR = big ? 16 : 0;
      } else {
        const sym = (wide && big) ? 340 : wide ? 260 : narrow ? (big ? 100 : 0) : big ? 160 : 0;
        leftShift = rightGrow = sym / 2;
        padL = padR = big ? 32 : 0;
      }
      const extraW = leftShift + rightGrow;
      tell.text.w = ob.w + extraW - padL - padR;
      tell.text.h = ob.h + (big ? 20 : 0);
      tell.view.x = ob.x - leftShift + padL;
      tell.view.y = ob.y - (big ? (hasTail || isMonster ? 6 : 10) : 0);
      if (key === 'system') {
        tell.text.c.m_enableAutoSizing = nonJa ? true : ob.auto;
        tell.text.c.m_fontSizeMin = nonJa ? 20 : ob.min;
        tell.text.c.m_fontSizeMax = nonJa ? 35 : ob.max;
      } else if (!isMonster) {
        tell.text.c.m_enableAutoSizing = ob.auto;
        tell.text.c.m_fontSizeMin = big ? 20 : ob.min;
        tell.text.c.m_fontSizeMax = big ? 36 : ob.max;
      } else {
        tell.text.c.m_enableAutoSizing = ob.auto;
        tell.text.c.m_fontSizeMin = big ? 20 : ob.min;
        tell.text.c.m_fontSizeMax = ob.max;
      }
      const imgNode = !isMonster ? p.find('img_base') : null;
      if (imgNode?.image) {
        if (!imgNode._origImg) {
          imgNode._origImg = { w: imgNode.image.width, h: imgNode.image.height, x: imgNode.view.x, y: imgNode.view.y };
        }
        const oi = imgNode._origImg;
        imgNode.image.width = oi.w + extraW;
        imgNode.view.x = oi.x - leftShift;
        imgNode.image.height = oi.h + (big ? 44 : 0);
        imgNode.view.y = oi.y - (big ? 22 : 0);
      }
      if (!isMonster) {
        const nameNode = p.find('txt_name');
        if (nameNode?.text) {
          if (!nameNode._origName) nameNode._origName = { w: nameNode.text.w, x: nameNode.view.x, y: nameNode.view.y };
          const on = nameNode._origName;
          nameNode.text.w = on.w + extraW - (big ? 48 : 0);
          nameNode.view.x = on.x - leftShift + (big ? 18 : 0);
          nameNode.view.y = on.y - (big ? 15 : 0);
          if (nameNode.text.full) nameNode.text.set(nameNode.text.full);
        }
        const arrowNode = p.find('root_page_arrow');
        if (arrowNode) {
          if (!arrowNode._origPos) arrowNode._origPos = { x: arrowNode.view.x, y: arrowNode.view.y };
          arrowNode.view.x = arrowNode._origPos.x + rightGrow;
        }
        const fvNode = p.find('root_full_voice');
        if (fvNode) {
          if (!fvNode._origPos) fvNode._origPos = { x: fvNode.view.x, y: fvNode.view.y };
          fvNode.view.x = fvNode._origPos.x + rightGrow;
          fvNode.view.y = fvNode._origPos.y - (big ? 15 : 0);
        }
      }
      if (tell.text.full) tell.text.set(tell.text.full);
    }
    const branchBanner = this.gui?.find('root_appearance_branch');
    if (branchBanner) {
      if (branchBanner._origY == null) branchBanner._origY = branchBanner.view.y;
      branchBanner.view.y = branchBanner._origY + 75;
    }
  }

  applyWideLayout() {
    if (!this.gui) return;
    this.applyBubbleLayout();
    const { wide, narrow, w } = getVis();
    for (const [btn, dx] of [[this.btnLog, -210], [this.btnAuto, -185], [this.btnSpeed, -160], [this.btnMenu, 210]]) {
      if (!btn) continue;
      if (btn._origX == null) btn._origX = btn.view.x;
      btn.view.x = btn._origX + (wide ? dx : 0);
    }
    for (const n of this.pointNodes || []) {
      if (!n) continue;
      if (n._origX == null) n._origX = n.view.x;
      if(n.badge){ n.badge.scale.set(narrow?1:wide?1.48:1.2,narrow?1.16:wide?1.32:1.16); n.view.x=n._origX*(narrow?1:wide?1.5:1.22);continue; }
      n.view.x = wide ? n._origX * 1.22 : n._origX;
    }
    if(this.readKeys){
      this.readKeys.forEach(({n,i})=>{n.view.x=540+[-1.5,-.5,.5,1.5][i]*(wide?310:245);n.view.y=22});
      this.updateLineTools();
      this.updateUiModeBtn();
    }
    const band = this.choose?.find('slider_base')?.find('img_base');
    if (band?.image && band._origBandX != null) {
      band.image.width = w;
      band.image.x = band._origBandX - (w - SLIDER_W) / 2;
    }
    if (this.subtitle?.layout) this.subtitle.layout(narrow);
  }

  setUiMode(mode) {
    const next = ((Number(mode) || 0) % 3 + 3) % 3;
    this.uiMode = next;
    this.applyUiMode();
    return next;
  }

  cycleUiMode() {
    return this.setUiMode((this.uiMode + 1) % 3);
  }

  applyUiMode() {
    if (!this.gui) return;
    this.gui.view.visible = this.uiMode !== 2;
    this.pointRoot?.show(this._pointsAllowed && this.uiMode === 0);
    this.menu?.show(!this._movieActive && this.uiMode === 0);
    if (this.lineToolBtns) this.lineToolBtns.visible = this.uiMode === 0;
    this.updateUiModeBtn();
  }

  toggleHideUi(force = null) {
    if (!this.gui) return false;
    if (force === null) {
      this.cycleUiMode();
    } else {
      this.setUiMode(force ? 2 : 0);
    }
    return this.uiMode !== 0;
  }

  updateUiModeBtn() {
    const btn = this.uiModeBtn;
    if (!btn) return;
    btn.visible = !this._movieActive && !this.pendingChoice && this.uiMode !== 2;
    if (!btn.visible) return;
    const { wide, narrow, x0, w } = getVis();
    const clean = this.uiMode === 1;
    const bw = clean ? 186 : (narrow ? 168 : 168);
    const bh = clean ? 66 : (narrow ? 74 : 112);
    btn.removeChildren().forEach(c => c.destroy({ children: true }));
    btn._hit = { w: bw / 2 + 10, h: bh / 2 + 10 };
    if (clean) {
      const rightEdge = wide ? Math.min(x0 + w, 1260) : (x0 + w);
      btn.position.set(rightEdge - bw / 2 - 22, 1846);
      btn.alpha = 0.54;
    } else if (narrow) {
      btn.position.set(x0 + w - bw / 2 - 22, 1678);
      btn.alpha = 0.92;
    } else {
      btn.position.set(wide ? 1246 : 1144, 1812);
      btn.alpha = 0.96;
    }
    btn.addChild(facet(bw, bh, clean));
    const col = clean ? 0xffe69c : 0xf4eaff;
    const g = new PIXI.Graphics().lineStyle(3.6, col);
    if (clean) {
      // Slashed eye icon: next tap hides text & bubble too (pure art)
      g.moveTo(-16, 0).quadraticCurveTo(0, -13, 16, 0).quadraticCurveTo(0, 13, -16, 0);
      g.beginFill(col).drawCircle(0, 0, 4.2).endFill();
      g.lineStyle(4, col).moveTo(-15, 13).lineTo(15, -13);
    } else {
      // Open eye icon: next tap enters dialogue-only mode (hides UI chrome)
      g.moveTo(-18, 0).quadraticCurveTo(0, -14, 18, 0).quadraticCurveTo(0, 14, -18, 0);
      g.beginFill(col).drawCircle(0, 0, 5.2).endFill();
    }
    // Three tiny state indicator dots along the top edge (● ○ ○ in mode 0, ○ ● ○ in mode 1)
    const dots = new PIXI.Graphics();
    for (let idx = 0; idx < 3; idx++) {
      const active = idx === this.uiMode;
      dots.beginFill(active ? 0xffe69c : 0xdcccf7, active ? 0.96 : 0.35)
        .drawCircle((idx - 1) * 14, -bh / 2 + 11, active ? 3.5 : 2.6).endFill();
    }
    btn.addChild(dots);
    if (clean || narrow) {
      g.position.set(-bw / 2 + 34, 4);
      g.scale.set(0.82);
      btn.addChild(g);
      const txt = label(t(clean ? 'shell_ui_hide_all' : 'shell_ui_hide'), {
        font: 'DB', size: 25, min: 15, w: bw - 64, h: 38, align: 'center', color: clean ? '#fff1bc' : '#faf7ff',
      });
      txt.view.position.set(-bw / 2 + 54, -15);
      btn.addChild(txt.view);
    } else {
      g.position.set(0, -14);
      btn.addChild(g);
      const txt = label(t('shell_ui_hide'), {
        font: 'DB', size: 30, min: 16, w: bw - 22, h: 42, color: '#faf7ff',
      });
      txt.view.position.set(-(bw - 22) / 2, 4);
      btn.addChild(txt.view);
    }
  }

  replayVoice() {
    if (!this.lastVoice) return false;
    if (this.lastVoice.type === 'full') this._replayingVoice = this.stage.playVoice(this.lastVoice.clip);
    else if (this.lastVoice.type === 'cue') this.stage.playVoiceCue(this.lastVoice.cue);
    return true;
  }

  updateKeys(){
    for(const {face,i} of this.readKeys||[]){
      face.removeChildren().forEach(c=>c.destroy({children:true}))
      const on=i===1&&this.auto||i===2&&this.speed
      const text=[t('shell_log'),localLabel('Авто','Auto','オート','Auto','Auto','Automático','Tự động'),'×5',t('adv_menu_btn_txt')][i]
      crystal(face,224,112,'',34,on)
      const g=new PIXI.Graphics().lineStyle(4,on?0xffe69c:0xf4eaff)
      if(i===0)g.drawPolygon([-19,-15,19,-15,19,9,-2,9,-12,17,-12,9,-19,9]).moveTo(-11,-6).lineTo(10,-6).moveTo(-11,1).lineTo(6,1)
      if(i===1)g.arc(0,0,16,-2.85,1.75).moveTo(-18,-14).lineTo(-16,-2).lineTo(-4,-6).moveTo(-4,-6).lineTo(6,0).lineTo(-4,6)
      if(i===2)for(const x of [-18,2])g.drawPolygon([x,-14,x+17,0,x,14])
      if(i===3)for(const y of [-12,0,12])g.moveTo(-18,y).lineTo(18,y)
      g.y=-21;face.addChild(g)
      const txt=label(text,{font:'DB',size:34,w:194,h:46,color:on?'#fff1bc':'#faf7ff'})
      txt.view.position.set(-97,-2);face.addChild(txt.view)
    }
  }
  updateLineTools(){
    if(!this.readKeys)return
    if(this.lineTools)this.lineTools.destroy({children:true})
    this.lineTools=null
    this.lineToolBtns=null
    const panel=this.activePanel, tell=panel?.find('txt_tell')
    if(!this.currentLine||!tell?.text||!panel.find('txt_name')?.text)return
    const tools=this.lineTools=new PIXI.Container()
    tell.view.addChild(tools)
    tools.position.set(tell.text.w-300,-81)
    const btns=this.lineToolBtns=new PIXI.Container()
    btns.visible=this.uiMode===0
    tools.addChild(btns)
    const ja=getLang()==='ja'
    if(!ja){
      const jp=crystal(new PIXI.Container(),124,52,this.dualLine?'JP  ON':'JP  OFF',25,this.dualLine)
      jp.position.set(62,26); btns.addChild(jp)
    }
    const voice=crystal(new PIXI.Container(),148,52,localLabel('Повтор','Replay','再生','Repetir','Rejouer','Repetir','Nghe lại'),26)
    voice.position.set(210,26);btns.addChild(voice)
    if(!ja && this.dualLine && !this.peeking && this.currentLine.msg_text){
      const w=tell.text.w
      const sub=label(this.currentLine.msg_text,{font:'M',w:w-32,h:100,size:26,min:14,wrap:true,color:'#faf3ff'})
      const bg=facet(w,108)
      bg.position.set(300-w/2,81+tell.text.h+75)
      sub.view.position.set(316-w,bg.y-50)
      tools.addChild(bg,sub.view)
    }
  }

  setPeekJa(on) {
    if (getLang() === 'ja' || !this.currentLine || !this.activePanel?.view.visible) return;
    this.peeking=on;this.updateLineTools();
    const name = this.activePanel.find('txt_name');
    const body = this.activePanel.find('txt_tell');
    if (on) {
      name?.text?.set(this.currentLine.msg_character === '???' ? '？？？' : (this.currentLine.msg_character || ''));
      body?.text?.set(this.currentLine.msg_text || '');
    } else {
      const disp = trLine(this.currentLine, this.overlay);
      name?.text?.set(disp.speaker);
      body?.text?.set(disp.text);
    }
  }

  refreshLocale() {
    this.updateKeys(); this.updateLineTools(); this.updateUiModeBtn();
    const pointKeys = ['adv_knowledge_txt', 'adv_bravery_txt', 'adv_easy_going_txt', 'adv_charm_txt'];
    this.pointNodes?.forEach((n, i) => n.find('txt_title')?.text?.set(t(pointKeys[i])));
    this.btnMenu?.find('txt_title')?.text?.set(t('adv_menu_btn_txt'));
    this.choose?.find('txt_swipe')?.text?.set(t('adv_swipe_slider_txt'));
    this.gui?.find('root_appearance_branch')?.find('txt_title')?.text?.set(t('adv_appear_branch_txt'));
    for (const n of ['adv_tell_large_l', 'adv_tell_large_r']) {
      this.gui?.find(n)?.find('txt_reward_title')?.text?.set(t('adv_selected_reward_txt'));
    }
    for (const n of ['root_subaru_l', 'root_subaru_r']) {
      this.gui?.find(n)?.find('txt_read')?.text?.set(t('adv_already_read_txt'));
    }
  }

  // Memory points bar (知識 / 勇気 / ノリ / 魅力): four adv_point_ui, each a MemoryPoint
  // whose SpriteSelect picks the icon by index; shown in chapter scenes.
  setupPoints() {
    const icons = ['knowledge', 'courage', 'vibes', 'charm'];
    const playLayout = document.body.classList.contains('play');
    this.pointRoot = this.gui.find('root_point');
    this.pointNodes = [1, 2, 3, 4].map(i => this.pointRoot.find(`root_0${i}`));
    this.pointNodes.forEach((n, i) => {
      const icon = n.find('ic_point');
      if (icon?.image) icon.image.texture = PIXI.Texture.from(`/ui/ic_memory_point_${icons[i]}.png`);
      if (playLayout) this.stylePoint(n, icon, i);
    });
    this.setPoints([0, 0, 0, 0]);
  }

  stylePoint(node, icon, i) {
    const root = node.find('anim_root').view;
    node.find('img_base').show(false);
    const badge = node.badge = new PIXI.Container();
    root.addChild(badge);
    const canvas = document.createElement('canvas');
    canvas.width=384; canvas.height=84*2;
    const ctx=canvas.getContext('2d');
    ctx.scale(2,2); ctx.translate(8,8);
    function gradient(a,b,x) {
      const grad=ctx.createLinearGradient(0,0,x,68);
      grad.addColorStop(0,a); grad.addColorStop(1,b); return grad;
    }
    function draw(d,fill,stroke,w=1){
      const path=new Path2D(d);
      if(fill){ctx.fillStyle=fill;ctx.fill(path)}
      if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke(path)}
    }
    ctx.shadowColor='#190f32bc';ctx.shadowBlur=6;ctx.shadowOffsetY=4;
    draw('M2 34L26 3 158 3 174 18 164 57 144 65 25 65Z',gradient('#57426e','#23192f',37),'#c8b3eb',2);
    ctx.shadowColor='transparent';
    draw('M28 3H103L43 25 78 64H28ZM164 56L143 64 174 18 139 32Z','#ae91db40');
    draw('M46 62L128 54 164 57 144 64ZM158 4L173 18 145 13Z','#ffffff48');
    draw('M52 28H157',null,'#a38abd',.8);
    draw('M0 34L28 0 57 34 28 68Z',gradient(['#6aaeff','#ff837e','#4ad8bc','#e98eda'][i],['#35499b','#a13256','#146975','#843d98'][i],36),'white',1.5);
    draw('M1 34L28 1 21 17ZM28 1L56 34 42 26ZM56 34L28 67 35 52Z','#ffffff52');
    draw('M5 34L28 6 52 34 28 62Z',null,'#ffffff99');
    const panel=PIXI.Sprite.from(canvas);
    panel.anchor.set(.5);panel.scale.set(.71);
    badge.addChild(panel);
    const sprite=node.pointIcon= new PIXI.Sprite(icon.image.texture);
    icon.show(false);
    sprite.anchor.set(.5);sprite.x=-84;sprite.width=sprite.height=44;
    badge.addChild(sprite);
    for(const [name,size,y,h,color] of [['txt_title',30,-45,36,'#f4ebff'],['txt_value',49,-9,52,'#ffffff']]){
      const field=node.find(name);
      field.text.view.destroy({children:true});
      const caption=label('',{font:'DB',w:146,h,size,min:16,color});
      field.text=caption.tmp;
      field.view.addChild(caption.view);
      field.view.position.set(-40,y);
      badge.addChild(field.view);
      if(name==='txt_value')node.pointTotal=caption;
    }
    node.delta=label('',{font:'DB',w:56,h:48,size:32,min:16,color:'#ffffff'});
    node.delta.view.position.set(-112,-24);
    badge.addChild(node.delta.view);
    node.delta.view.visible=false;
  }

  async showPointDelta(node, delta, cancel){
    if(!delta)return;
    const stamp=node.effectId=(node.effectId||0)+1;
    node.pointIcon.visible=false;
    node.delta.set((delta>0?'+':'')+delta);
    node.delta.view.visible=true;
    node.pointTotal.color(delta>0?'#ffedac':'#ffadc0');
    const start=performance.now();
    await new Promise(done=>everyTick(()=>{
      if(node.badge.destroyed||stamp!==node.effectId){done();return false}
      const elapsed=performance.now()-start;
      if(!cancel?.stop && elapsed<1450){
        node.delta.view.alpha=Math.min(1,(1450-elapsed)/180);
        return;
      }
      node.delta.view.visible=false;
      node.pointIcon.visible=true;
      node.pointTotal.color('#ffffff');
      done();return false;
    }));
  }


  setPoints(values) {
    this.points = [...values];
    this.pointNodes.forEach((n, i) => n.find('txt_value')?.text?.set(String(this.points[i])));
  }

  refreshButtons() {
    this.updateKeys();
    this.btnAuto?.find('img_base_on')?.show(this.auto);
    this.btnAuto?.find('img_base_off')?.show(!this.auto);
    this.btnSpeed?.find('img_base_on')?.show(this.speed);
    this.btnSpeed?.find('img_base_off')?.show(!this.speed);
  }

  syncWakeLock() {
    window.ReCollectioNAndroid?.setKeepScreenOn?.(Boolean(this.auto || this.stage?.movie));
  }

  setAuto(on) { this.auto = on; this.refreshButtons(); this.syncWakeLock(); this.wake?.(); }
  setSpeed(on) {
    this.speed = on;
    this.stage.setTimeScale(on ? this.B.speed_mode.time_scale : 1);
    this.refreshButtons();
  }
  get timeScale() { return this.speed ? this.B.speed_mode.time_scale : 1; }

  onTap(e) {
    // A choice drag or touch swipe sets swallowTap in pointerup so the following pointertap does not also fire.
    if (this.swallowTap) { this.swallowTap = false; return; }
    const p = e.data.getLocalPosition(this.gui.view);
    // menu buttons sit on the bottom row (root_menu at y=130 from the bottom)
    if (this.backlog?.isOpen) return;                // the backlog takes its own input (backlog.js)
    if (this.blockInput?.()) return;                 // play mode: a shell screen or dialog is up (shell/shell.js)
    if (e.data.button === 2 || e.data.button === 1) return;
    if (this.uiHidden) { this.setUiMode(0); return; }
    if (this.uiModeBtn?.visible && !this.pendingChoice && !this._movieActive && this.uiModeBtn._hit) {
      if (Math.abs(p.x - this.uiModeBtn.x) <= this.uiModeBtn._hit.w && Math.abs(p.y - this.uiModeBtn.y) <= this.uiModeBtn._hit.h) {
        this.cycleUiMode();
        return;
      }
    }
    const isMobile = document.body.classList.contains('android');
    if(this.readKeys && this.menu.view.visible && p.y>1734 && !this.pendingChoice){
      for(const {n,i} of this.readKeys)if(n.view.visible && Math.abs(p.x-n.view.x)<116){
        return [()=>this.openLog?.(),()=>this.setAuto(!this.auto),()=>this.setSpeed(!this.speed),()=>this.openMenu?.()][i]();
      }
      return;
    }
    const tools=this.lineTools;
    if(tools?.visible && this.lineToolBtns?.visible && this.activePanel?.view.visible && !this.pendingChoice){
      const q=e.data.getLocalPosition(tools);
      if(q.x>=0 && q.x<288 && q.y>=-10 && q.y<65){
        if(q.x>=135)return this.replayVoice();
        if(getLang()!=='ja'){settings.dualLine=this.dualLine=!this.dualLine;saveSettings();this.updateLineTools()}
        return;
      }
    }
    const bottomBand = isMobile ? 1920 - 300 : 1920 - 260;
    const hitHalf = isMobile ? 105 : 85;
    if (!this.readKeys && p.y > bottomBand) {
      if (isMobile) {
        const candidates = [
          [this.btnLog, () => this.openLog?.()],
          [this.btnMenu, () => this.btnMenu?.view.visible && this.openMenu?.()],
          [this.btnAuto, () => this.setAuto(!this.auto)],
          [this.btnSpeed, () => this.setSpeed(!this.speed)],
        ].filter(([n]) => n?.view.visible);
        let best = null, bestDist = hitHalf;
        for (const [n, fn] of candidates) {
          const dist = Math.abs(p.x - (n.view.x + this.menu.view.x));
          if (dist < bestDist) { bestDist = dist; best = fn; }
        }
        if (best) return best();
      } else {
        const hit = n => n && Math.abs(p.x - (n.view.x + this.menu.view.x)) < hitHalf;
        if (hit(this.btnLog) && this.openLog) return this.openLog();
        if (this.openMenu && this.btnMenu?.view.visible && hit(this.btnMenu)) return this.openMenu();
        if (hit(this.btnAuto)) return this.setAuto(!this.auto);
        if (hit(this.btnSpeed)) return this.setSpeed(!this.speed);
      }
    }
    // a choice is held and dragged (holdChoice); the tap that ends the drag which picked it is not a tap
    if (this.pendingChoice) return;
    this.tap(e.data.pointerType === 'touch' && document.body.classList.contains('android'));
  }

  // a tap (or Space / Enter): finishes the typing, advances a line that waits for the player; between lines (play mode) it
  // fast-forwards the transitions until the next line is ready. A choice is picked by side (onTap), not by this.
  tap(waitForLine = false) {
    if (this.pendingChoice) return;
    if (this.wake) return this.wake('tap');
    if (this.tapSkips && !waitForLine) setSkipping(true);
  }

  // Ctrl (play mode): straight to the next line. The typing, the transitions and a playing clip end at once; a line that is
  // up (typing or waiting) advances without a further tap. Choices still wait for the player.
  skipNow() {
    if (this.pendingChoice) return;
    if (this.lineUp) this.skipLine = true;
    if (this.stage.movie) this.stage.stopMovie();      // showMovie sees the clip gone and moves on
    this.skipActiveHdMovie?.();
    setSkipping(true);
    this.wake?.('tap');
  }

  // Ctrl held: line after line, each shown for HOLD_SKIP_MS, until a choice or the section's end
  setHoldSkip(on) {
    this.holdSkip = !!on;
    if (on) this.skipNow();
  }

  // wait until a tap (manual) or `ms` elapse (auto); resolves with the reason
  waitAdvance(ms) {
    return new Promise(resolve => {
      let timer = null;
      // the line is ready: the fast-forward a tap started ends here; with instant text the tap that advances starts the next one
      if (this.tapSkips && !this.holdSkip) setSkipping(false);
      let doneCalled = false;
      const done = why => {
        if (doneCalled) return;
        doneCalled = true;
        timer?.();
        if (this.wake === wakeFn) this.wake = null;
        if (why === 'tap' && this.tapSkips && this.textOption === 2) setSkipping(true);
        resolve(why);
      };
      const wakeFn = why => { if (why === 'tap' || why === 'stop' || this.auto) done(why || 'auto'); };
      this.wake = wakeFn;
      if (this.skipLine) { this.skipLine = false; setSkipping(true); done('tap'); }
      else if (this.holdSkip) timer = after(HOLD_SKIP_MS, () => { setSkipping(true); done('tap'); });
      else if (this.auto && ms != null) timer = after(ms, () => done('auto'));
    });
  }

  stop() {
    this.token++;
    this.currentLine = null;
    this.activePanel = null;this.updateLineTools();
    this.lastVoice = null;
    this._replayingVoice = null;
    this._movieActive = false;
    if (this.uiMode !== 0) this.setUiMode(0);
    setSkipping(false);
    this.syncWakeLock();
    this.lineUp = this.skipLine = false;
    this.wake?.('stop');
    this.wake = null;
    // a choice waiting for the player: release it (its coroutine sees the new token) and take the slider down
    this.pendingChoice?.(0);
    this.pendingChoice = null;
    this.refreshChoiceText = null;
    this.stopArrowBounce();
    if (this.titleCancel) { this.titleCancel.stop = true; this.titleCancel = null; }
    this.choose?.show(false);
    this.gui?.find('root_appearance_branch')?.show(false);
    this.gui?.find('adv_tell_large_l')?.show(false);
    this.gui?.find('adv_tell_large_r')?.show(false);
    this.largeShown = null;
    this.heldPanel?.show(false);
    this.heldPanel = null;
    this.pendingGain = null;
    const rw = this.gui?.find('root_reward');
    if (rw) {
      rw.show(false);
      rw.find('root_01')?.view.removeChildren().forEach(c => c.destroy({ children: true }));
    }
    this.pendingRoute = null;
    this.menu?.show(true);
    this.stage.playVoice(null);
    this.stage.stopMovie();
    this.skipActiveHdMovie?.();
    if (this.subtitle) this.subtitle.view.visible = false;
    this.stage.setEffect(null);
    this.stage.clearFx();
    this.stage.stopQuake();
    this.stage.stopSe();
    this.cmds.stop();
  }

  // opts.titleCard: show the start line's scene title card even when the line before it (file order) is in the same scene;
  // opts.resume (stepping back a line, play mode): no title card, the transitions into the line fast-forwarded, and the music
  // made to match the start line (kept when it already does)
  async play(section, lines, videos, movies, startId = null, endId = null, opts = {}) {
    this.stop();
    if (opts.resume) setSkipping(true);
    const token = this.token;
    this.section = section;
    this.overlay = await loadScenarioOverlay(section.file);
    if (token !== this.token) return;
    this.reloadOverlay = async () => {
      const section = this.section, lang = getLang();
      const overlay = await loadScenarioOverlay(section?.file);
      if (section !== this.section || lang !== getLang()) return;
      this.overlay = overlay;
      if (this.currentLine && this.activePanel?.view.visible) {
        const disp = trLine(this.currentLine, this.overlay);
        this.activePanel.find('txt_name')?.text?.set(disp.speaker);
        this.activePanel.find('txt_tell')?.text?.set(disp.text);
      }
      this.refreshChoiceText?.();
    };
    this.byId = new Map(lines.map(x => [x.scenario_id, x]));
    this.videos = new Map((videos || []).map(v => [v.name, v]));
    this.movies = new Map((movies || []).map(m => [m.clip, m]));
    let line = (startId && this.byId.get(startId)) || lines[0];
    this.preloaded = new WeakSet();
    this.preload(line);
    // starting mid-section: restore the latest background / music / character before it
    if (line !== lines[0]) {
      const before = lines.slice(0, lines.indexOf(line));
      const last = f => [...before].reverse().find(x => x[f])?.[f];
      if (last('bg_picture')) await this.stage.setBackground(last('bg_picture'));
      if (token !== this.token) return;
      // the music playing then: the latest track started, unless a stopbgm came after it
      const lastMusic = [...before].reverse().find(x => x.bg_music || hasCommand(x, 'stopbgm'));
      if (lastMusic?.bg_music) this.stage.playBgm(lastMusic.bg_music);
      else if (opts.resume) this.stage.stopBgm(0.3);
    } else if (opts.resume && !line.bg_music) this.stage.stopBgm(0.3);
    let n = 0;
    // starting mid-scene: its title card was shown before
    this.scene = line !== lines[0] ? lines.slice(0, lines.indexOf(line)).reverse().find(x => x._src?.scene != null)?._src.scene ?? null : null;
    if (opts.titleCard) this.scene = null;
    if (opts.resume) this.scene = line._src?.scene ?? null;
    let last = null;
    this.btnMenu?.show(section.id >= 1000 || this.menuAlways);      // MENU: chapters, not the prologue (play mode: always)
    this._pointsAllowed = section.id >= 1000;                        // points: chapters only
    this.applyUiMode();
    // the values carried into the section, as read from the recording when known
    // (own points: opts.points carried in from the previous section or a choice; else the recording's value at the start line,
    // the latest reading at or before it in file order)
    if (this.ownPoints) {
      const before = lines.slice(0, lines.indexOf(line) + 1).reverse().find(x => x._src?.points);
      this.setPoints(opts.points || (before || lines.find(x => x._src?.points))?._src.points || [0, 0, 0, 0]);
    } else this.setPoints(lines.find(x => x._src?.points)?._src.points || [0, 0, 0, 0]);
    while (line && token === this.token) {
      this.preload(line);
      // a new scene opens with its title card (adv_scene_start_ui)
      const scene = line._src?.scene;
      if (scene != null && scene !== this.scene) {
        this.scene = scene;
        await this.titleCard(section, scene, token);
        if (token !== this.token) return;
      }
      const t0 = performance.now();
      this.dispatchEvent(new CustomEvent('line', { detail: { line, n, t: t0 } }));
      const next = await this.show(line, token);
      if (token !== this.token) return;
      last = line;
      const detail = { line, n, t: performance.now(), elapsed: performance.now() - t0 };
      // the line is still on screen here; comparison mode captures it before we move on
      if (this.afterLine) await this.afterLine(detail);
      this.dispatchEvent(new CustomEvent('lineDone', { detail }));
      n++;
      if (next == null || line.scenario_id === endId) break;
      line = this.byId.get(next);
      if (this.until?.(line)) break;                    // (route coverage: it was played on another path)
    }
    if (token === this.token) this.dispatchEvent(new CustomEvent('finished', { detail: { section, last } }));
  }

  async show(line, token) {
    const st = this.stage;
    if (line.scenario_type === 4 || line.battle_stage_id) {
      // battles aren't simulated; note it and move on
      this.cmds.coverAll(false);
      this.status(`battle stage ${line.battle_stage_id} (skipped)`);
      await sleep(600 / this.timeScale);
      if (token !== this.token) return null;
      return this.nextOf(line, 0);
    }
    // command[0] (stopbgm / stopse from detect_bgm.py / detect_sfx.py, wipeout, ... from detect_commands.py): the client runs it after
    // the line's setup and before the card. The card view (background + character) only changes with the card, so a wipe-out in
    // this slot covers the previous picture, and the background is set under it.
    // a branch's motions start as its new card is set, before the card fades in (the client passes them with the card:
    // ADVUtil.SetLive2D(character, motion)); with no card change, at once. Against the motion after the dissolve: real-client
    // card lines (9901, x1) card 0.867 -> 0.879, 4 better, none worse (docs/notes/motion-start.md)
    const withMotions = async (swap, start) => { if (!await swap(start)) start(); };
    this.cmds.reset();
    if (this.holdSkip) setSkipping(true);         // Ctrl held: on through the transitions (also after a choice)
    // persistent screen effects (black/white fog, invisible dark smoke) last while lines repeat playfxstate or playfx for them
    const keepEffect = hasCommand(line, 'playfxstate')
      || (line.command || []).some(c => parseCommand(c).some(a => a[0] === 'playfx' && /^adv_ef_(black_fog|white_fog0[1-3]|invisible_(big_)?dark_smoke)$/.test((a[1] || '').trim())));
    if (!keepEffect) st.setEffect(null);
    st.clearLoopingFx();
    await this.cmds.run(line, 0, token);
    if (token !== this.token) return null;
    this.heldPanel?.show(false);                  // the previous line's bubble stayed up while the picture wiped out
    this.heldPanel = null;
    st.setProfile(profileOf(line));              // sepia / negative flashbacks: with the new picture, after a wipe-out
    // a background change after the first is made in the card dissolve (stage.swapCharacter), as the client does; while a card
    // swap from the previous line is still running, or for a clip, it is set at once
    if (line.bg_picture && st.bgName && line.bg_picture !== st.bgName && !this.swapping && !line.video) st.deferBackground(line.bg_picture);
    else if (line.bg_picture) await st.setBackground(line.bg_picture);
    if (token !== this.token) return null;
    if (line.se) st.playSe(line.se);
    if (line.bg_music) st.playBgm(line.bg_music);
    if (line.video) return this.showMovie(line, token);

    const chars = line.character.split('\n').map(s => s.trim()).filter(Boolean);
    const motions = (line.motion || '').split('\n');
    const speaker = this.speakers?.[line.msg_character];      // learned: build_data.py
    // the points bar as the recording shows it at this line (detect_points.py)
    if (line._src?.points && !this.ownPoints) this.setPoints(line._src.points);
    const seen = line._src && 'card' in line._src;
    // rebuilt from the recordings (_src): the card comes from detection or the speaker; other lines (server data, and
    // calibration sections whose _src points at a real-client capture: kind 'client') show `character` as the client does
    const rebuilt = !!line._src && line._src.kind !== 'client';
    if ((st.pendingBg || st.bgName)?.startsWith('adv_pic_')) {
      // an anime picture fills the scene: no character card over it
      await this.swapping;
      if (token !== this.token) return null;
      this.swapping = null;
      await st.swapCharacter(null);
    } else if (rebuilt && line._src.shown) {
      // rebuilt lines since D5 (2026-11-17): `character` is the one card the recording shows (apply_shown_cards), so
      // it is drawn as the client draws it. The motion: the detected act (named on the line's outfit in `motion`),
      // the idle loop where detection saw it or the card changed; on lines without a reading, the data's motion
      const ids = chars.map(c => c.split(':')[0].trim().toLowerCase());
      const before = this.swapping ? this.cardBefore : st.current?.id;
      await this.swapping;
      if (token !== this.token) return null;
      this.swapping = null;
      const id = ids[0], m = motions[0]?.trim();
      await withMotions(f => st.swapCharacter(ids, f), () => {
        if (ids.length > 1) {
          // Multi-card cast: play each slot's own motion (works for duplicate IDs like 3x majyu_monkey01)
          ids.forEach((cid, i) => {
            const mi = motions[i]?.trim();
            if (mi) st.playMotion(mi, i);
          });
        } else if (id && line._src.state) {
          // the face / motion matcher decided the line (matcher_rules.py): `motion` is what starts here, empty while the
          // picture stays; a new card with nothing named takes its idle pose
          if (m) st.playMotion(m, 0);
          else if (id !== before) st.playMotion(`AC_${id}__default`, 0);
        } else if (id && seen && line._src.card) {
          if ((line._src.card_motion || line._src.shown === 'override') && m) st.playMotion(m, 0);
          else if (line._src.card_idle || id !== before) st.playMotion(`AC_${id}__default`, 0);
        } else if (id && m) st.playMotion(m, 0);
      });
    } else if (seen) {
      // detected from the recording (detect.js): who is on screen, and the motion it starts
      const before = this.swapping ? this.cardBefore : st.current?.id;
      await this.swapping;
      if (token !== this.token) return null;
      this.swapping = null;
      await st.swapCharacter(line._src.card);
      if (token !== this.token) return null;
      if (line._src.card_motion) st.playMotion('AC_' + line._src.card_motion.slice(3));
      // card_idle: the idle motion starts on this line (detection's idle candidate is exactly that)
      else if (line._src.card && (line._src.card_idle || line._src.card !== before)) st.playMotion(`AC_${line._src.card}__default`);
    } else if (!rebuilt) {
      // server data and calibration lines, as the client plays them: every `character` entry is on screen (up to three
      // in view, ADVUtil.SetLive2D / CharaPosition), none hides them all (View.ShowLive2D); `motion` entries go to the
      // entries in order
      const ids = chars.map(c => c.split(':')[0].trim().toLowerCase());
      await this.swapping;
      if (token !== this.token) return null;
      this.swapping = null;
      await withMotions(f => st.swapCharacter(ids, f),
        () => ids.forEach((id, i) => { if (motions[i]?.trim()) st.playMotion(motions[i], i); }));
    } else {
      // the card shows the speaking character; narration and unknown speakers keep the current one
      const to = speaker || (!st.current && chars.length && line.msg_character && line.msg_character !== '???' ? chars[0] : null);
      await withMotions(f => (to ? st.swapCharacter(to, f) : Promise.resolve(false)), () => {
        const shown = st.current?.id;
        const motion = motions.find(m => shown && m.toLowerCase().includes(`_${shown}_`));
        if (motion) st.playMotion(motion);
      });
    }
    if (token !== this.token) return null;
    // the option layer (a collar off, 2026-11-24): every option name in the line's motion entries, whatever the branch
    // above played of the act (a rebuilt line with no detected act plays the idle pose and would drop it)
    motions.forEach((m, i) => st.playOptions(m, i));

    if (st.pendingBg) await st.swapCharacter(st.cast.map(c => c.id));     // no branch above swapped: the dissolve for the background
    if (token !== this.token) return null;
    await sleep(CARD_IN * 1000 / this.timeScale);
    if (token !== this.token) return null;
    await this.cmds.run(line, 1, token);          // command[1]: the card is in, the text is not (wipein)
    if (token !== this.token) return null;
    const still = (st.pendingBg || st.bgName || '').startsWith('adv_still_');
    const monster = line._src?.panel === 'monster';
    const panel = !line.msg_character ? this.panels.system
      : monster ? (still && this.panels.monsterIllust ? this.panels.monsterIllust : this.panels.monster || this.panels.chara)
      : still && this.panels.illust ? this.panels.illust : this.panels.chara;
    for (const p of Object.values(this.panels)) if (p && p !== panel) p.show(false);
    panel.show(true);
    this.currentLine = line;
    this.activePanel = panel;this.peeking=false;this.updateLineTools();
    const disp = trLine(line, this.overlay);
    const kind = panel === this.panels.system ? 'adv_tell_system' : 'adv_tell_chara';
    animate(panel.find('anim_root'), `${kind}_entry`);           // fade in, sliding down 20px
    const name = panel.find('txt_name');
    if (name) name.text.set(disp.speaker);
    const body = panel.find('txt_tell');
    body.text.set(disp.text);
    const arrow = panel.find('root_page_arrow');
    this.stopArrowBounce();
    arrow?.show(false);

    const voices = line.voice.split('\n').map(v => v.trim()).filter(Boolean);
    // Only a story clip (advs_, UIController.IsFullVoice) is voiced: the card mouths it by the voice.
    // A cue (`vo_adv_<bank>,<cue>`, ADVUtil.PlayVoiceFromScript) plays like any sound and the card
    // mouths the text, as on an unvoiced line (PlayNormalVoice -> PlayLipMotion -> PlayForText; D7)
    const voiced = voices.some(v => v.includes('advs_'));
    panel.find('root_full_voice')?.show(voiced);
    // A line's voice plays alongside its text and is cut when the line advances: the
    // recordings time voiced lines like any other (typing at 10 chars/s, auto wait from
    // the text length). Waiting for the voice at 7 chars/s is the separate full-voice
    // mode (ADVPlayer.PlayFullvoice), which no recorded scene uses.
    const fullVoice = false;
    let voiceDone = Promise.resolve(0);
    if (voiced) {
      this.lastVoice = { type: 'full', clip: voices[0] };
      voiceDone = st.playVoice(voices[0]);
    } else if (voices.length) {                        // the cue's clip, without the stage's voice lip sync
      const cue = voices[0].includes(',') ? voices[0].split(',')[1].trim() : voices[0];
      this.lastVoice = { type: 'cue', cue };
      st.playVoiceCue(cue);
    } else {
      this.lastVoice = null;
    }
    // the shown character mouths unvoiced lines it speaks (LipMotion.PlayForText)
    if (!rebuilt) {
      // talk_chara: a 1 in entry i makes card i mouth the line (ADVUtil.PlayLipMotion)
      const talk = (line.talk_chara || '').split('\n');
      if (!voiced) st.cast.forEach((c, i) => { if (talk[i]?.trim() === '1') st.talkText(body.text.length, c.id, i); });
    } else if (!voiced && st.cast.length > 1 && line.msg_character) {
      // Multi-card rebuilt lines: all cast slots matching the speaker's family (or all identical-model copies) mouth
      const allSame = st.cast.every(c => c.id === st.cast[0].id);
      st.cast.forEach((c, i) => {
        if ((speaker && family(speaker) === family(c.id)) || allSame) st.talkText(body.text.length, c.id, i);
      });
    } else if (!voiced && speaker && st.current && family(speaker) === family(st.current.id)) st.talkText(body.text.length);

    // typewriter: TextSpeed*10 chars/s (full voice: middle*7), scaled by the speed mode
    const T = this.B.text;
    const baseCps = fullVoice ? T.text_speed_middle * 7
      : this.textOption === 1 ? T.text_speed_high * 10 : T.text_speed_middle * 10;
    const cps = baseCps * (hasCJK(disp.text) ? 1 : 2.0);
    const len = body.text.length;
    const lineStart = performance.now();
    this.lineUp = true;                              // Ctrl now skips past this line (skipNow)
    // the moment the recordings date a line by (its bubble appears and typing starts)
    this.dispatchEvent(new CustomEvent('textStart', { detail: { line, t: lineStart } }));
    if ((this.textOption === 2 || skipping()) && !fullVoice) body.text.reveal(Infinity);
    else {
      body.text.reveal(0);
      const start = lineStart;
      let skipped = false;
      const myWake = why => { if (why === 'tap' || why === 'stop') skipped = true; };
      this.wake = myWake;
      while (token === this.token && !skipped) {
        // the first character shows with the bubble's entry (client: ink 0.03-0.05 s into the entry clip)
        const n = 1 + Math.floor((performance.now() - start) / 1000 * cps * this.timeScale);
        body.text.reveal(n);
        if (n >= len) break;
        await sleep(16);
      }
      if (this.wake === myWake) this.wake = null;
      if (token !== this.token) return null;
      body.text.reveal(Infinity);
    }
    // command[2]: once the text has typed (or was tapped through), before the wait for the player (commands.js)
    await this.cmds.run(line, 2, token);
    if (token !== this.token) return null;
    this.startArrowBounce(arrow);

    // a choice (Subaru's reply or a route, minor_choices.py) takes the place of the auto wait
    let pick = 0;
    const choice = line.branch_list.length > 1
      && !(this.skipUnlabelled && !line.branch_list.some(b => b.msg_quote_subject || b.msg_quote));
    if (choice) {
      pick = await this.dialogueChoice(line, token, lineStart);
      if (token !== this.token) return null;
    }
    // auto wait (ADVPlayer.GetWaitTimeAutoMode), in game time, counted from the
    // moment the line appears (typing runs inside it). Recordings fit this:
    // unvoiced lines last 0.11*chars + ~1.5 s at x1.
    if (!choice) {
      const delayFactor = [0.7, 1.0, 1.45][settings.autoDelay ?? 1] ?? 1.0;
      const postVoiceMs = ([350, 850, 1500][settings.autoDelay ?? 1] ?? 850) / this.timeScale;
      let waitMs;
      if (fullVoice || (this.auto && voiced && settings.autoWaitVoice && !this.speed)) {
        if (this.auto) {
          let tapped = false;
          while (token === this.token && !tapped) {
            const curVoice = this._replayingVoice || voiceDone;
            this._replayingVoice = null;
            await new Promise(resolve => {
              const myWake = why => { if (why === 'tap' || why === 'stop') { tapped = true; resolve(); } };
              this.wake = myWake;
              curVoice.then(() => { if (this.wake === myWake) this.wake = null; resolve(); });
            });
            if (!this._replayingVoice) break;
          }
          if (token !== this.token) return null;
          if (tapped) waitMs = 0;
          else waitMs = this.auto ? postVoiceMs : null;
        } else {
          waitMs = null;
        }
      } else if (advances(line) && !this.speed) {
        // wait, cardout and an item cut-in in command[2] advance the line themselves, 0.05 s after the slot ends (real client:
        // wait,N lines run 0.101 x chars + N + 0.05 s; a lone cardout typing + 0.3 s; a lone cut-in typing + 4.3 s, 2026-11-16)
        waitMs = 50 / this.timeScale;
      } else {
        const effLen = hasCJK(disp.text) ? len : len * 0.55;
        const base = effLen * 0.1 / (this.textOption === 0 ? T.text_speed_middle : 1);
        const margin = this.B.auto.wait_talking_margin;
        const total = (base > 0 ? base + margin : 2 * margin) * 1000 * delayFactor;
        waitMs = Math.max(total / this.timeScale - (performance.now() - lineStart), margin * 1000 * delayFactor / this.timeScale);
      }
      if (token !== this.token) return null;
      if (waitMs !== 0) await this.waitAdvance(waitMs);
      if (token !== this.token) return null;
    }
    this.lineUp = this.skipLine = false;
    st.playVoice(null);
    this.stopArrowBounce();
    arrow?.show(false);
    const following = this.byId.get(this.nextOf(line, pick));
    const card = following?._src?.shown && following._src.kind !== 'client'
      ? (following.character.split('\n')[0].split(':')[0].trim().toLowerCase() || null)   // D5: the line's one card
      : following?._src && 'card' in following._src ? following._src.card : undefined;
    if (choice) {
      // the bubbles leave over the blurred, empty screen; the next line's card comes back
      const big = this.largeShown;
      this.largeShown = null;
      await Promise.all([
        animate(panel.find('anim_root'), `${kind}_out`),
        big ? animate(big.find('anim_root'), `adv_tell_large_out_${this.largeSide}`) : null,
      ]);
      if (token !== this.token) return null;
      panel.show(false);
      big?.show(false);
      this.refreshChoiceText = null;
      const gain = this.pendingGain;
      this.pendingGain = null;
      const routeToast = this.pendingRoute;
      this.pendingRoute = null;
      const holdCancel = { stop: false };
      let wakeHold = null;
      const onHoldTap = () => { holdCancel.stop = true; wakeHold?.(); };
      this.wake = onHoldTap;
      const holdWait = new Promise(r => {
        wakeHold = r;
        sleep(CHOICE_HOLD * 1000 / this.timeScale).then(r);
      });
      await Promise.all([
        holdWait,
        this.gainPoints(gain, holdCancel),
        routeToast ? this.showRouteChange(routeToast, token, holdCancel) : null,
      ]);
      if (this.wake === onHoldTap) this.wake = null;
      if (token !== this.token) return null;
      this.cardBefore = st.current?.id;
      this.swapping = st.cardReturn(card);
      return this.nextOf(line, pick);
    }
    // a wipe-out in the next line's command[0] takes over: the recordings keep the bubble and the old card up until the
    // picture has wiped out. Clear instant-text fast-forward so the wipe animation plays visibly unless Ctrl skip is held.
    if (following && hasCommand(following, 'wipeout', 0)) {
      if (!this.holdSkip) setSkipping(false);
      this.heldPanel = panel;
      arrow?.show(false);
      return this.nextOf(line, pick);
    }
    // a character switch dissolves together with the bubble (detected cards only)
    if (card !== undefined) {
      this.cardBefore = st.current?.id;
      this.swapping = st.swapCharacter(card);
    }
    await animate(panel.find('anim_root'), `${kind}_out`);             // the gap between lines in the recordings
    if (token !== this.token) return null;
    panel.show(false);
    return this.nextOf(line, pick);
  }

  // A dialogue choice as the game plays it (ADVChoice / ADVHandle / ADVSlider, driven by
  // ADVSliderManager): the slider opens centred with both options; pressing the handle
  // shrinks the scene into a card (stage.cardPress); dragging onto an option's collider
  // (HANDLE_SELECT, 140 GUI units from the centre) selects it: its Subaru grows and its reply opens in
  // the large bubble (adv_tell_large_l/r); on release the card drops, the slider leaves
  // and the bubble plays its decide effect. Auto playback presses at the recorded time
  // (the player's pace, CHOICE_TIMES before the line went out); manually, tap a side.
  async dialogueChoice(line, token, lineStart) {
    // a line with no recorded choice: the first option after the default pause
    const c = line._src?.choice || { taken: 0, shown: null };
    let options, replies;
    // play mode: options that need a key (shell/progress.js): [null | { name, how }] per option. A locked option shows its
    // lock (root_locked, the label row's ic_lock) and, selected, the locked panel (root_tell_locked_*: 開放条件が未達成です, the
    // key, 入手方法) instead of the reply; it cannot be picked
    const locks = this.choiceLock?.(line) || null;
    const isLocked = i => !!locks?.[i];
    const nexts = new Set(line.branch_list.map(b => b.transition_list?.[0]?.next_scenario_id));
    // the 分岐発生 telop: setjunction (command) sets View.mIsShowJunction and View.ShowUI draws the telop with the choice UI. Sections
    // that were never rebuilt (no _src: raw server data, which dropped every command) keep the old inference from the branches.
    const route = this.cmds.junction || (!line._src && (c.route || nexts.size > 1));
    const banner = route ? this.gui.find('root_appearance_branch') : null;
    let pulse = { stop: false };
    const lr = ['l', 'r'];
    const sides = [this.choose.find('root_subaru_l'), this.choose.find('root_subaru_r')];
    const large = [this.gui.find('adv_tell_large_l'), this.gui.find('adv_tell_large_r')];
    // one clip at a time per option and per reply bubble: a new one ends the one running (a drag switches sides at will)
    const running = [null, null], runningL = [null, null];
    const anim = (i, state) => {
      if (running[i]) running[i].stop = true;
      const c = running[i] = { stop: false };
      return animate(sides[i]?.find('anim_root'), `adv_subaru_tell_${lr[i]}_${state}`, c);
    };
    const animL = (i, name) => {
      if (runningL[i]) runningL[i].stop = true;
      const c = runningL[i] = { stop: false };
      return animate(large[i]?.find('anim_root'), name, c);
    };
    const handle = this.choose.find('handle');
    const slider = this.choose.find('slider_base');
    if (handle.baseX == null) {
      // the Slider stretches the handle over its height (anchors y 0-1), so it is centred on
      // the band, and places it at its value (0.5) of the slide area's width
      handle.baseX = handle.view.x + SLIDER_W / 2;
      handle.view.y -= SLIDER_H / 2;
      const band = slider.find('img_base'), screenW = getVis().w;
      if (band?.image) {
        if (band._origBandX == null) band._origBandX = band.image.x;
        band.image.width = screenW;
        band.image.x = band._origBandX - (screenW - SLIDER_W) / 2;
      }
      // the handle's Subaru shows through a diamond (PolygonalImage2D mask)
      const m = handle.find('img_subaru_mask');
      if (m) {
        const { w, h } = m.rect;
        const diamond = new PIXI.Graphics().beginFill(0xffffff).drawPolygon([w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]).endFill();
        m.view.addChild(diamond);
        m.view.mask = diamond;
      }
      for (const side of sides) {
        // first viewing (ADVChoice.SetUp): no lock; the read badge is the unread pink corner,
        // without its 既読 (the recordings' first playthrough; ColorSelect's colour taken
        // from the lock effect's pink, #FF3687; the recording shows 245,81,143)
        for (const n of ['ic_lock', 'root_locked', 'txt_read']) side?.find(n)?.show(false);
        const read = side?.find('root_read')?.find('img_base');
        if (read?.image) read.image.tint = 0xff3687;
        const bubble = side?.find('root_tell_small');
        const row = bubble?.find('root_tell'), t = row?.find('txt_tell');
        const base = bubble?.find('img_base');
        const style = sides[1]?.find('txt_tell')?.tmp;
        if (t?.text && base && style) {
          // The lower 40 units of the sprite are its tail. Inset the label in the opaque rectangle.
          const inset = 10;
          const h = base.rect.h - 40 - inset * 2;
          const top = row.rect.y + row.rect.h - base.rect.y - base.rect.h + inset;
          t.text.view.destroy({ children: true });
          t.text = new TMPText({ ...style, m_enableAutoSizing: true, m_enableWordWrapping: true,
            m_fontSizeMax: style.m_fontSize, m_fontSizeMin: 12, m_lineSpacing: -22 }, row.rect.w, h);
          t.view.addChild(t.text.view);
          t.view.position.set(0, top);
        }
      }
      // the reply's VerticalLayoutGroup (no reward row): txt_tell fills root_position's
      // height (1060x207), 810 wide and centred
      for (const l of large) {
        const area = l?.find('root_position'), t = area?.find('txt_tell');
        if (!t?.text) continue;
        t.text.view.destroy({ children: true });
        t.text = new TMPText({ ...t.tmp, m_enableAutoSizing: true, m_enableWordWrapping: true,
          m_fontSizeMax: t.tmp.m_fontSize, m_fontSizeMin: 16 }, t.rect.w, area.rect.h);
        t.view.addChild(t.text.view);
        t.view.position.set((area.rect.w - t.rect.w) / 2, 0);
      }
    }
    sides.forEach((side, i) => {
      const lk = isLocked(i);
      const rl = side?.find('root_locked');
      rl?.show(lk);
      if (lk) { rl.find('unlocked')?.show(false); rl.find('locked')?.show(true); rl.find('anim_eff_01')?.show(false); }
      // Reserve space for the lock inside the bubble, including when the label wraps.
      const row = side?.find('root_tell'), label = row?.find('txt_tell');
      if (row && !side.lockIcon) {
        side.lockIcon = PIXI.Sprite.from('/ui/ic_lock_02.png');
        side.lockIcon.tint = 0x3b3a40;
        side.lockIcon.width = 30; side.lockIcon.height = 37;
        row.view.addChild(side.lockIcon);
      }
      if (side?.lockIcon && label?.text) {
        side.lockIcon.visible = lk;
        side.lockIcon.position.set(0, label.view.y + (label.text.h - side.lockIcon.height) / 2);
      }
      if (label?.text) {
        const hPad = 14;
        if(this.readKeys){
          if(!side.numTag){
            side.numTag=new PIXI.Container();
            crystal(side.numTag,50,52,String(i+1),30,true);
            row.view.addChild(side.numTag);
          }
          side.numTag.position.set(lk?68:27,label.view.y+label.text.h/2);
        }
        label.view.x = (lk ? 40 : 0) + hPad+(this.readKeys?52:0);
        label.text.w = row.rect.w - (lk ? 40 : 0) - hPad * 2-(this.readKeys?52:0);
      }
    });
    // each option's Subaru face follows its gain_points (ADVChoice.SetFaceIcon); the faces read from the
    // recordings (faces.json) are not used: they agree with the wiki's points no better than chance
    sides.forEach((side, i) => {
      const face = faceOf(line.branch_list[i]?.gain_points);
      const img = side?.find('img_subaru')?.image;
      if (img) img.texture = PIXI.Texture.from(`/ui/ADV_SEL_subaru_${face || 'charm_down'}_02.png`);
    });
    large.forEach((l, i) => {
      l?.find('img_reward_base')?.show(false);
      // the reply, or for a locked option the locked panel (ADVChoice.SwitchLargeTellPanel), with the key's one condition
      const side = i ? 'right' : 'left', lk = locks?.[i];
      l?.find(`root_tell_large_${side}`)?.show(!lk);
      const lp = l?.find(`root_tell_locked_${side}`);
      lp?.show(!!lk);
      if (lk && lp) {
        // a key: its name and 入手方法 (root_exist_condition_one); a stat condition: its one line, with no way to obtain it
        // (root_none_condition_one, mNOneCondTxt: 「ノリ 75以上で選択可能」, as the recording shows it, 2031:106 金！)
        const which = lk.stat ? 'root_none_condition_one' : 'root_exist_condition_one';
        for (const n of ['root_exist_condition_one', 'root_none_condition_one', 'root_both_condition_two', 'root_fellow_condition_two',
          'root_none_condition_two']) lp.find(n)?.show(n === which);
      }
      l?.show(false);
    });
    const refreshChoiceText = () => {
      const { branches } = trLine(line, this.overlay);
      // Older scripts put the choice label in msg_quote instead of msg_quote_subject.
      options = branches.map(b => b.subject || b.quote);
      replies = line.branch_list.map((b, i) => b.msg_quote_subject ? branches[i].quote : '');
      sides.forEach((side, i) => {
        const text = side?.find('txt_tell')?.text;
        if (!text) return;
        text.set(options[i] || '');
        // Align the rendered glyphs, whose baseline can differ between the bitmap fonts.
        const { view, w, h } = text;
        const ink = view.getLocalBounds();
        const scale = Math.min(1, w / (ink.width || 1), h / (ink.height || 1));
        view.scale.set(scale);
        view.position.set((w - ink.width * scale) / 2 - ink.x * scale,
          (h - ink.height * scale) / 2 - ink.y * scale);
      });
      large.forEach((l, i) => {
        l?.find('txt_tell')?.text?.set(replies[i] || '');
        const lk = locks?.[i];
        if (!lk) return;
        const lp = l?.find(`root_tell_locked_${i ? 'right' : 'left'}`);
        const how = tr(lk.how.replace(/\s+/g, ' '));
        lp?.find('txt_title')?.text?.set(t('adv_lock_condition_title_txt'));
        if (lk.stat) lp?.find('root_none_condition_one')?.find('txt_ex_01')?.text?.set(how);
        else {
          const one = lp?.find('root_exist_condition_one');
          one?.find('txt_ex_01')?.text?.set(t('shell_obtain_key', tr(lk.name)));
          one?.find('txt_obtain_title')?.text?.set(t('adv_how_to_get_txt'));
          one?.find('txt_obtain_ex')?.text?.set(how);
        }
      });
    };
    this.refreshChoiceText = refreshChoiceText;
    refreshChoiceText();
    const moveHandle = x => { handle.view.x = handle.baseX + x; };
    moveHandle(0);
    this.choose.show(true);
    // a route choice announces itself with the 分岐発生 banner (adv_appearance_branch)
    // entry, then the pulse (loop_entry once, loop repeating) until the handle is pressed; again after a press let go of.
    // While waiting, the slider's <<< / >>> arrows shimmer continuously (adv_slider_base_loop).
    let bannerPlayed = false;
    let sliderLoop = { stop: false };
    const startSliderLoop = () => {
      sliderLoop.stop = true;
      const sl = sliderLoop = { stop: false };
      (async () => { while (!sl.stop && token === this.token) await animate(slider, 'adv_slider_base_loop', sl, { realtime: true, noSkip: true }); })();
    };
    const startBanner = (delaySlider = false) => {
      if (!delaySlider) startSliderLoop();
      sides.forEach((side, i) => {
        if (!isLocked(i)) return;
        // The extracted locked state is a zero-duration pose.
        animate(side?.find('root_locked'), 'adv_locked_locked');
      });
      if (!banner) return;
      const p = pulse = { stop: false };
      banner.show(true);
      if (!bannerPlayed) { bannerPlayed = true; this.stage.playSe('branch_in01', 0.55); }
      const root = banner.find('anim_root');
      (async () => {
        await animate(root, 'adv_appearance_branch_entry', p);
        await animate(root, 'adv_appearance_branch_loop_entry', p);
        while (!p.stop && token === this.token) await animate(root, 'adv_appearance_branch_loop', p);
      })();
    };
    const stopBanner = () => {
      sliderLoop.stop = true;
      if (!banner) return;
      const p = pulse;
      p.stop = true;
      animate(banner.find('anim_root'), 'adv_appearance_branch_out').then(() => { if (pulse === p) banner.show(false); });
    };
    startBanner(true);
    const sliderEntry = animate(slider, 'adv_slider_base_entry');
    animate(handle.find('anim_root'), 'adv_choose_handle_entry');
    await Promise.all([anim(0, 'entry'), anim(1, 'entry'), sliderEntry]);
    if (token !== this.token) { pulse.stop = true; sliderLoop.stop = true; return 0; }
    startSliderLoop();
    const st = this.stage;
    // press: the scene becomes a card, the slider switches to its pressed states
    const press = () => {
      stopBanner();
      return Promise.all([
        st.cardPress(),
        animate(slider, 'adv_slider_base_entry_pressed'),
        animate(handle.find('anim_root'), 'adv_choose_handle_entry_pressed'),
        anim(0, 'entry_pressed'), anim(1, 'entry_pressed'),
      ]);
    };
    // the handle past an option's collider selects it (its Subaru grows, its reply opens); back inside, it lets go of it
    let selected = -1;
    const select = s => {
      if (s === selected) return;
      const old = selected;
      selected = s;
      if (old >= 0) {
        anim(old, 'selected_back');
        if (replies[old] || isLocked(old)) animL(old, `adv_tell_large_back_${lr[old]}`).then(() => { if (selected !== old) large[old].show(false); });
      }
      if (s >= 0) {
        this.stage.playSe('gage_move', 0.3);
        anim(s, 'selected_entry');
        if (replies[s] || isLocked(s)) { large[s].show(true); animL(s, `adv_tell_large_entry_${lr[s]}`); }
      }
    };
    let pick, stopGlow = null;
    if ((this.auto || this.chooser) && !this.askChoices) {
      pick = this.chooser ? this.chooser(line, line.branch_list) : c.taken;
      if (isLocked(pick) && !isLocked(1 - pick)) pick = 1 - pick;
      const shown = c.shown ?? CHOICE_DEFAULT + CHOICE_TIMES.press + (performance.now() - lineStart) / 1000;
      const until = (shown - CHOICE_TIMES.press) * 1000 / this.timeScale - (performance.now() - lineStart);
      await sleep(Math.max(0, until));
    } else {
      if (this.tapSkips) setSkipping(false);          // the choice waits for the player: a fast-forward ends here
      this.skipLine = false;
      const r = await this.holdChoice({ token, press, select, getSelected: () => selected, anim, slider, handle, moveHandle, startBanner, isLocked });
      pick = r.pick;
      stopGlow = r.stopGlow;
      this.pendingChoice = null;
    }
    if (token !== this.token) { pulse.stop = true; stopGlow?.(); return pick; }
    if (!stopGlow) {
      // auto, or a key: the press, then the handle dragged to the chosen end
      await press();
      if (token !== this.token) { pulse.stop = true; st.destroyPressCard(); return pick; }
      stopGlow = this.handleGlow(handle);
      const dir = pick ? 1 : -1;
      const dragMs = (CHOICE_TIMES.press - CHOICE_TIMES.select) * 1000 / this.timeScale - 100;
      await st.tween(Math.max(100, dragMs), t => {
        const x = HANDLE_END * t * t;
        moveHandle(dir * x);
        if (x >= HANDLE_SELECT) select(pick);
      });
      if (token !== this.token) { pulse.stop = true; stopGlow?.(); st.destroyPressCard(); return pick; }
    }
    // release: the card drops (05 1:02.0 still shows it with the reply up), the slider and
    // the other option leave, then the reply's decide effect
    st.cardDrop(pick);
    stopGlow();
    animate(slider, 'adv_slider_base_out_pressed');
    animate(handle.find('anim_root'), 'adv_choose_handle_out_pressed');
    anim(1 - pick, 'out_pressed');
    await sleep((CHOICE_TIMES.select - CHOICE_TIMES.decide) * 1000 / this.timeScale);
    if (token !== this.token) { pulse.stop = true; return pick; }
    await Promise.all([
      anim(pick, 'decide'),
      replies[pick] ? animL(pick, `adv_tell_large_decide_${lr[pick]}`)
                    : sleep(CHOICE_TIMES.decide * 1000 / this.timeScale),
    ]);
    if (token !== this.token) { pulse.stop = true; return pick; }
    this.choose.show(false);
    moveHandle(0);
    this.largeShown = replies[pick] ? large[pick] : null;
    this.largeSide = lr[pick];
    this.pendingGain = line.branch_list[pick]?.gain_points;   // shown during the hold after the choice
    // Route change feedback (adv_get_new_root_cell): shown when a setjunction choice moves into a new route
    this.pendingRoute = route ? this.routeChangeFor(line, pick) : null;
    this.dispatchEvent(new CustomEvent('choice', { detail: { line, options, pick } }));
    return pick;
  }

  // Follow the chosen branch (without crossing another setjunction) to find if it enters a different route.
  routeChangeFor(line, pick) {
    const scenes = this.section?.scenes;
    if (!scenes?.length) return null;
    const scRoute = new Map(scenes.map(s => [s.num, s.route]));
    const curRoute = scRoute.get(line._src?.scene ?? this.scene) || null;
    const startId = this.nextOf(line, pick);
    if (!startId) return null;
    const seen = new Set([line.scenario_id]);
    const queue = [startId];
    while (queue.length && seen.size < 200) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      const node = this.byId.get(id);
      if (!node) continue;
      const r = scRoute.get(node._src?.scene);
      if (r && r !== curRoute) return r;
      if (node.branch_list?.length > 1 && (node.command || []).some(c => /setjunction/i.test(c))) continue;
      for (let i = 0; i < (node.branch_list?.length || 0); i++) {
        const nxt = this.nextOf(node, i);
        if (nxt && !seen.has(nxt)) queue.push(nxt);
      }
    }
    return null;
  }

  // Play mode: the player holds the choice and drags, as on the phone (ADVSliderManager OnPointerDown / OnBeginDrag): a press
  // anywhere above the menu row presses the slider (the scene shrinks into a card); the handle follows the pointer, and past
  // an option's collider it selects it, its reply opening in the large bubble; dragging back or across switches. Released
  // with an option selected, that option is picked (the caller plays the rest: the card drops, the reply's decide). Released
  // with none, or after dragging up (CANCEL_UP), the press is undone and the choice waits again. Left / right and 1 / 2
  // still pick by key while nothing is held. Resolves with { pick, stopGlow } (stopGlow null when picked by key: the caller
  // then plays the whole press and drag).
  holdChoice({ token, press, select, getSelected, anim, slider, handle, moveHandle, startBanner, isLocked = () => false }) {
    if (this.uiHidden) this.setUiMode(0);
    return new Promise(resolve => {
      const stage = this.app.stage;
      const at = e => e.data.getLocalPosition(this.gui.view);
      let hold = null, busy = false, stopGlow = null;
      const off = () => {
        stage.off('pointerdown', down); stage.off('pointermove', move);
        stage.off('pointerup', up); stage.off('pointerupoutside', up); stage.off('pointercancel', cancel);
        this.pendingChoice = null;
        this.updateUiModeBtn();
      };
      const done = (pick, glow) => { off(); resolve({ pick, stopGlow: glow }); };
      // keys (main.js), and stop() (a new token: the scene, the pressed card with it, is being cleared)
      this.pendingChoice = side => {
        if (token !== this.token) { stopGlow?.(); this.stage.cardUnpress(); done(side, null); return; }
        if (hold || busy) return;
        if (isLocked(side)) { this.stage.playSe?.('key_try01'); return; }      // a key: a locked option is not picked
        done(side, null);
      };
      this.updateUiModeBtn();
      const down = e => {
        if (hold || busy || e.data.button === 2 || this.backlog?.isOpen || this.blockInput?.()) return;
        const p = at(e);
        if (p.y > 1920 - 260) return;                 // the menu row (onTap)
        hold = { id: e.data.pointerId, x0: p.x, y0: p.y, released: false, cancel: false };
        busy = true;
        stopGlow = this.handleGlow(handle);
        press().then(() => { busy = false; if (hold?.released) letGo(); });
      };
      const move = e => {
        if (!hold || (hold.id != null && e.data.pointerId != null && e.data.pointerId !== hold.id)) return;
        const p = at(e);
        hold.cancel = hold.y0 - p.y > CANCEL_UP;
        const x = hold.cancel ? 0 : Math.max(-HANDLE_END, Math.min(HANDLE_END, p.x - hold.x0));
        moveHandle(x);
        select(hold.cancel ? -1 : x >= HANDLE_SELECT ? 1 : x <= -HANDLE_SELECT ? 0 : -1);
      };
      const up = e => {
        if (!hold || (hold.id != null && e?.data?.pointerId != null && e.data.pointerId !== hold.id)) return;
        hold.released = true;
        if (!busy) letGo();
      };
      const cancel = e => {
        if (!hold || (hold.id != null && e?.data?.pointerId != null && e.data.pointerId !== hold.id)) return;
        hold.cancel = true;
        hold.released = true;
        if (!busy) letGo();
      };
      const letGo = () => {
        const s = getSelected();
        const h = hold;
        hold = null;
        // released on a locked option: its lock sounds (key_try01) and the choice waits again
        if (s >= 0 && !h.cancel && isLocked(s)) this.stage.playSe?.('key_try01');
        if (s >= 0 && !h.cancel && !isLocked(s)) {
          this.swallowTap = true;                     // the pointertap that follows this release
          setTimeout(() => { this.swallowTap = false; }, 300);
          done(s, stopGlow);
          return;
        }
        // nothing picked: back to the waiting slider
        busy = true;
        select(-1);
        stopGlow?.();
        stopGlow = null;
        const x0 = handle.view.x - handle.baseX;
        Promise.all([
          this.stage.cardUnpress(),
          animate(slider, 'adv_slider_base_back'),
          animate(handle.find('anim_root'), 'adv_choose_handle_back'),
          anim(0, 'back'), anim(1, 'back'),
          this.stage.tween(120, t => moveHandle(x0 * (1 - t))),
        ]).then(() => {
          busy = false;
          if (token === this.token) startBanner();
        });
      };
      stage.on('pointerdown', down);
      stage.on('pointermove', move);
      stage.on('pointerup', up);
      stage.on('pointerupoutside', up);
      stage.on('pointercancel', cancel);
    });
  }

  // The handle's glow while it is held (adv_choose_handle_eff_on: its particle system):
  // two bursts every second (at 0 and 0.4 s) of Default-ParticleSystem dots, each living
  // 0.5 s, growing from 9% to 500 GUI units and fading out. Returns a stop function.
  handleGlow(handle) {
    const root = handle.find('anim_root');
    if (!root) return () => {};
    const layer = new PIXI.Container();
    layer.position.set(root.rect.w / 2, root.rect.h / 2);
    root.view.addChildAt(layer, 0);
    const tex = PIXI.Texture.from('/ui/Default-ParticleSystem.png');
    let t = 0, next = 0, on = true;
    const dots = [];
    everyTick(() => {
      if (!on) {
        layer.destroy({ children: true });
        return false;
      }
      t += PIXI.Ticker.shared.deltaMS / 1000;
      while (t >= next) {
        for (let k = 0; k < 2; k++) {
          const d = new PIXI.Sprite(tex);
          d.anchor.set(0.5);
          d.born = next;
          layer.addChild(d);
          dots.push(d);
        }
        next += next % 1 < 0.2 ? 0.4 : 0.6;
      }
      for (const d of [...dots]) {
        const age = (t - d.born) / 0.5;
        if (age >= 1) {
          layer.removeChild(d);
          dots.splice(dots.indexOf(d), 1);
          continue;
        }
        d.width = d.height = 500 * (0.09 + 0.91 * age);
        d.alpha = 1 - age;
      }
    });
    return () => { on = false; };
  }

  // Smooth vertical bounce on the dialogue bubble's next-page arrow (root_page_arrow -> ic_arrow)
  startArrowBounce(arrow) {
    this.stopArrowBounce();
    if (!arrow) return;
    arrow.show(true);
    const ic = arrow.find('ic_arrow') || arrow;
    if (ic.baseY == null) ic.baseY = ic.view.y;
    ic.view.y = ic.baseY;
    let on = true;
    const t0 = performance.now();
    everyTick(() => {
      if (!on || !arrow.view.visible || ic.view.destroyed) {
        if (!ic.view.destroyed) ic.view.y = ic.baseY;
        return false;
      }
      const phase = ((performance.now() - t0) % 850) / 850;
      // crisp downward dip and bounce back (0 -> +7 -> 0 GUI units)
      ic.view.y = ic.baseY + Math.sin(phase * Math.PI) * 7;
    });
    this.arrowStop = () => {
      on = false;
      if (!ic.view.destroyed && ic.baseY != null) ic.view.y = ic.baseY;
    };
  }

  stopArrowBounce() {
    this.arrowStop?.();
    this.arrowStop = null;
  }

  // A choice's reward on the points bar (02 10:02.0-10:03.6, during the blurred hold): each
  // changed value pops an adv_get_point_cell (+N with its arrow and sparkles), rolls its number
  // smoothly from old -> new, plays point_get SE, and pulses the stat box's up/down arrow.
  async gainPoints(gain, cancel = null) {
    if (!gain?.some(Boolean)) return;
    const oldPts = [...this.points];
    const newPts = oldPts.map((v, i) => Math.max(0, v + (gain[i] || 0)));
    this.points = [...newPts];
    const total = gain.reduce((s, g) => s + Math.abs(g || 0), 0);
    const changed = gain.filter(Boolean).length;
    this.stage.playSe(total >= 50 || changed > 1 ? 'point_get2' : 'point_get1', 0.55);
    // Smooth real-time number roll-up / roll-down over 550 ms (click/tap snaps immediately)
    const roll = new Promise(resolve => {
      const t0 = performance.now(), dur = 550;
      everyTick(() => {
        const p = cancel?.stop ? 1 : Math.min(1, (performance.now() - t0) / dur);
        const e = 1 - (1 - p) ** 3;
        this.pointNodes.forEach((n, i) => {
          if (!gain[i]) return;
          const v = Math.round(oldPts[i] + (newPts[i] - oldPts[i]) * e);
          n.find('txt_value')?.text?.set(String(v));
        });
        if (p >= 1) { resolve(); return false; }
      });
    });
    const pops = Promise.all(gain.map(async (g, i) => {
      if (!g) return;
      const node = this.pointNodes[i], dir = g > 0 ? 'up' : 'down';
      if(node?.badge) return this.showPointDelta(node,newPts[i]-oldPts[i],cancel);
      const holder = node?.find('root_point_get');
      if (!holder) return;
      const cell = await instantiate('adv_get_point_cell', holder.rect.w, holder.rect.h, null, true);
      if (cancel?.stop) {
        cell.view.destroy({ children: true });
        node.find(`ic_arrow_${dir}`)?.show(false);
        return;
      }
      for (const k of ['root_point_up', 'root_point_down', 'root_point_up_memory_card']) cell.find(k)?.show(k === `root_point_${dir}`);
      cell.find(`root_point_${dir}`)?.find('txt_value')?.text?.set(`${g > 0 ? '+' : ''}${g}`);
      holder.view.addChild(cell.view);
      const arrowLoop = async () => {
        await animate(node.find('anim_root'), `adv_point_ui_entry_arrow_${dir}`, cancel, { realtime: true, noSkip: true });
        if (!cancel?.stop) await animate(node.find('anim_root'), `adv_point_ui_entry_arrow_${dir}`, cancel, { realtime: true, noSkip: true });
        node.find(`ic_arrow_${dir}`)?.show(false);
      };
      await Promise.all([
        animate(cell.find('anim_root'), `adv_get_point_cell_entry_${dir}`, cancel, { realtime: true, noSkip: true }),
        arrowLoop(),
      ]);
      if (!cell.view.destroyed) {
        holder.view.removeChild(cell.view);
        cell.view.destroy({ children: true });
      }
    }));
    await Promise.all([roll, pops]);
  }

  // "ルートが変化した" / "{route}へ移行" banner (adv_get_new_root_cell inside root_reward/root_01)
  async showRouteChange(destLabel, token, cancel = null) {
    const rw = this.gui?.find('root_reward');
    const slot = rw?.find('root_01');
    if (!rw || !slot) return;
    this.stage.playSe('step_on_branch01', 0.6);
    rw.show(true);
    const cell = await instantiate('adv_get_new_root_cell', 0, 0, null, true);
    if (token !== this.token || cancel?.stop) {
      cell.view.destroy({ children: true });
      if (!slot.view.children.length) rw.show(false);
      return;
    }
    // Hide unmasked Unity fill strips so the clean reward bar + glow + titles render faithfully
    cell.find('root_eff')?.show(false);
    const base1 = cell.find('img_base_01');
    const base2 = cell.find('img_base_02');
    const light = cell.find('eff_light_01');
    const eff = cell.find('txt_eff');
    const title = cell.find('txt_title');
    eff?.text?.set(t('adv_get_new_root_eff'));
    title?.text?.set(t('adv_get_new_root', trRoute(destLabel)));
    if (title?.text) title.text.view.alpha = 0;
    if (eff?.text) eff.text.view.alpha = 0;
    if (light?.image) { light.image.blendMode = PIXI.BLEND_MODES.ADD; light.image.alpha = 0; }
    cell.view.alpha = 0;
    slot.view.addChild(cell.view);
    const rtTween = (ms, fn) => new Promise(resolve => {
      if (cancel?.stop || token !== this.token || cell.view.destroyed) { resolve(); return; }
      const t0 = performance.now();
      everyTick(() => {
        if (cancel?.stop || token !== this.token || cell.view.destroyed) { resolve(); return false; }
        const p = Math.min(1, (performance.now() - t0) / ms);
        fn(p);
        if (p >= 1) { resolve(); return false; }
      });
    });
    // Phase 1: bar sweeps in + crest glow bursts + "ルートが変化した" appears
    await rtTween(320, p => {
      const e = 1 - (1 - p) ** 3;
      cell.view.alpha = e;
      if (base1) base1.view.scale.set(0.3 + 0.7 * e, 1);
      if (base2) base2.view.scale.set(0.6 + 0.4 * e);
      if (eff?.text) eff.text.view.alpha = e;
      if (light?.image) { light.image.alpha = Math.sin(p * Math.PI) * 0.9; light.view.scale.set(0.9 + 0.35 * p); }
    });
    await rtTween(520, () => {});
    // Phase 2: crossfade "ルートが変化した" -> "{dest}へ移行"
    await rtTween(260, p => {
      if (eff?.text) eff.text.view.alpha = 1 - p;
      if (title?.text) title.text.view.alpha = p;
      if (light?.image) light.image.alpha = Math.sin(p * Math.PI) * 0.45;
    });
    await rtTween(950, () => {});
    // Phase 3: smooth fade out
    await rtTween(280, p => {
      cell.view.alpha = 1 - p;
    });
    if (!cell.view.destroyed) {
      slot.view.removeChild(cell.view);
      cell.view.destroy({ children: true });
    }
    if (!slot.view.children.length) rw.show(false);
  }

  async titleCard(section, sceneNum, token = this.token) {
    const meta = section.scenes?.find(s => s.num === sceneNum);
    if (!meta || this.holdSkip) return;
    // Clear instant-text fast-forward so the title card plays visibly unless the player taps again (like wipes).
    if (this.tapSkips) setSkipping(false);
    // 1080x1920 like the GUI and scaled with it: img_bg (1440x1920) then exactly fills the 3:4 screen.
    // Preload both the route's start background texture and the clip before adding the card to the stage, and
    // cover the full 3:4 width with a synchronously valid black cover on frame 0 so img_bg never flashes uncovered.
    const bgUrl = `/ui/adv_start_bg_${/IF/.test(section.route) ? 'if' : 'normal'}_01.png`;
    const [card, bgTex] = await Promise.all([
      instantiate('adv_scene_start_ui', 1080, 1920, null, true),
      PIXI.Texture.fromURL(bgUrl).catch(() => null),
      loadClip('adv_scene_start_ui_entry_01'),
    ]);
    if (token !== this.token || this.holdSkip) { card.view.destroy({ children: true }); return; }
    card.find('root_txt_scene')?.show(false);
    // first character in pink (sampled from the recordings, 05 16:35)
    const title = tr(meta.name.replace(/\[♪\]/g, ''));
    card.find('txt_title')?.text?.set(`<color=#F098F8>${title[0] || ''}</color>${title.slice(1)}`);
    card.find('txt_sub')?.text?.set(trRoute(section.route || '本編'));
    // the prefab's texture is the IF one; the main route uses adv_start_bg_normal_01
    const vis = getVis();
    const fullW = Math.max(1440, vis.w);
    const bg = card.find('img_bg');
    if (bg?.image) {
      bg.image.texture = bgTex || PIXI.Texture.from(bgUrl);
      if (bg._origW == null) { bg._origW = bg.image.width; bg._origX = bg.view.x; }
      bg.image.width = vis.wide ? fullW : bg._origW;
      bg.view.x = vis.wide ? (1080 - fullW) / 2 : bg._origX;
    }
    const black = card.find('img_black');
    if (black?.image) {
      black.view.x = (1080 - fullW) / 2;
      black.image.texture = PIXI.Texture.WHITE;
      black.image.tint = 0x000000;
      black.image.width = fullW;
      black.image.height = 1920;
      black.image.alpha = 1;
    }
    for (const k of ['txt_title', 'txt_sub']) { const n = card.find(k); if (n?.text) n.text.view.alpha = 0; }
    for (let i = 1; i <= 5; i++) { const ef = card.find(`anim_eff_0${i}`); if (ef?.image) ef.image.alpha = 0; }
    for (const p of Object.values(this.panels)) p.show(false);
    this.gui.view.addChild(card.view);
    this.stage.playSe('scene_title', 0.55);
    const cancel = this.titleCancel = { stop: false };
    await animate(card.find('anim_root'), 'adv_scene_start_ui_entry_01', cancel);
    if (this.titleCancel === cancel) this.titleCancel = null;
    if (!card.view.destroyed) {
      this.gui.view.removeChild(card.view);
      card.view.destroy({ children: true });
    }
  }

  // Load what the coming lines need while this one plays, so that the next line does not wait for it: backgrounds (Pixi's
  // texture cache), Live2D models (Stage.model keeps them), the voice, sound and music clips (Stage.takeAudio hands them out).
  // Every branch, preloadAhead lines deep; each line once per play.
  preload(line) {
    if (!this.preloadAhead || !line) return;
    const seen = new Set();
    let frontier = [line];
    for (let d = 0; d <= this.preloadAhead && frontier.length; d++) {
      const next = [];
      for (const x of frontier) {
        if (!x || seen.has(x.scenario_id)) continue;
        seen.add(x.scenario_id);
        if (!this.preloaded.has(x)) { this.preloaded.add(x); this.preloadLine(x); }
        for (const b of x.branch_list) {
          const t = b.transition_list?.[0];
          if (t && t.next_scenario_label !== 'FINISH') next.push(this.byId.get(t.next_scenario_id));
        }
      }
      frontier = next;
    }
  }

  preloadLine(x) {
    const st = this.stage;
    if (x.bg_picture) st.preloadBackground(x.bg_picture);
    // the cards show() can put up: the line's `character` entries, the detected card, the speaker's model
    const ids = new Set((x.character || '').split('\n').map(c => c.split(':')[0].trim().toLowerCase()).filter(Boolean));
    if (typeof x._src?.card === 'string') ids.add(x._src.card);
    const speaker = this.speakers?.[x.msg_character];
    if (speaker) ids.add(speaker);
    for (const id of ids) st.model(id);
    // the voice show() plays: a story clip by its name, a cue (vo_adv_<bank>,<cue>) by its cue
    const v = (x.voice || '').split('\n').map(s => s.trim()).find(Boolean);
    if (v) st.preloadAudio(`/voice/${v.includes('advs_') ? v : v.includes(',') ? v.split(',')[1].trim() : v}.ogg`);
    if (x.se) st.preloadAudio(`/se/${x.se}.ogg`);
    for (const cell of x.command || []) for (const a of parseCommand(cell)) if (a[0] === 'se' && a[1]) st.preloadAudio(`/se/${a[1].trim()}.ogg`);
    if (x.bg_music) st.preloadAudio(`/bgm/${x.bg_music}.ogg`);
  }

  nextOf(line, branchIndex) {
    const b = line.branch_list[branchIndex] || line.branch_list[0];
    const t = b?.transition_list?.[0];
    if (!t || t.next_scenario_label === 'FINISH') return null;
    return t.next_scenario_id;
  }

  async showMovie(line, token) {
    const videoName = (line.video || '').trim();
    if (!videoName) return this.nextOf(line, 0);
    const st = this.stage;
    for (const p of Object.values(this.panels)) p.show(false);
    const meta = this.movies.get(videoName);
    const generated = this.movieSubtitles?.[videoName];
    const scoped = this.videos.get(videoName)?.command_list;
    const jaSource = (scoped?.length ? scoped : meta?.command_list ?? [])
      .filter(cue => cue.serif?.trim())
      .sort((a, b) => a.timeline_ms - b.timeline_ms);
    const resolveSubs = (lang, useHd) => {
      if (lang !== 'ja' && Array.isArray(generated)) {
        return {
          subs: useHd ? generated : generated.filter(cue => !cue.hdOnly),
          isBilingual: true,
        };
      }
      return { subs: jaSource, isBilingual: false };
    };
    const computeSubtitle = (subs, ms, lang, isBilingual) => {
      if (isBilingual) {
        return subs
          .filter(c => ms >= c.timeline_ms && ms < (c.end_ms ?? c.timeline_ms + 4000))
          .map(c => (c[lang] || c.en || '').trim())
          .filter(Boolean)
          .join('\n');
      }
      let index = -1;
      for (let i = subs.length - 1; i >= 0; i--) {
        if (subs[i].timeline_ms <= ms) { index = i; break; }
      }
      const cue = subs[index];
      const end = cue && Math.min(subs[index + 1]?.timeline_ms ?? Infinity,
        cue.end_ms ?? cue.timeline_ms + 4000);
      if (!cue || ms >= end) return '';
      const speaker = cue.speaker ? (lang === 'ja' ? `（${cue.speaker}）\n` : `(${trSpeaker(cue.speaker)})\n`) : '';
      return speaker + (cue[lang] || tr(cue.serif));
    };

    const subText = this.subtitle ||= this.makeSubtitle();
    subText.set('');
    this.cmds.coverAll(false);
    this._movieActive = true;
    this.applyUiMode();                          // the game hides LOG/AUTO/SPEED during clips
    try {
      await this.cmds.run(line, 1, token);         // Movie_Init: card in, command[1], then the clip
      if (token !== this.token) return null;

      const isDev = document.body.classList.contains('dev');
      let playedOverlay = false;
      if (!isDev) {
        const tryHd = settings.hdMovies !== false
          && Boolean(this.hdMovies?.[videoName])
          && canPlayH264();
        if (tryHd) {
          playedOverlay = await this.playMovieOverlay(line, token, {
            src: `/movie-hd/${videoName}.mp4`,
            isHd: true,
          }, resolveSubs, computeSubtitle);
        }
        if (!playedOverlay && token === this.token) {
          playedOverlay = await this.playMovieOverlay(line, token, {
            src: `/movie/${videoName}.webm`,
            isHd: false,
          }, resolveSubs, computeSubtitle);
        }
      }
      if (token !== this.token) return null;

      if (!playedOverlay && isDev) {
        await new Promise(resolve => {
          let over = false;
          const done = () => {
            if (over) return;
            over = true;
            if (st.movie === video) st.stopMovie();
            resolve();
          };
          const video = st.playMovie(videoName, meta?.geometry, done);
          video.addEventListener('error', done, { once: true });
          if (this.holdSkip) done();
          this.dispatchEvent(new CustomEvent('textStart', { detail: { line, t: performance.now() } }));
          let previous = null, lang = null;
          everyTick(() => {
            if (over) return false;
            if (token !== this.token || st.movie !== video) { done(); return false; }
            const curLang = getLang();
            const { subs, isBilingual } = resolveSubs(curLang, false);
            const nextText = computeSubtitle(subs, video.currentTime * 1000, curLang, isBilingual);
            if (previous === nextText && lang === curLang) return;
            previous = nextText;
            lang = curLang;
            subText.set(nextText);
          });
        });
      }
      if (token !== this.token) return null;
      return this.nextOf(line, 0);
    } finally {
      subText.set('');
      this._movieActive = false;
      this.applyUiMode();
    }
  }

  playMovieOverlay(line, token, { src, isHd }, resolveSubs, computeSubtitle) {
    const overlay = document.getElementById('hd-movie');
    const video = document.getElementById('hd-movie-video');
    const subEl = document.getElementById('hd-movie-sub');
    const hud = document.getElementById('hd-movie-hud');
    const modeBtn = document.getElementById('hd-movie-mode');
    const skipBtn = document.getElementById('hd-movie-skip');
    if (!overlay || !video || !subEl || !hud || !modeBtn || !skipBtn) return Promise.resolve(false);
    if (this.holdSkip) return Promise.resolve(true);

    return new Promise(resolve => {
      let settled = false;
      let started = false;
      let hudTimer = null;
      let subTimer = null;
      let previous = null;
      let prevLang = null;
      let lastMediaTime = 0;
      let lastProgressAt = performance.now();

      const appWasRunning = Boolean(this.app?.ticker?.started);
      const sharedWasRunning = Boolean(PIXI.Ticker.shared.started);
      this.app?.ticker?.stop();
      PIXI.Ticker.shared.stop();
      document.body.classList.add('hd-movie-active');

      const updateHudLabels = () => {
        const crop = isHd && !!settings.hdMovieCrop;
        overlay.classList.toggle('crop', crop);
        modeBtn.hidden = !isHd;
        modeBtn.textContent = crop ? t('movie_hd_fit') : t('movie_hd_fill');
        skipBtn.textContent = isAndroid ? t('movie_hd_skip_hint_mobile') : t('movie_hd_skip_hint');
      };
      const showHud = (sticky = false) => {
        updateHudLabels();
        hud.hidden = false;
        clearTimeout(hudTimer);
        if (!sticky) hudTimer = setTimeout(() => { hud.hidden = true; }, 3200);
      };
      const syncSubtitle = () => {
        if (settled) return;
        if (token !== this.token || this.holdSkip) { finish(true); return; }
        const curTime = video.currentTime || 0;
        if (curTime > lastMediaTime + 0.01) {
          lastMediaTime = curTime;
          lastProgressAt = performance.now();
        } else if (document.hidden) {
          lastProgressAt = performance.now();
        } else if (hud.hidden && performance.now() - lastProgressAt >= 3500) {
          showHud(true);
        }
        const curLang = getLang();
        const { subs, isBilingual } = resolveSubs(curLang, isHd);
        const nextText = computeSubtitle(subs, curTime * 1000, curLang, isBilingual);
        if (previous !== nextText || prevLang !== curLang) {
          previous = nextText;
          prevLang = curLang;
          subEl.textContent = nextText;
          subEl.hidden = !nextText;
        }
      };
      const finish = outcome => {
        if (settled) return;
        settled = true;
        clearTimeout(hudTimer);
        clearInterval(subTimer);
        this.skipActiveHdMovie = null;
        window.removeEventListener('keydown', onKey, true);
        overlay.removeEventListener('click', onOverlayClick);
        modeBtn.removeEventListener('click', onModeClick);
        skipBtn.removeEventListener('click', onSkipClick);
        video.removeEventListener('playing', onStarted);
        video.removeEventListener('loadeddata', onStarted);
        video.removeEventListener('timeupdate', syncSubtitle);
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('error', onError);
        this.syncWakeLock();
        releaseMedia(video);
        video.removeAttribute('src');
        video.load();
        hud.hidden = true;
        subEl.hidden = true;
        subEl.textContent = '';
        overlay.hidden = true;
        overlay.style.opacity = '';
        document.body.classList.remove('hd-movie-active');
        if (sharedWasRunning) {
          PIXI.Ticker.shared.lastTime = performance.now();
          PIXI.Ticker.shared.start();
        }
        if (appWasRunning) this.app?.ticker?.start();
        resolve(outcome);
      };

      const onStarted = () => {
        started = true;
        lastProgressAt = performance.now();
      };
      const onEnded = () => finish(true);
      const onError = () => {
        console.error('MOVIE_ERR', line.video, isHd ? 'hd' : 'webm', video.error?.code, video.error?.message || '');
        finish(started || !isHd);
      };
      const STOP_KEYS = new Set([
        'l', 'L', 'h', 'H', 'a', 'A', 's', 'S', 'v', 'V', 'f', 'F', 'b', 'B', 'm', 'M',
        'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '1', '2', 'F2',
      ]);
      const onKey = e => {
        if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
          return;
        }
        if (STOP_KEYS.has(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      const onOverlayClick = e => {
        e.stopPropagation();
        if (video.muted && (voiceVol > 0 || bgmVol > 0)) {
          video.muted = false;
          playMedia(video, { retryOnGesture: true }).catch(() => {});
          showHud();
          return;
        }
        if (started && video.paused) {
          playMedia(video, { retryOnGesture: true }).catch(() => {});
          showHud();
          return;
        }
        if (hud.hidden) showHud();
        else finish(true);
      };
      const onModeClick = e => {
        e.stopPropagation();
        settings.hdMovieCrop = !settings.hdMovieCrop;
        saveSettings();
        showHud();
      };
      const onSkipClick = e => {
        e.stopPropagation();
        finish(true);
      };

      this.skipActiveHdMovie = () => { finish(true); return true; };
      updateHudLabels();
      hud.hidden = true;
      subEl.hidden = true;
      subEl.textContent = '';
      overlay.style.opacity = '';
      overlay.hidden = false;

      const voiceVol = settings.voice ?? 1;
      const bgmVol = settings.bgm ?? 0.8;
      video.muted = voiceVol <= 0 && bgmVol <= 0;
      video.volume = Math.max(0, Math.min(1, Math.max(voiceVol, bgmVol)));
      video.src = src;

      window.addEventListener('keydown', onKey, true);
      overlay.addEventListener('click', onOverlayClick);
      modeBtn.addEventListener('click', onModeClick);
      skipBtn.addEventListener('click', onSkipClick);
      video.addEventListener('playing', onStarted, { once: true });
      video.addEventListener('loadeddata', onStarted, { once: true });
      video.addEventListener('timeupdate', syncSubtitle);
      video.addEventListener('ended', onEnded, { once: true });
      video.addEventListener('error', onError, { once: true });

      window.ReCollectioNAndroid?.setKeepScreenOn?.(true);
      this.dispatchEvent(new CustomEvent('textStart', { detail: { line, t: performance.now() } }));

      subTimer = setInterval(syncSubtitle, 80);

      playMedia(video, { retryOnGesture: true }).catch(err => {
        if (settled) return;
        console.error('MOVIE_PLAY_ERR', line.video, isHd ? 'hd' : 'webm', err?.name || err);
        if (err?.name === 'NotAllowedError') {
          video.muted = true;
          showHud(true);
          playMedia(video, { retryOnGesture: true }).catch(() => finish(!isHd));
        } else {
          finish(!isHd);
        }
      });
    });
  }

  makeSubtitle() {
    const playLayout = document.body.classList.contains('play');
    const narrow = playLayout && getVis().narrow;
    const view = new PIXI.Container();
    const backdrop = new PIXI.Graphics();
    const caption = label('', { font: 'DB', size: playLayout ? 38 : 30, min: 24,
      w: narrow ? 760 : W - 144, h: 184, color: '#ffffff', valign: 'top', wrap: true });
    view.addChild(backdrop, caption.view);
    view.position.set(narrow ? 160 : 72, playLayout ? H - 60 : 940 * REC);
    view.visible = false;
    this.uiLayer.addChild(view);
    let current = '';
    const redraw = () => {
      if (!playLayout || !current) return;
      const ink = caption.view.getLocalBounds();
      caption.view.y = -ink.bottom;
      backdrop.clear().beginFill(0x0b0711, 0.87)
        .drawRoundedRect(ink.x - 18, -ink.height - 10, ink.width + 36, ink.height + 20, 12).endFill();
    };
    return {
      view,
      layout(isNarrow) {
        const useNarrow = playLayout && !!isNarrow;
        view.x = useNarrow ? 160 : 72;
        caption.w = useNarrow ? 760 : W - 144;
        if (current) { caption.set(current); redraw(); }
      },
      set(text) {
        current = text || '';
        view.visible = !!current;
        if (!current) return;
        caption.set(current);
        redraw();
      },
    };
  }

  status(s) { this.dispatchEvent(new CustomEvent('status', { detail: s })); }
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
