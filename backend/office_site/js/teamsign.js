// The sign over the desk of a session with a big team, and the dots that lead from a session to its helpers. Everything on it comes
// from the feed, also for helpers that have no person in the room.
import * as THREE from 'three';
import { SEATED, byKind, sum } from './team.js';
import { shown } from './plan.js';
const COLOUR = { need: '#f09a2e', work: '#2fa37d', think: '#3d8fe0', failed: '#df4b45' };
// where a sign hangs: between the lamps over the desks, or over the meeting table. x, z and the direction it faces
const SPOTS = [7.7, 9.3, 12.5, 14.1].map((x) => ({ x, z: -3.3, turn: 0 })).concat({ x: 2.6, z: -8.5, turn: Math.PI / 2 });
const W = 1024,
  H = 460,
  WIDE = 1.44,
  HIGH = (WIDE * H) / W,
  MID = 2.0,
  ROD = 0.95;
export class Teams {
  constructor(scene) {
    this.scene = scene;
    this.signs = new Map(); // session: { spot, group, c, t, said }
    this.t = 1;
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.013, 6, 5), new THREE.MeshBasicMaterial({ color: 0x35c7a5, transparent: true, opacity: 0.85, depthWrite: false }), SEATED * 2 * 18);
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 2;
    this.dots.count = 0;
    scene.add(this.dots);
  }
  make(spot, floor) {
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H }),
      t = new THREE.CanvasTexture(cv),
      g = new THREE.Group(),
      dark = new THREE.MeshBasicMaterial({ color: 0x101517 }),
      face = new THREE.MeshBasicMaterial({ map: t }),
      box = new THREE.Mesh(new THREE.BoxGeometry(WIDE + 0.04, HIGH + 0.04, 0.03), dark);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    g.add(box);
    for (const s of [0, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, HIGH), face),
        rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, ROD, 6), dark);
      f.position.z = s ? -0.0165 : 0.0165;
      f.rotation.y = s * Math.PI;
      rod.position.set(s ? -0.55 : 0.55, HIGH / 2 + ROD / 2, 0);
      g.add(f, rod);
    }
    g.position.set(spot.x, MID, spot.z);
    g.rotation.y = spot.turn;
    (this.floors?.at(floor) || this.scene).add(g);
    return { spot, floor, g, t, c: cv.getContext('2d'), said: '' };
  }
  drop(id) {
    const s = this.signs.get(id);
    this.signs.delete(id);
    s.g.removeFromParent();
    s.t.dispose();
    s.g.traverse((m) => (m.geometry?.dispose(), m.material?.dispose()));
  }
  /** sel: who you chose. */
  update(sim, sel, dt) {
    this.lead(sim, sel);
    this.t += dt;
    if (this.t < 0.5) return;
    this.t = 0;
    const all = sim.stats.agents,
      big = new Map();
    for (const a of all) if (a.parent) big.set(a.parent, [...(big.get(a.parent) || []), a]);
    for (const [id, l] of big) if (l.length <= SEATED || !sim.ids.get(id)?.home) big.delete(id);
    for (const id of [...this.signs.keys()]) if (!big.has(id)) this.drop(id);
    for (const [id, kids] of big) {
      const a = sim.ids.get(id);
      let s = this.signs.get(id);
      if (!s) {
        const used = new Set([...this.signs.values()].filter((x) => x.floor === a.home.floor).map((x) => x.spot)),
          far = (p) => Math.hypot(p.x - a.home.x, p.z - a.home.z),
          spot = SPOTS.filter((p) => !used.has(p)).sort((x, y) => far(x) - far(y))[0];
        if (!spot) continue; // the list has them all
        this.signs.set(id, (s = this.make(spot, a.home.floor)));
      }
      const said = JSON.stringify([a.d.name, a.d.helped, kids.map((k) => [k.name, k.state, k.text])]);
      if (said === s.said) continue;
      s.said = said;
      draw(s.c, a.d, kids, sim);
      s.t.needsUpdate = true;
    }
  }
  /** Dots from the chosen session to its helpers, or from a chosen helper to its session. */
  lead(sim, sel) {
    const d = sel?.d,
      boss = d?.id && (d.parent ? sim.ids.get(d.parent) : sel),
      l = !boss ? [] : d.parent ? [sel] : sim.agents.filter((a) => a.d?.parent === d.id && !a.leaving);
    let n = 0;
    for (const a of l.slice(0, SEATED * 2)) {
      if (boss.floor !== a.floor || a.floor !== shown()) continue;
      boss.p.B.Head.getWorldPosition(from);
      a.p.B.Head.getWorldPosition(to);
      const up = Math.min(0.9, 0.25 + from.distanceTo(to) * 0.12);
      for (let i = 1; i <= 18; i++) {
        const k = i / 19;
        at.lerpVectors(from, to, k);
        at.y += 0.12 + Math.sin(k * Math.PI) * up;
        this.dots.setMatrixAt(n++, m4.makeTranslation(at.x, at.y, at.z));
      }
    }
    this.dots.count = n;
    this.dots.visible = n > 0;
    if (n) this.dots.instanceMatrix.needsUpdate = true;
  }
}
const from = new THREE.Vector3(),
  to = new THREE.Vector3(),
  at = new THREE.Vector3(),
  m4 = new THREE.Matrix4();
const F = (c, s, w = 500) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
const fit = (c, s, w) => {
  s = String(s || '');
  if (c.measureText(s).width <= w) return s;
  while (s.length > 1 && c.measureText(`${s}…`).width > w) s = s.slice(0, -1);
  return `${s}…`;
};
function draw(c, boss, kids, sim) {
  c.fillStyle = '#0e1a1c';
  c.fillRect(0, 0, W, H);
  F(c, 40, 650);
  c.fillStyle = '#eef4f2';
  c.fillText(fit(c, boss.name, 520), 32, 58);
  const away = kids.filter((k) => !sim.ids.get(k.id)).length;
  c.textAlign = 'right';
  F(c, 40, 650);
  c.fillStyle = '#7fd6bf';
  if (away) c.fillText(`+${away}`, W - 32, 58);
  c.textAlign = 'left';
  F(c, 23, 500);
  c.fillStyle = '#a9bfbb';
  c.fillText(fit(c, `${kids.length} helpers: ${sum(boss, kids)}`, W - 64), 32, 94);
  const l = [...kids].sort(byKind),
    MOST = 20,
    most = l.length > MOST ? MOST - 1 : MOST;
  l.slice(0, most).forEach((k, i) => {
    const x = 32 + (i >= 10 ? 492 : 0),
      y = 134 + (i % 10) * 33;
    c.fillStyle = COLOUR[k.state] || '#8a78c9';
    c.beginPath();
    c.arc(x + 7, y - 7, 6.5, 0, 7);
    c.fill();
    F(c, 21, 600);
    c.fillStyle = '#f0f5f3';
    const name = fit(c, k.name, 180);
    c.fillText(name, x + 24, y);
    const w = c.measureText(name).width + 34;
    F(c, 19, 400);
    c.fillStyle = '#9fb5b1';
    c.fillText(fit(c, k.text, 462 - w), x + w, y);
  });
  if (l.length > most) {
    F(c, 21, 600);
    c.fillStyle = '#7fd6bf';
    c.fillText(`and ${l.length - most} more`, 548, 134 + 9 * 33);
  }
}
