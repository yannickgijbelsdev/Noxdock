// Somebody at the electronics bench: the iron in one hand, the other steadying the board. Used by the demo and off duty.
import * as THREE from 'three';
import { Stance } from '../fun/moves.js';
import { toward } from './lab.js';
const V = THREE.Vector3,
  R = Math.random,
  UP = new V(0, 1, 0);
export { SPOT } from './lab.js';
/** Directions here are written for somebody who faces along x. The bench is along the north wall, a quarter turn from that. */
function T(x, y, z) {
  return new V(z, y, -x);
}
/** Works until done() says so. Clean up with stop(), also when somebody is called away. */
export function* solder(sim, a, done) {
  const p = a.p,
    gear = sim.gear,
    board = toward(-0.05, 0.24, 0.071),
    tip = board.clone(),
    to = board.clone(),
    axis = T(-0.5, 0.72, 0.48).normalize(),
    st = (a.stance = Object.assign(new Stance(p, { drop: 0.02, wide: 0.12, lean: 0.3 }), { grips: { L: 0.55, R: 0.75 } })),
    n = (x, y, z) => T(x, y, z).normalize();
  const iron = gear.lab.iron;
  sim.scene.add(iron);
  gear.using = a;
  st.hands.R = { at: new V(), f: n(0.62, -0.5, -0.6), up: n(0.25, 0.8, 0.55), pole: T(-0.35, -1, 0.6) };
  st.hands.L = { at: board.clone().add(T(-0.1, 0.02, -0.15)), f: n(0.7, -0.3, 0.65), up: n(-0.2, 0.95, -0.25), pole: T(-0.35, -1, -0.6) };
  p.play('idle', { fade: 0.4 });
  p.lookT = 0.9;
  let t = 0,
    lift = 0,
    next = 0;
  while (!done()) {
    const dt = yield;
    t += dt;
    if ((next -= dt) < 0) {
      // the next joint, with a short pause above the board
      next = 2.2 + R() * 2.6;
      to.set(board.x + (R() - 0.5) * 0.1, board.y, board.z + (R() - 0.5) * 0.06);
      lift = 1;
    }
    lift = Math.max(0, lift - dt * 1.3);
    const k = 1 - Math.exp(-4 * dt);
    tip.x += (to.x - tip.x) * k;
    tip.z += (to.z - tip.z) * k;
    tip.y = board.y + 0.035 * Math.sin(Math.PI * lift) + 0.0008 * Math.sin(t * 9);
    iron.position.copy(tip).addScaledVector(axis, 0.1125);
    iron.quaternion.setFromUnitVectors(UP, axis);
    st.hands.R.at.copy(tip).addScaledVector(axis, 0.135).add(OFF);
    p.look.copy(tip);
  }
}
const OFF = T(-0.048, 0.04, 0.052); // from the grip to the wrist
/** Puts the iron back in its holder. */
export function stop(sim, a) {
  if (a.stance) a.stance.end();
  a.stance = null;
  a.p.lookT = 0;
  if (sim.gear?.using !== a) return;
  sim.gear.using = null;
  sim.gear.lab.rest();
}
