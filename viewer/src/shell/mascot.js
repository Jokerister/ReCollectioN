// The home screen's character: an original mascot drawn here (a small crystal spirit, ユメ), not a character from the game.
// It floats, blinks, follows the pointer with its eyes, and reacts when tapped (hop, spin, a happy or surprised face,
// sparkles), with a short line in the home balloon. Its looks ("outfits") are colour schemes and accessories, all
// unlocked; the home-character screen lists them.
import * as PIXI from 'pixi.js';

export const OUTFITS = [
  { id: 'normal', name: 'いつもの', body: [0xbfb4ff, 0x7d6ff0], glow: 0xd9d2ff, cheek: 0xff9ec7, acc: 'ribbon', accColor: 0xff5fa2 },
  { id: 'sakura', name: 'さくら', body: [0xffd3e6, 0xf08cb8], glow: 0xffe6f1, cheek: 0xff7fae, acc: 'flower', accColor: 0xffffff },
  { id: 'night', name: 'よぞら', body: [0x8fa0ff, 0x2f2f8f], glow: 0xb8c4ff, cheek: 0xff9ec7, acc: 'star', accColor: 0xffe27a },
  { id: 'snow', name: 'ゆき', body: [0xeaf8ff, 0x9fd3f0], glow: 0xffffff, cheek: 0xffb3cf, acc: 'scarf', accColor: 0xe0475f },
  { id: 'ember', name: 'ほのお', body: [0xffd08a, 0xf06a3c], glow: 0xffe2b8, cheek: 0xff7f7f, acc: 'crown', accColor: 0xffd34f },
  { id: 'forest', name: 'もり', body: [0xc8f5c4, 0x4fae7d], glow: 0xe2ffe0, cheek: 0xffa3b8, acc: 'leaf', accColor: 0x2f8f5f },
  { id: 'ocean', name: 'うみ', body: [0xb8f0ff, 0x2f8fd0], glow: 0xdff8ff, cheek: 0xff9ec7, acc: 'shell', accColor: 0xfff1e0 },
  { id: 'midnight', name: 'しんや', body: [0x6a6a7a, 0x1d1b26], glow: 0xa9a3c8, cheek: 0xc06090, acc: 'hat', accColor: 0x3a2f55 },
];

export const LINES = {
  greet: ['おかえりなさい！', 'きょうはどの記憶をたどる？', 'ストーリーのつづき、まってたよ', 'いっしょに見にいこう！'],
  tap: ['わっ！', 'えへへ', 'くすぐったい〜', 'つんつんしないで〜', 'なになに？', 'ふふっ', 'びっくりした！', 'もっとなでて〜'],
};

const lerpColor = (a, b, t) => {
  const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255, br = b >> 16, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};

export class Mascot extends PIXI.Container {
  constructor(outfitId = 'normal', size = 1) {
    super();
    this.size = size;
    this.t = Math.random() * 10;
    this.look = { x: 0, y: 0, tx: 0, ty: 0 };
    this.mood = 'idle'; this.moodT = 0;
    this.blinkT = 2 + Math.random() * 2; this.blink = 0;
    this.hop = 0; this.spin = 0; this.squash = 0;
    this.glow = new PIXI.Graphics();
    this.shadow = new PIXI.Graphics();
    this.body = new PIXI.Container();
    this.shape = new PIXI.Graphics();
    this.face = new PIXI.Graphics();
    this.acc = new PIXI.Graphics();
    this.hands = new PIXI.Graphics();
    this.sparks = new PIXI.Container();
    this.body.addChild(this.shape, this.face, this.acc);
    this.addChild(this.shadow, this.glow, this.hands, this.body, this.sparks);
    this.scale.set(size);
    this.setOutfit(outfitId);
    this.tick = () => this.update(PIXI.Ticker.shared.elapsedMS / 1000);
    PIXI.Ticker.shared.add(this.tick);
  }

  destroy(opts) { PIXI.Ticker.shared.remove(this.tick); super.destroy(opts); }

  setOutfit(id) {
    this.outfit = OUTFITS.find(o => o.id === id) || OUTFITS[0];
    this.drawShape();
    this.drawAcc();
  }

  // the body: a rounded crystal (an octagon with soft corners), a lighter facet on the upper left, a highlight
  drawShape() {
    const o = this.outfit, g = this.shape;
    g.clear();
    const R = 170;
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 4;
      const r = i % 2 ? R * 0.9 : R;
      pts.push(Math.cos(a) * r * 0.86, Math.sin(a) * r * 1.08);
    }
    // a vertical gradient in bands
    const bands = 18;
    g.beginFill(o.body[1]).drawPolygon(pts).endFill();
    for (let b = 0; b < bands; b++) {
      const t = b / (bands - 1);
      const s = 1 - t * 0.9;
      g.beginFill(lerpColor(o.body[1], o.body[0], t), 0.12 + 0.05 * t);
      g.drawPolygon(pts.map((v, i) => (i % 2 ? v * s - (1 - s) * 40 : v * s)));
      g.endFill();
    }
    g.lineStyle(6, 0xffffff, 0.75).drawPolygon(pts).lineStyle(0);
    // facets
    g.beginFill(0xffffff, 0.22).drawPolygon([0, -R * 1.08, -R * 0.78, -R * 0.62, -R * 0.3, -R * 0.2, 0, -R * 0.55]).endFill();
    g.beginFill(0xffffff, 0.1).drawPolygon([0, -R * 1.08, R * 0.78, -R * 0.62, R * 0.3, -R * 0.2, 0, -R * 0.55]).endFill();
    g.beginFill(0xffffff, 0.55).drawEllipse(-70, -95, 26, 14).endFill();
    // glow and shadow
    this.glow.clear();
    for (let i = 6; i > 0; i--) this.glow.beginFill(o.glow, 0.035).drawCircle(0, 0, R + i * 26).endFill();
    this.shadow.clear().beginFill(0x000000, 0.22).drawEllipse(0, R * 1.55, R * 0.7, 26).endFill();
    // little floating hands
    this.hands.clear();
    for (const s of [-1, 1]) {
      this.hands.beginFill(o.body[0]).lineStyle(4, 0xffffff, 0.8).drawCircle(s * R * 1.0, 40, 30).endFill().lineStyle(0);
    }
  }

  drawAcc() {
    const o = this.outfit, g = this.acc;
    g.clear();
    const c = o.accColor;
    switch (o.acc) {
      case 'ribbon':
        g.beginFill(c).drawPolygon([0, -150, -70, -195, -78, -120]).drawPolygon([0, -150, 70, -195, 78, -120]).endFill();
        g.beginFill(lerpColor(c, 0xffffff, 0.3)).drawCircle(0, -152, 20).endFill();
        break;
      case 'flower':
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5;
          g.beginFill(c).drawEllipse(-60 + Math.cos(a) * 24, -150 + Math.sin(a) * 24, 20, 20).endFill();
        }
        g.beginFill(0xffd34f).drawCircle(-60, -150, 13).endFill();
        break;
      case 'star': {
        const pts = [];
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 18 : 42; pts.push(70 + Math.cos(a) * r, -150 + Math.sin(a) * r); }
        g.beginFill(c).drawPolygon(pts).endFill();
        break;
      }
      case 'scarf':
        g.beginFill(c).drawRoundedRect(-120, 92, 240, 40, 20).endFill();
        g.beginFill(lerpColor(c, 0x000000, 0.15)).drawRoundedRect(60, 110, 40, 90, 14).endFill();
        g.beginFill(0xffffff, 0.5).drawRect(-120, 104, 240, 6).endFill();
        break;
      case 'crown':
        g.beginFill(c).drawPolygon([-70, -150, -70, -200, -35, -170, 0, -215, 35, -170, 70, -200, 70, -150]).endFill();
        g.beginFill(0xff5f5f).drawCircle(0, -175, 10).endFill();
        break;
      case 'leaf':
        g.beginFill(c).drawEllipse(30, -195, 22, 46).endFill();
        g.lineStyle(4, lerpColor(c, 0x000000, 0.3)).moveTo(0, -150).lineTo(30, -160).lineStyle(0);
        break;
      case 'shell':
        g.beginFill(c).drawPolygon([50, -150, 100, -150, 115, -185, 75, -205, 35, -185]).endFill();
        g.lineStyle(3, 0xd8b8a0).moveTo(75, -150).lineTo(75, -200).moveTo(60, -152).lineTo(50, -190).moveTo(90, -152).lineTo(100, -190).lineStyle(0);
        break;
      case 'hat':
        g.beginFill(c).drawEllipse(0, -150, 120, 22).endFill();
        g.beginFill(c).drawPolygon([-60, -150, 0, -280, 60, -150]).endFill();
        g.beginFill(0xffe27a).drawCircle(0, -280, 12).endFill();
        break;
      default: break;
    }
  }

  drawFace() {
    const g = this.face, o = this.outfit;
    g.clear();
    const ex = 52, ey = -10 + this.look.y * 10, dx = this.look.x * 14;
    const ink = 0x2d2640;
    const happy = this.mood === 'happy', surprised = this.mood === 'surprised';
    for (const s of [-1, 1]) {
      const x = s * ex + dx;
      if (happy) {
        g.lineStyle(9, ink).arc(x, ey + 10, 20, Math.PI * 1.15, Math.PI * 1.85).lineStyle(0);
      } else if (this.blink > 0.5) {
        g.lineStyle(8, ink).moveTo(x - 20, ey).lineTo(x + 20, ey).lineStyle(0);
      } else {
        const h = surprised ? 34 : 30 * (1 - this.blink);
        g.beginFill(ink).drawEllipse(x, ey, surprised ? 22 : 19, h).endFill();
        g.beginFill(0xffffff).drawCircle(x - 6, ey - h * 0.4, 7).drawCircle(x + 6, ey + h * 0.3, 3.5).endFill();
      }
      g.beginFill(o.cheek, 0.55).drawEllipse(s * (ex + 30), ey + 42, 22, 12).endFill();
    }
    // mouth
    const my = ey + 56;
    if (surprised) g.beginFill(ink).drawEllipse(dx, my + 6, 12, 15).endFill();
    else if (happy) g.beginFill(ink).moveTo(dx - 22, my).quadraticCurveTo(dx, my + 34, dx + 22, my).closePath().endFill();
    else g.lineStyle(6, ink).arc(dx, my - 6, 14, Math.PI * 0.2, Math.PI * 0.8).lineStyle(0);
  }

  // where the pointer is, in this container's parent coordinates
  lookAt(x, y) {
    const dx = (x - this.x) / (300 * this.size), dy = (y - this.y) / (300 * this.size);
    const d = Math.max(1, Math.hypot(dx, dy));
    this.look.tx = dx / d; this.look.ty = dy / d;
  }

  react() {
    const kinds = ['hop', 'spin', 'surprised', 'happy', 'wiggle'];
    let k;
    do k = kinds[Math.floor(Math.random() * kinds.length)]; while (k === this.lastReact);
    this.lastReact = k;
    if (k === 'hop') { this.hop = 1; this.setMood('happy', 1.0); }
    if (k === 'spin') { this.spin = 1; this.setMood('happy', 1.2); }
    if (k === 'surprised') { this.squash = 1; this.setMood('surprised', 1.0); }
    if (k === 'happy') { this.hop = 0.6; this.setMood('happy', 1.4); }
    if (k === 'wiggle') { this.wiggle = 1; this.setMood('happy', 1.0); }
    this.burst(k === 'surprised' ? 6 : 10);
    return k;
  }

  setMood(m, s) { this.mood = m; this.moodT = s; }

  burst(n) {
    const o = this.outfit;
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Graphics();
      const star = i % 3 === 0;
      s.beginFill(i % 2 ? 0xffffff : o.glow);
      if (star) {
        const pts = [];
        for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, r = j % 2 ? 5 : 16; pts.push(Math.cos(a) * r, Math.sin(a) * r); }
        s.drawPolygon(pts);
      } else s.drawCircle(0, 0, 7);
      s.endFill();
      const a = Math.random() * Math.PI * 2, v = 260 + Math.random() * 260;
      s.vx = Math.cos(a) * v; s.vy = Math.sin(a) * v - 200; s.life = 0.9 + Math.random() * 0.4; s.age = 0;
      s.position.set(Math.cos(a) * 120, Math.sin(a) * 140);
      this.sparks.addChild(s);
    }
  }

  update(dt) {
    this.t += dt;
    // blink every few seconds
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 1; this.blinkT = 2.5 + Math.random() * 3; }
    this.blink = Math.max(0, this.blink - dt * 7);
    if (this.moodT > 0) { this.moodT -= dt; if (this.moodT <= 0) this.mood = 'idle'; }
    this.look.x += (this.look.tx - this.look.x) * Math.min(1, dt * 6);
    this.look.y += (this.look.ty - this.look.y) * Math.min(1, dt * 6);
    // float, hop, spin, squash
    const bob = Math.sin(this.t * 1.6) * 16;
    let hopY = 0;
    if (this.hop > 0) { hopY = -Math.sin((1 - this.hop) * Math.PI) * 120; this.hop = Math.max(0, this.hop - dt * 2.2); }
    let rot = Math.sin(this.t * 0.9) * 0.03;
    if (this.spin > 0) { rot += (1 - this.spin) * Math.PI * 2; this.spin = Math.max(0, this.spin - dt * 1.6); if (!this.spin) rot = 0; }
    if (this.wiggle > 0) { rot += Math.sin((1 - this.wiggle) * Math.PI * 6) * 0.15 * this.wiggle; this.wiggle = Math.max(0, this.wiggle - dt * 1.4); }
    let sx = 1, sy = 1;
    if (this.squash > 0) { const k = Math.sin((1 - this.squash) * Math.PI); sx = 1 + 0.12 * k; sy = 1 - 0.12 * k; this.squash = Math.max(0, this.squash - dt * 3); }
    this.body.position.set(0, bob + hopY);
    this.body.rotation = rot;
    this.body.scale.set(sx, sy);
    this.hands.position.set(0, bob * 1.2 + hopY);
    this.hands.rotation = Math.sin(this.t * 2.2) * 0.06;
    this.glow.alpha = 0.8 + Math.sin(this.t * 2) * 0.2;
    this.glow.position.set(0, bob + hopY);
    this.shadow.scale.set(1 - (bob + hopY) / -900, 1);
    this.shadow.alpha = 1 + hopY / 300;
    for (const s of [...this.sparks.children]) {
      s.age += dt;
      s.vy += 600 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.alpha = Math.max(0, 1 - s.age / s.life);
      s.rotation += dt * 4;
      if (s.age >= s.life) s.destroy();
    }
    this.drawFace();
  }
}
