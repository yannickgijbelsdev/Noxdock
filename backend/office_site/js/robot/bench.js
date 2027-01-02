// Noxdock: somebody at the keyboard of a rack in the server room. Used by who has nothing to do, and by you when you walk around.
import * as THREE from 'three';
import { Stance } from '../fun/moves.js';
import { BENCH } from './lab.js';
const V = THREE.Vector3;
export { SPOT } from './lab.js';
/** Directions here are written for somebody who faces along x. The rack is in the north, a quarter turn from that. */
const T = (x, y, z) => new V(z, y, -x);
/** Works until done() says so. Clean up with stop(), also when somebody is called away. */
export function* tend(sim, a, done) {
  const p = a.p,
    st = (a.stance = Object.assign(new Stance(p, { drop: 0.01, wide: 0.1, lean: 0.14 }), { grips: { L: 0.35, R: 0.35 } })),
    side = { L: -1, R: 1 },
    base = {};
  for (const s of ['L', 'R']) {
    base[s] = new V(BENCH.x + side[s] * 0.1, BENCH.h + 0.055, -BENCH.y + 0.335);
    st.hands[s] = { at: base[s].clone(), f: T(0.95, -0.22, -side[s] * 0.22).normalize(), up: T(0.2, 1, side[s] * 0.15).normalize(), pole: T(-0.5, -1, side[s] * 0.45) };
  }
  sim.gear.using = a;
  p.play('idle', { fade: 0.4 });
  p.lookT = 0.9;
  p.look.set(BENCH.x, BENCH.h + 0.16, -BENCH.y);
  let t = 0;
  while (!done()) {
    t += yield;
    const busy = Math.sin(t * 0.7) > -0.55; // types, reads, types
    for (const s of ['L', 'R']) {
      const q = t * 9 + (s === 'L' ? 0 : 1.9);
      st.hands[s].at.set(base[s].x + (busy ? 0.018 * Math.sin(q * 0.31) : 0), base[s].y + (busy ? 0.007 * Math.max(0, Math.sin(q)) : 0.002), base[s].z + (busy ? 0.01 * Math.sin(q * 0.43) : 0));
    }
  }
}
export function stop(sim, a) {
  if (a.stance) a.stance.end();
  a.stance = null;
  a.p.lookT = 0;
  if (sim.gear?.using === a) sim.gear.using = null;
}
