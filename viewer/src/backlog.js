// The talk log (backlog), as the client draws it: Stella.Scenes.ADV2.Log (View, TalkCell, ReuseScroll) with the prefabs
// adv_talk_log_ui and adv_talk_log_cell (docs/notes/play-mode.md, "Backlog").
//
// Layout, in the 1080x1920 GUI design frame (SafeFrame, as the in-game UI), read from the prefabs' RectTransforms:
// - the screen dims to black at 0.85 (bg_black);
// - the list (root_list_item, a ScrollRect) fills the frame above a 244-unit band at the bottom; rows every 234 units
//   (ReuseScroll size 234, padding start 10), 10 rows reused while scrolling (reuseItemNum 10);
// - a 5-unit scrollbar 23 units from the right edge, from 30 below the top (img_scroll_02 track, img_scroll_01 handle);
// - the close button bottom left at (99, 105): btn_sub_menu_03, ic_log and 閉じる.
// A cell (1080x224) is either story text (narration: txt_story, 766 wide at x 64, centred in the cell, #CDB6D3) or a
// speaker's line: root_talk (990 wide, centred, a VerticalLayoutGroup with padding left 47 / top 63 and a ContentSizeFitter)
// holds txt_name at (414, -22) of its top-left and txt_talk (773 wide) below; the voice button (btn_slider_02 / _01,
// ic_voice_01) sits 68 right of the talk text's right edge. A choice line uses ColorSelect "branch": name #FF4895, text
// #FFAACE (normal #D1ABF2 / white). TalkCell.Argument.CanPlayVoice: only a full-voice clip (advs_) gets the button.
// Opening and closing play the adv_talk_log_ui animator's clips on anim_root (extract_ui_anims.py from the APK): _entry
// fades the whole window in over 0.33 s (eased), _out fades it out, _stay / _wait hold it at 1 / 0.
// Not from the client: right-click closes it (the client's own close is the 閉じる button, which also works).
import { playMedia } from './media-lifecycle.js';
import * as PIXI from 'pixi.js';
import { loadPrefab, loadClip, TMPText } from './unityui.js';
import { W, H, releaseMedia } from './stage.js';
import { t, onLangChange } from './i18n.js';
import { settings, getVis } from './shell/ui.js';

const FRAME_W = 1080, FRAME_H = 1920;
const LIST_H = FRAME_H - 244, ROW = 234, PAD = 10, POOL = 10;
const CELL_H = 224;
const COLORS = { story: 0xcdb6d3, name: 0xd1abf2, nameBranch: 0xff4895, talk: 0xffffff, talkBranch: 0xffaace };

const findComp = (node, name, type) => {
  if (node.name === name) return node.components.find(c => c.type === type);
  for (const ch of node.children) { const c = findComp(ch, name, type); if (c) return c; }
  return null;
};

export class Backlog {
  constructor(app, stage = null) {
    this.app = app;
    this.stage = stage;
    this.isOpen = false;
    this.entries = [];
    this.scrollY = 0;
  }

  async init() {
    const [ui, cell] = await Promise.all([loadPrefab('adv_talk_log_ui'), loadPrefab('adv_talk_log_cell')]);
    this.style = {
      story: findComp(cell, 'txt_story', 'TextMeshProUGUI'),
      name: findComp(cell, 'txt_name', 'TextMeshProUGUI'),
      // the talk text sizes its box to its lines (ContentSizeFitter): laid out from the top, its height measured
      talk: { ...findComp(cell, 'txt_talk', 'TextMeshProUGUI'), m_textAlignment: 257 },
      close: findComp(ui, 'txt_title', 'TextMeshProUGUI'),
    };
    const k = Math.min(W / FRAME_W, H / FRAME_H);
    this.k = k;
    this.layer = new PIXI.Container();
    this.layer.visible = false;
    this.layer.interactive = true;
    this.layer.hitArea = new PIXI.Rectangle(-180, 0, 1440, H);
    this.layer.addChild(new PIXI.Graphics().beginFill(0x000000, 0.851).drawRect(-180, 0, 1440, H).endFill());
    this.frame = new PIXI.Container();
    this.frame.scale.set(k);
    this.frame.position.set((W - FRAME_W * k) / 2, (H - FRAME_H * k) / 2);
    this.layer.addChild(this.frame);
    // the list, masked to its viewport
    this.list = new PIXI.Container();
    const mask = this.mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(0, 0, FRAME_W, LIST_H).endFill();
    this.frame.addChild(mask, this.list);
    this.list.mask = mask;
    this.rows = Array.from({ length: POOL }, () => this.makeRow());
    // the scrollbar
    const tex = n => PIXI.Texture.from(`/ui/${n}.png`);
    this.track = new PIXI.Sprite(tex('img_scroll_02'));
    this.track.position.set(FRAME_W - 23 - 5, 30);
    this.track.width = 5;
    this.track.height = LIST_H - 30;
    this.handle = new PIXI.Sprite(tex('img_scroll_01'));
    this.handle.width = 6;
    this.handle.x = this.track.x - 0.5;
    this.frame.addChild(this.track, this.handle);
    // the close button (root_btn at 99, 105 from the bottom left)
    const btn = new PIXI.Container();
    btn.position.set(99, FRAME_H - 105);
    const base = new PIXI.Sprite(tex('btn_sub_menu_03'));
    base.anchor.set(0.5);
    base.width = 147; base.height = 155;
    base.position.set(1.6, 5.5);
    const ic = new PIXI.Sprite(tex('ic_log'));
    ic.anchor.set(0.5);
    ic.width = ic.height = 60;
    ic.position.set(1.6, 5.5 - 29.2);
    const title = new TMPText(this.style.close, 170, 46);
    title.set(t('gallery_bg_select_close'));
    this.closeTitle = title;
    onLangChange(() => this.closeTitle?.set(t('gallery_bg_select_close')));
    title.view.position.set(1.6 - 85, 5.5 + 24 - 23);
    btn.addChild(base, ic, title.view);
    this.frame.addChild(btn);
    this.closeBtn = btn;
    this.app.stage.addChild(this.layer);
    this.bindInput();
    this.applyWideLayout();
  }

  applyWideLayout() {
    if (!this.layer) return;
    const { wide, x0 } = getVis();
    const cw = wide ? 1560 : FRAME_W;
    const cx0 = (FRAME_W - cw) / 2;
    const textW = wide ? 1160 : 773;
    const storyW = wide ? 1160 : 766;
    if (this.mask) {
      this.mask.clear().beginFill(0xffffff).drawRect(cx0, 0, cw, LIST_H).endFill();
    }
    this.track.x = cx0 + cw - 28;
    this.handle.x = this.track.x - 0.5;
    this.closeBtn.x = wide ? x0 + 115 : 99;
    this.rowLayout = {
      cx0, textW, storyW,
      nameX: cx0 + 65,
      talkX: cx0 + 104,
      storyX: cx0 + (wide ? 80 : 64),
      voiceX: cx0 + 104 + textW + (wide ? 76 : 68),
    };
    for (const r of this.rows || []) {
      r.story.w = storyW;
      r.name.w = textW + 40;
      r.talk.w = textW;
      r.jpSub.w = textW;
      r.index = -1;
    }
    if (this.isOpen) {this.measureRows();this.scrollBy(0)}
  }

  makeRow() {
    const view = new PIXI.Container();
    const story = new TMPText(this.style.story, 766, CELL_H);
    story.view.x = 64;
    story.setColor(COLORS.story);
    const name = new TMPText(this.style.name, 812, 53);
    const talk = new TMPText(this.style.talk, 773, 600);
    const jpSub = new TMPText({
      ...this.style.talk,
      m_fontSize: 22, m_fontSizeMax: 22, m_fontSizeMin: 15,
      m_enableAutoSizing: 1, m_enableWordWrapping: 1, m_ellipsis: 1,
      m_lineSpacing: -18, m_textAlignment: 257,
    }, 773, 56);
    jpSub.setColor(0xcebde6);
    const voice = new PIXI.Container();
    const tex = n => PIXI.Texture.from(`/ui/${n}.png`);
    const vb = new PIXI.Sprite(tex('btn_slider_02'));
    vb.anchor.set(0.5); vb.width = vb.height = 78;
    const vf = new PIXI.Sprite(tex('btn_slider_01'));
    vf.anchor.set(0.5); vf.width = vf.height = 78; vf.y = -10;
    const vi = new PIXI.Sprite(tex('ic_voice_01'));
    vi.anchor.set(0.5); vi.width = vi.height = 50; vi.y = -10;
    voice.addChild(vb, vf, vi);
    const bg=new PIXI.Graphics();view.addChild(bg,story.view, name.view, talk.view, jpSub.view, voice);
    this.list.addChild(view);
    return { view,bg, story, name, talk, jpSub, voice, index: -1 };
  }

  // entries: { system, choice, name, text, voice (url or null) }
  open(entries) {
    if (!this.layer) return;
    this.entries = entries; this.measureRows();
    this.isOpen = true;
    this.scrollY = this.maxScroll();                 // the latest line at the bottom
    this.rows.forEach(r => { r.index = -1; });
    this.layout();
    this.layer.alpha = 0;                            // the clip's first frame (_wait) until it has loaded
    this.layer.visible = true;
    this.clip('adv_talk_log_ui_entry');
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    releaseMedia(this.voiceAudio); this.voiceAudio = null;
    this.clip('adv_talk_log_ui_out').then(() => { if (!this.isOpen) this.layer.visible = false; });
    this.onClose?.();
  }

  // the window's animator clip (anim_root m_Alpha, sampled at its fps), on real time: the log is a menu, not game time. A
  // newer clip (close while still opening) takes over.
  async clip(name) {
    const seq = this.clipSeq = (this.clipSeq || 0) + 1;
    const c = await loadClip(name);
    const v = c?.curves?.find(x => x.attr === 'm_Alpha')?.values;
    if (!v || seq !== this.clipSeq) return;
    const t0 = performance.now();
    return new Promise(resolve => {
      const step = () => {
        if (seq !== this.clipSeq) { PIXI.Ticker.shared.remove(step); return resolve(); }
        const t = (performance.now() - t0) / 1000;
        this.layer.alpha = v[Math.min(v.length - 1, Math.floor(t * c.fps))];
        if (t >= c.duration) { PIXI.Ticker.shared.remove(step); resolve(); }
      };
      PIXI.Ticker.shared.add(step);
      step();
    });
  }

  measureRows(){
    const probe=this.rows[0]
    let y=PAD
    this.offsets=this.entries.map(e=>{
      const top=y
      this.fill(probe,e)
      y+=probe.height+14
      return top
    })
    probe.index=-1
    this.contentH=y
  }
  maxScroll() {return Math.max(0,this.contentH-LIST_H)}

  scrollBy(dy) {
    this.scrollY = Math.max(0, Math.min(this.maxScroll(), this.scrollY + dy));
    this.layout();
  }

  // ReuseScroll: the pooled rows show the entries in view
  layout() {
    let first=0
    while(this.offsets[first+1]<=this.scrollY)first++
    this.rows.forEach((r, j) => {
      const i = first + j;
      const e = this.entries[i];
      r.view.visible = !!e;
      if (!e) return;
      if (r.index !== i) { this.fill(r, e); r.index = i; }
      r.view.y = this.offsets[i] - this.scrollY;
    });
    const max = this.maxScroll(), trackH = LIST_H - 30;
    const h = max ? Math.max(40, trackH * LIST_H / (LIST_H + max)) : trackH;
    this.handle.height = h;
    this.handle.y = 30 + (max ? (trackH - h) * this.scrollY / max : 0);
  }

  fill(r, e) {
    const L = this.rowLayout || { storyX: 64, nameX: 65, talkX: 104, voiceX: 104 + 773 + 68 };
    const showJp = !!settings.dualBacklog && !!e.jp && e.jp !== e.text;
    r.story.view.visible = !!e.system;
    r.name.view.visible = r.talk.view.visible = !e.system;
    r.jpSub.view.visible = showJp;
    r.voice.visible = !e.system && !!e.voice;
    const card=h=>{
      r.height=h
      const x=L.cx0+24,w=L.voiceX-x+92
      r.bg.clear().lineStyle(2,0xa18abe,.72).beginFill(e.choice?0x503660:0x2a203d,.94)
        .drawPolygon([x,25,x+22,0,x+w-22,0,x+w,25,x+w,h-25,x+w-22,h,x+22,h,x,h-25]).endFill()
      r.bg.lineStyle(0).beginFill(0xb795e8,.10).drawPolygon([x,25,x+22,0,x+w*.34,0,x,h-25]).endFill()
    }
    if (e.system) {
      card(CELL_H)
      r.story.h = showJp ? 136 : CELL_H;
      r.story.view.position.set(L.storyX, showJp ? 14 : 0);
      r.story.set(e.text);
      r.story.setColor(COLORS.story);
      if (showJp) {
        r.jpSub.set(e.jp);
        r.jpSub.setColor(0xcebde6);
        r.jpSub.view.position.set(L.storyX, 152);
      }
      return;
    }
    r.name.set(e.name);
    r.name.setColor(e.choice ? COLORS.nameBranch : COLORS.name);
    r.talk.h=720;r.jpSub.h=480;
    r.talk.set(e.text);
    r.talk.setColor(e.choice ? COLORS.talkBranch : COLORS.talk);
    // root_talk sized to its content (63 + the talk text) and centred in the cell
    const { size, lines, lh } = r.talk.lay;
    const talkH = (lines.length - 1) * lh + size;
    let jpH = 0;
    if (showJp) {
      r.jpSub.set(e.jp);
      r.jpSub.setColor(0xcebde6);
      const jl = r.jpSub.lay;
      jpH = 8 + (jl.lines.length - 1) * jl.lh + jl.size;
    }
    card(Math.max(178,118+talkH+jpH));const top=(r.height-63-talkH-jpH)/2;
    r.name.view.position.set(L.nameX, top - 4.5);
    r.talk.view.position.set(L.talkX, top + 63);
    if (showJp) r.jpSub.view.position.set(L.talkX, top + 63 + talkH + 8);
    r.voice.position.set(L.voiceX, top + 63 + talkH / 2 + 10);
  }

  // input: wheel and drag scroll; a tap closes (button) or plays a line's voice
  bindInput() {
    let drag = null;
    const local = e => e.data.getLocalPosition(this.frame);
    this.layer.on('pointerdown', e => { drag = { y: e.data.global.y, moved: 0 }; });
    this.layer.on('pointermove', e => {
      if (!drag || !this.isOpen) return;
      const dy = e.data.global.y - drag.y;
      drag.y = e.data.global.y;
      drag.moved += Math.abs(dy);
      if (drag.moved > 8) this.scrollBy(-dy / this.k);
    });
    const end = () => { this.lastMoved = drag?.moved ?? 0; drag = null; };
    this.layer.on('pointerup', end);
    this.layer.on('pointerupoutside', end);
    this.layer.on('pointercancel', end);
    // a tap is handled here and goes no further: the close button sits over the in-game LOG button, which would reopen it
    this.layer.on('pointertap', e => {
      e.stopPropagation();
      if (e.data.button === 2) return;                       // right button: closes (contextmenu below)
      if (this.isOpen && !(this.lastMoved > 8)) this.tap(local(e));
    });
    // right-click closes the log (and keeps the browser's menu away while it is open)
    this.app.view.addEventListener('contextmenu', e => {
      if (!this.isOpen) return;
      e.preventDefault();
      this.close();
    });
  }

  tap(p) {
    if (Math.abs(p.x - this.closeBtn.x) < 80 && Math.abs(p.y - (FRAME_H - 105)) < 80) return this.close();
    if (p.y < 0 || p.y > LIST_H) return;
    for (const r of this.rows) {
      if (!r.view.visible || !r.voice.visible) continue;
      const vx = r.voice.x, vy = r.view.y + r.voice.y;
      if (Math.abs(p.x - vx) < 95 && Math.abs(p.y - vy) < 95) {     // the collider is 190 square
        const e = this.entries[r.index];
        this.stage?.stopVoice?.();
        releaseMedia(this.voiceAudio);
        const vol = settings.voice ?? 1;
        if (vol <= 0 || !e?.voice) return;
        const a = this.voiceAudio = this.stage ? this.stage.takeAudio(e.voice) : new Audio(e.voice);
        a.__kind = 'voice';
        a.volume = Math.max(0, Math.min(1, vol));
        const cleanup = () => { if (this.voiceAudio === a) this.voiceAudio = null; releaseMedia(a); };
        a.onended = cleanup;
        a.onerror = cleanup;
        playMedia(a, { onResumeError: cleanup }).catch(cleanup);
        return;
      }
    }
  }

  // the mouse wheel over the stage: deltaY in CSS pixels; returns true when handled
  wheel(deltaY) {
    if (!this.isOpen) return false;
    this.scrollBy(deltaY * 1.5);
    return true;
  }
}
