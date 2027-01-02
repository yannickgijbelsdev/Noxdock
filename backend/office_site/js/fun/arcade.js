// Bean Drop, the game on the arcade machine: catch coffee beans in a mug, let the bugs fall past. Made for this office.
// The same game runs for people in the room (it steers itself) and for you (keyboard, mouse or finger).
import { bean } from './things.js';
const R = Math.random,
  W = 240,
  H = 200;
export class BeanDrop {
  constructor({ skill = null } = {}) {
    this.skill = skill; // null: somebody steers; 0 to 1: how well it plays by itself
    this.reset();
  }
  reset() {
    Object.assign(this, {
      x: W / 2,
      to: W / 2,
      dir: 0,
      score: 0,
      lives: 3,
      t: 0,
      next: 0.6,
      items: [],
      bits: [],
      over: false,
      streak: 0,
      shake: 0,
      want: W / 2,
      think: 0,
    });
  }
  get level() {
    return 1 + Math.floor(this.t / 14);
  }
  /** Moves on by dt seconds; returns what happened: good, bad, over or nothing. */
  update(dt) {
    let out = '';
    this.shake = Math.max(0, this.shake - dt * 3);
    for (const b of this.bits) {
      b.t += dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 160 * dt;
    }
    this.bits = this.bits.filter((b) => b.t < 0.6);
    if (this.over) return out;
    this.t += dt;
    const L = this.level,
      v = 62 + L * 13;
    if ((this.next -= dt) < 0) {
      const u = R(),
        bug = u < Math.min(0.42, 0.18 + L * 0.03);
      this.items.push({
        k: bug ? 'bug' : u > 0.965 ? 'heart' : u > 0.9 ? 'gold' : 'bean',
        x: 18 + R() * (W - 36),
        y: -10,
        v: v * (0.85 + R() * 0.4),
        a: R() * 6,
        s: (R() - 0.5) * 5,
      });
      this.next = Math.max(0.24, 0.85 - L * 0.07) * (0.7 + R() * 0.6);
    }
    if (this.skill !== null) this.steer(dt);
    if (this.dir) this.to = Math.min(W - 16, Math.max(16, this.to + this.dir * 230 * dt));
    this.x += (this.to - this.x) * Math.min(1, dt * 16);
    for (const i of this.items) {
      i.y += i.v * dt;
      i.a += i.s * dt;
      if (i.y > H - 34 && i.y < H - 16 && Math.abs(i.x - this.x) < 21) {
        i.gone = true;
        if (i.k === 'bug') {
          this.lives--;
          this.streak = 0;
          this.shake = 1;
          out = 'bad';
          this.pop(i, '#8bd450');
        } else {
          this.streak++;
          this.score += i.k === 'gold' ? 50 : 10 + Math.min(40, Math.floor(this.streak / 5) * 5);
          if (i.k === 'heart') this.lives = Math.min(5, this.lives + 1);
          if (out !== 'bad') out = 'good';
          this.pop(i, i.k === 'gold' ? '#ffd34d' : i.k === 'heart' ? '#ff7d5c' : '#c98a52');
        }
      } else if (i.y > H + 12) {
        i.gone = true;
        if (i.k === 'bean') this.streak = 0;
      }
    }
    this.items = this.items.filter((i) => !i.gone);
    if (this.lives <= 0) {
      this.over = true;
      out = 'over';
    }
    return out;
  }
  pop(i, col) {
    for (let k = 0; k < 7; k++) this.bits.push({ x: i.x, y: i.y, vx: (R() - 0.5) * 120, vy: -30 - R() * 70, t: 0, col });
  }
  steer(dt) {
    // looks for the lowest bean, keeps clear of bugs; mistakes grow with the speed
    if ((this.think -= dt) > 0) return;
    this.think = 0.1 + (1 - this.skill) * 0.22;
    const near = this.items.filter((i) => i.y > 10).sort((a, b) => b.y - a.y),
      good = near.find((i) => i.k !== 'bug' && Math.abs(i.x - this.x) < (H - i.y) * 1.9);
    let x = good ? good.x : W / 2;
    for (const b of near)
      if (b.k === 'bug' && b.y > 90 && Math.abs(b.x - x) < 27 && R() < 0.55 + this.skill * 0.45) x = b.x + (x >= b.x ? 34 : -34);
    this.to = Math.min(W - 16, Math.max(16, x + (R() - 0.5) * 16 * (1 - this.skill)));
    this.dir = 0;
  }
  draw(c, w = W, h = H, label = '') {
    c.save();
    c.scale(w / W, h / H);
    if (this.shake) c.translate(Math.sin(this.t * 60) * this.shake * 2, 0);
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a1c26');
    g.addColorStop(1, '#17474a');
    c.fillStyle = g;
    c.fillRect(-4, 0, W + 8, H);
    c.fillStyle = 'rgba(255,255,255,.07)';
    for (let i = 0; i < 12; i++) {
      // a quiet skyline
      const q = 22 + ((i * 53) % 46);
      c.fillRect(i * 21 - 2, H - 14 - q, 17, q);
    }
    for (const i of this.items) {
      if (i.k === 'bug') this.bug(c, i);
      else if (i.k === 'heart') {
        c.fillStyle = '#ff7d5c';
        c.beginPath();
        c.moveTo(i.x, i.y + 8);
        c.bezierCurveTo(i.x - 15, i.y - 3, i.x - 7, i.y - 13, i.x, i.y - 5);
        c.bezierCurveTo(i.x + 7, i.y - 13, i.x + 15, i.y - 3, i.x, i.y + 8);
        c.fill();
      } else bean(c, i.x, i.y, i.k === 'gold' ? 10 : 9, i.a, i.k === 'gold' ? '#ffcf45' : '#b76a34');
    }
    for (const b of this.bits) {
      c.fillStyle = b.col;
      c.globalAlpha = 1 - b.t / 0.6;
      c.fillRect(b.x - 1.5, b.y - 1.5, 3, 3);
    }
    c.globalAlpha = 1;
    // the mug
    const x = this.x,
      y = H - 30;
    c.strokeStyle = '#f2eadb';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(x + 17, y + 9, 6, -1.4, 1.5);
    c.stroke();
    c.fillStyle = '#f2eadb';
    c.beginPath();
    c.roundRect(x - 17, y, 34, 21, [2, 2, 8, 8]);
    c.fill();
    c.fillStyle = '#5a2f18';
    c.beginPath();
    c.ellipse(x, y + 1, 15, 3, 0, 0, 7);
    c.fill();
    c.fillStyle = '#e2673a';
    c.fillRect(x - 17, y + 9, 34, 4);
    c.fillStyle = '#0a1c26';
    c.fillRect(-4, H - 8, W + 8, 8);
    c.fillStyle = '#ffe9c4';
    c.font = '700 14px "Instrument Sans", system-ui, sans-serif';
    c.textAlign = 'left';
    c.fillText(String(this.score), 8, 17);
    c.textAlign = 'right';
    c.fillStyle = '#ff7d5c';
    c.fillText('♥'.repeat(Math.max(0, this.lives)), W - 8, 17);
    if (label || this.over) {
      c.fillStyle = 'rgba(6,16,20,.68)';
      c.fillRect(-4, H / 2 - 34, W + 8, 58);
      c.fillStyle = '#ffe9c4';
      c.textAlign = 'center';
      c.font = '700 20px "Instrument Sans", system-ui, sans-serif';
      c.fillText(this.over ? 'Game over' : label, W / 2, H / 2 - 8);
      if (this.over) {
        c.font = '500 13px "Instrument Sans", system-ui, sans-serif';
        c.fillText(`${this.score} points`, W / 2, H / 2 + 13);
      }
    }
    c.restore();
  }
  bug(c, i) {
    c.save();
    c.translate(i.x, i.y);
    c.rotate(Math.sin(i.a * 2) * 0.25);
    c.strokeStyle = '#0a120a';
    c.lineWidth = 1.6;
    const k = Math.sin(this.t * 22) * 2;
    for (const s of [-1, 1])
      for (const y of [-4, 0, 4]) {
        c.beginPath();
        c.moveTo(s * 4, y);
        c.lineTo(s * 11, y + k * s);
        c.stroke();
      }
    c.fillStyle = '#7cc243';
    c.beginPath();
    c.ellipse(0, 1, 6.5, 8.5, 0, 0, 7);
    c.fill();
    c.fillStyle = '#24360f';
    c.beginPath();
    c.arc(0, -8, 4, 0, 7);
    c.fill();
    c.fillRect(-0.7, -6, 1.4, 14);
    c.restore();
  }
}
