// The small tray robot on wheels. It wanders from person to person, comes when it is called, and parks on its plate to charge.
import * as THREE from 'three';
import { free, route } from '../nav.js';
import { damp, wrap } from '../people.js';
import { TUNES } from '../fun/sound.js';
import { PAD } from './gear.js';
const R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)],
  MAX_SNACKS = 9,
  KITCHEN = { x: 9.0, z: -9.55 }; // beside the kitchen counter for refilling the snack bowl
export class Tray {
  constructor(sim, things, sound) {
    Object.assign(this, { sim, things, sound });
    this.p = things.bot.position;
    Object.assign(this, {
      yaw: 0,
      v: 0,
      path: null,
      t: 2,
      hop: 0,
      spin: 0,
      blink: 3,
      clock: 0,
      battery: 0.71,
      charging: false,
      restocking: false,
      snacks: MAX_SNACKS,
      serving: null,
      servedAt: new WeakMap(),
      glanced: new WeakMap(),
      excused: false,
      fault: '',
    });
    this.as = { p: { pos: this.p }, i: -1, spd: 0, seat: null, robot: true };
    this.things.setSnacks?.(this.snacks);
  }
  get away() {
    return !this.things.bot.visible;
  }
  get job() {
    return this.away
      ? 'Put away'
      : this.charging
        ? 'Charging'
        : this.restocking
          ? 'Getting new snacks'
          : this.serving
            ? `Sharing snacks with ${this.serving.name}`
            : this.path
              ? this.for.you
                ? 'Coming to you'
                : this.for.pad
                  ? 'Going to its charger'
                  : this.for.restock
                    ? 'Going for new snacks'
                    : this.for.a
                      ? `Bringing snacks to ${this.for.a.name}`
                      : 'Doing its round'
              : 'Waiting with snacks';
  }
  call(x, z) {
    this.path = null;
    this.serving = null;
    this.restocking = false;
    this.goal = { x, z, you: true };
    this.t = 0;
  }
  restock() {
    this.path = null;
    this.serving = null;
    this.goal = { x: KITCHEN.x, z: KITCHEN.z, restock: true };
    this.t = 0;
  }
  pat() {
    this.hop = 1;
    this.spin = 1;
    this.mood = 'love';
    this.moodT = 3;
    this.sound?.fx('robot', this.p);
  }
  /** Called by a person (fun.js) when they physically reach down and take a snack off the tray. */
  takeSnack() {
    if (this.snacks > 0) {
      this.snacks--;
      this.things.setSnacks?.(this.snacks);
    }
    this.hop = 0.85;
    this.mood = 'love';
    this.moodT = 2.6;
    this.sound?.fx('robot', this.p, 0.72);
  }
  /** World-space position of the snack bowl on top of the tray. */
  bowlPos(out = new THREE.Vector3()) {
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    return out.set(this.p.x + 0.075 * c - 0.04 * s, 0.535, this.p.z - 0.075 * s - 0.04 * c);
  }
  /** People who can receive a visit: prioritizes off-duty people who haven't been visited recently, then idle/seated people upstairs. */
  hosts() {
    const S = this.sim,
      fresh = (a) => this.clock - (this.servedAt.get(a) || -999) > 35;
    const off = S.fun
      ? S.fun.off().filter((a) => a.there && !a.trip && a.floor === 1 && !S.below(a) && !['tennis', 'dance', 'film', 'photo', 'snack', 'treat', 'you'].includes(a.kind))
      : [];
    const desk = S.upstairs(1).filter((a) => !a.off && !S.below(a) && !a.leaving && (a.state === 'rest' || (a.seat?.soft && !a.p.mv))); // never somebody whose session works
    const pool = off.length ? off : desk;
    return pool.filter(fresh); // nobody twice in a row: it goes round the office instead
  }
  errand() {
    if (this.battery < 0.2) return { x: PAD.x, z: -PAD.y, pad: true };
    if (this.snacks <= 1 && free(KITCHEN.x, KITCHEN.z)) return { x: KITCHEN.x, z: KITCHEN.z, restock: true };
    const L = this.hosts(),
      S = this.sim;
    for (let i = 0; i < 8; i++) {
      const a = pick(L);
      if (!a) break;
      const q = a.p.pos,
        // in front of somebody who stands, at the right hand of somebody who sits: from there they reach the bowl
        base = a.p.yaw + (a.seat ? U(-1.75, -1.2) : U(-0.35, 0.35)),
        an = i < 4 ? base : R() * 6.28,
        dist = a.seat ? 0.58 + i * 0.03 : 0.56,
        x = q.x + Math.sin(an) * dist,
        z = q.z + Math.cos(an) * dist;
      if (z < -0.5 && free(x, z) && !S.upstairs(1).some((o) => o !== a && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) < 0.5)) return { x, z, a };
    }
    const x = U(5.6, 16.5),
      z = -U(4.7, 9.8);
    return free(x, z) ? { x, z } : null;
  }
  update(dt) {
    const S = this.sim,
      F = S.fun,
      g = this.things.bot,
      body = this.things.body,
      p = this.p;
    this.clock += dt;
    g.visible = !F || F.mode !== 'off' || F.off().length > 0 || !!this.goal;
    this.battery = Math.min(1, Math.max(0.03, this.battery + dt * (this.charging ? 0.008 : g.visible ? -0.00012 - 0.0009 * this.v : 0)));
    if (!g.visible || dt <= 0) return;
    this.t -= dt;
    this.moodT = (this.moodT || 0) - dt;
    if (this.charging && !this.goal && this.battery < 0.95) this.t = 1;
    // hold still while someone is actively taking a snack from the tray
    if (this.serving) {
      if (!this.serving.off || !(this.serving.kind === 'snack' || this.serving.snacking) || this.serving.going) this.serving = null;
      else this.t = 0.8;
    }
    if (this.restocking && this.t < 0) {
      this.restocking = false;
      this.snacks = MAX_SNACKS;
      this.things.setSnacks?.(this.snacks);
      this.mood = 'happy';
      this.moodT = 2.2;
      this.hop = 0.6;
      this.sound?.fx('robot', p, 0.55);
      this.t = 1.2;
    }
    if (!this.path && !this.serving && !this.restocking && this.t < 0) {
      const o = this.goal || this.errand();
      this.goal = null;
      if (o) {
        this.path = route(
          p.x,
          p.z,
          o.x,
          o.z,
          S.upstairs(1).filter((a) => !a.seat).map((a) => a.p.pos),
        );
        this.k = 1;
        this.for = o;
        this.charging = false;
        this.excused = false;
      }
      this.t = 3;
    }
    let v = 0;
    let blocker = null;
    if (this.path) {
      const q = this.path[this.k],
        dx = q.x - p.x,
        dz = q.z - p.z,
        d = Math.hypot(dx, dz),
        end = this.k === this.path.length - 1,
        e = wrap(Math.atan2(dx, dz) - this.yaw),
        all = S.coffee?.floor === 1 ? [...S.upstairs(1), S.coffee.as] : S.upstairs(1),
        // it gives way to people, and to the coffee robot
        hit = all.find((a) => {
          const ax = a.p.pos.x - p.x,
            az = a.p.pos.z - p.z,
            r = Math.hypot(ax, az);
          return r < (a.robot ? 0.85 : 0.62) && (a.spd > 0.2 || (ax * dx + az * dz) / (r * d + 1e-6) > 0.6);
        }),
        near = !!hit;
      blocker = hit && !hit.robot ? hit : null;
      this.yaw += THREE.MathUtils.clamp(e * 4, -2.6, 2.6) * dt;
      v = near ? 0 : (this.for.you ? 1.15 : 0.72) * Math.max(0, 1 - Math.abs(e) * 1.1) * Math.min(1, end ? d / 0.4 + 0.1 : 1);
      this.wait = near ? (this.wait || 0) + dt : 0;
      if (this.wait > 1.0 && !this.excused) {
        this.excused = true;
        this.sound?.fx('robot', p, 0.35);
      }
      if (!near) this.excused = false;
      this.fault = this.wait > 2.5 ? 'Way blocked, waiting' : '';
      if (d < (end ? (this.for.pad ? 0.03 : 0.06) : 0.22)) this.k++;
      if (this.k >= this.path.length || this.wait > 5) {
        const there = this.k >= this.path.length;
        this.path = null;
        this.wait = 0;
        this.excused = false;
        this.fault = '';
        this.t = U(3.5, 8);
        if (this.for.pad) this.charging = there;
        else if (this.for.restock && there) {
          this.restocking = true;
          this.mood = 'happy';
          this.moodT = 3.5;
          this.t = 3.6;
        } else if (this.for.you) this.pat();
        else if (this.for.a) {
          const who = this.for.a;
          this.face1 = who;
          this.servedAt.set(who, this.clock);
          this.mood = 'offer';
          this.moodT = 4.2;
          this.sound?.fx('robot', p, 0.55);
          if (there && this.snacks > 0 && who.off && !who.going && !who.p.mv && this.onOffer) {
            this.onOffer(who, this);
          } else {
            // seated or busy person: trigger a brief cosmetic glance toward the tray robot
            who._trayGlance = 2.6;
          }
        }
      }
    } else if (this.serving || this.face1) {
      const target = this.serving || this.face1,
        q = target.p.pos;
      this.yaw += THREE.MathUtils.clamp(wrap(Math.atan2(q.x - p.x, q.z - p.z) - this.yaw) * 4, -2.5, 2.5) * dt;
      if (!this.serving && this.moodT < 0) this.face1 = null;
    }
    // Natural human awareness: passersby & blocked people briefly glance down at the tray robot
    if (blocker && (blocker.off || blocker.state === 'rest')) blocker._trayGlance = Math.max(blocker._trayGlance || 0, 1.4);
    for (const a of S.upstairs(1)) {
      if ((!a.off && a.state !== 'rest') || S.below(a) || a.p.asleep || ['tennis', 'dance', 'photo', 'arcade', 'snack'].includes(a.kind)) continue;
      const dist = Math.hypot(a.p.pos.x - p.x, a.p.pos.z - p.z);
      if (dist < 1.9 && (this.v > 0.15 || this.hop > 0.2) && this.clock - (this.glanced.get(a) || -99) > 12) {
        this.glanced.set(a, this.clock);
        a._trayGlance = 1.6;
      }
      if (a._trayGlance > 0) {
        a._trayGlance -= dt;
        if (!a.p.mv && dist < 2.6) {
          a.p.look.set(p.x, 0.46, p.z);
          a.p.lookT = 0.85;
        }
      }
    }
    if (this.battery < 0.12 && !this.charging) this.fault = 'Battery low';
    this.v = damp(this.v, v, v > this.v ? 3 : 7, dt);
    let nx = p.x + Math.sin(this.yaw) * this.v * dt,
      nz = p.z + Math.cos(this.yaw) * this.v * dt;
    if (!free(nx, nz) && free(p.x, p.z) && this.path) {
      const q = this.path[this.k] || p,
        d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      nx = p.x + ((q.x - p.x) / d) * this.v * dt;
      nz = p.z + ((q.z - p.z) / d) * this.v * dt;
    }
    p.x = nx;
    p.z = nz;
    this.as.spd = this.v;
    this.hop = Math.max(0, this.hop - dt * 1.7);
    this.spin = Math.max(0, this.spin - dt * 0.9);
    const s = this.spin ? this.spin * this.spin * (3 - 2 * this.spin) : 0,
      tune = F?.tune,
      groove = tune && tune !== 'slow' && !this.path && !F.calm ? Math.sin(((F.clock * TUNES[tune].bpm) / 60) * Math.PI) : 0;
    g.rotation.y = this.yaw + s * Math.PI * 2;
    body.position.y = Math.abs(Math.sin(this.hop * Math.PI * 2)) * 0.05 * this.hop + (this.charging ? 0.006 : 0);
    body.rotation.set((v - this.v) * 0.09, 0, groove * 0.05);
    this.things.bpick.position.set(p.x, 0.3, p.z);
    this.things.bpick.updateMatrixWorld();
    if ((this.blink -= dt) < -0.14) this.blink = U(2, 6);
    const turn = Math.floor(this.clock / 3) % 4;
    this.things.face(
      this.wait > 0.9
        ? 'shy'
        : this.moodT > 0
          ? this.mood
          : this.charging
            ? 'sleep'
            : this.serving
              ? 'offer'
              : this.path && Math.abs(this.v) > 0.1
                ? 'smile'
                : turn === 1
                  ? 'left'
                  : turn === 3
                    ? 'right'
                    : 'smile',
      this.blink < 0 ? 1 : 0,
    );
    if (this.v > 0.02 || !this.lit) {
      S.R.probes.sample(p.x, 0.4, p.z, g.userData.ac);
      this.lit = 1;
    }
  }
}
