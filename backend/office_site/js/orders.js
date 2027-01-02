// Noxdock: what you can order for somebody. The coffee robot brings drinks to the desk. For food they take a break: down with the
// lift to the chef in the coffee bar, a bite at the counter or on the sofa, and back up. An agent keeps working meanwhile, and its
// name tag says so. Only play: nothing here ever reaches a session.
import * as THREE from 'three';
import { GROUND, DOOR } from './street.js';
import { closed, OPEN } from './hours.js';
const R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)];
export const DRINKS = {
  coffee: ['Coffee', 0x24110a],
  espresso: ['Espresso', 0x1a0b05, 0.45],
  cappuccino: ['Cappuccino', 0xc79b6c],
  latte: ['Latte macchiato', 0xdcc0a0],
  chocolate: ['Hot chocolate', 0x5a301c],
  tea: ['Tea', 0xa85f1f],
};
export const FOOD = {
  sandwich: ['Sandwich', 0xd9a55b],
  croissant: ['Croissant', 0xc98a3c],
  pizza: ['Slice of pizza', 0xd8692f],
  waffle: ['Waffle', 0xd09a4a],
  muffin: ['Muffin', 0x7a4a2c],
  apple: ['Apple', 0xa8322a],
};
export const MOST = 5; // for one person at once
export const WORKS = 'On a break, still working';
/** The way from the hall to the coffee bar on the ground floor, in the room's metres. */
const WAY = [[DOOR.x, -1.25], [17.2, -1.2], [16.1, -1.4], [6.3, -1.32]],
  BAR = [1.75, 2.95, 4.15],
  SOFA = [-3.05, -2.24];
const mat = (color, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.8 });
/** Something to eat, as large as in real life: centimetres, because it hangs on the bones of a hand. */
export function bite(k) {
  const g = new THREE.Group(),
    add = (geo, color, x = 0, y = 0, z = 0, r) => {
      const m = new THREE.Mesh(geo, mat(color, r));
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    },
    box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  if (k === 'sandwich') {
    add(box(11, 1.5, 7), 0xd9a55b, 0, 1.9);
    add(box(11.6, 0.5, 7.6), 0x5f8f3a, 0, 0.9);
    add(box(11, 0.6, 7), 0xc4544a, 0, 0.35);
    add(box(11, 0.4, 7.2), 0xe9c65a, 0, -0.15);
    add(box(11, 1.5, 7), 0xd09a50, 0, -1.1);
  } else if (k === 'croissant') {
    for (let i = -3; i <= 3; i++) {
      const s = add(new THREE.SphereGeometry(2.5 - Math.abs(i) * 0.38, 14, 10), i % 2 ? 0xc07f34 : 0xd29a4c, i * 1.7, 0, i * i * 0.36, 0.5);
      s.scale.set(0.72, 1, 1);
    }
  } else if (k === 'pizza') {
    const s = new THREE.Shape();
    s.moveTo(-5, 7), s.lineTo(5, 7), s.lineTo(0, -8);
    add(new THREE.ExtrudeGeometry(s, { depth: 0.8, bevelEnabled: false }).rotateX(-Math.PI / 2), 0xe7b64c);
    add(new THREE.CylinderGeometry(0.9, 0.9, 10.4, 10).rotateZ(Math.PI / 2), 0xb9742f, 0, 0.5, -7);
    for (const [x, z] of [[-1.8, -4], [2, -3.4], [0.2, 0.6]]) add(new THREE.CylinderGeometry(1.3, 1.3, 0.3, 14), 0xa83224, x, 1, z);
  } else if (k === 'waffle') {
    add(box(11, 1.2, 7), 0xb97f35);
    for (let i = 0; i < 5; i++) add(box(0.7, 1, 7), 0xdba653, i * 2.55 - 5.1, 0.8);
    for (let i = 0; i < 4; i++) add(box(11, 1, 0.7), 0xdba653, 0, 0.8, i * 2.1 - 3.15);
  } else if (k === 'muffin') {
    add(new THREE.CylinderGeometry(3.1, 2.3, 4, 18), 0xe6dccb, 0, -1.4);
    add(new THREE.SphereGeometry(3.6, 18, 12, 0, 6.3, 0, 1.6), 0x6b3f22, 0, 0.3);
  } else {
    add(new THREE.SphereGeometry(3.7, 18, 14), 0xa8322a, 0, 0, 0, 0.35).scale.y = 0.92;
    add(new THREE.CylinderGeometry(0.2, 0.2, 1.8, 6), 0x3b2616, 0, 3.8);
  }
  g.position.set(9.5, 3.4, 0.5);
  g.rotation.set(Math.PI / 2, 0, 0);
  return g;
}
/** What somebody on a break is doing, for the name tag and the list. */
export const says = (a) => (a.d?.id && a.d.state !== 'idle' ? WORKS : a.eats ? `Eating: ${FOOD[a.eats][0].toLowerCase()}` : 'On a break');
/** Somebody eats what was ordered, piece by piece. goes: whether there's time for more. */
function* eat(S, a, goes, secs) {
  const p = a.p;
  let t = 0;
  while (goes() && ((a.meal?.length || 0) > 0 || t < secs)) {
    a.eats = a.meal?.shift() || null;
    S.hold(a, a.eats || 'mug');
    a.onEat?.();
    const end = a.eats ? U(15, 22) : Math.max(4, secs - t);
    if (!a.seat) p.play('drink', { fade: 0.5, at: R() * 0.3 });
    for (let u = 0, clip = 0; u < end && goes() && (a.eats || !a.meal?.length); ) {
      const dt = yield;
      u += dt;
      t += dt;
      if (a.seat && (clip -= dt) < 0) {
        const c = pick(['sofa', 'sofa2', 'sofaLook']);
        p.play(c, { fade: 0.7, at: 0 });
        clip = p.C[c].dur * 0.9;
      }
    }
  }
  a.eats = null;
  a.onEat?.();
  S.hold(a, null);
}
/** A break: to the chef downstairs, or to the kitchen when there is no downstairs. secs: how long they stay when nothing is ordered. */
export function* rest(S, a, goes, secs) {
  const p = a.p,
    out = () => S.R.country.full && !closed(); // at night there is no chef
  if (!out()) {
    const s = S.spot('island') || S.spot('window');
    if (s) {
      a.spot = s.key;
      yield* S.walk(a, s.x, s.z, s.yaw);
    }
    yield* eat(S, a, goes, secs);
    return;
  }
  yield* down(S, a);
  const go = () => goes() && out(),
    used = (S.atBar ??= {});
  const bar = BAR.find((x) => !used[x]) ?? BAR[1];
  used[bar] = a;
  for (const q of WAY.slice(1)) yield* S.go(a, ...q);
  yield* S.go(a, 6.3, -3.9);
  yield* S.go(a, bar, -4.12);
  yield* S.face(a, Math.PI);
  p.play('talk', { fade: 0.4 });
  yield* S.wait(4);
  const food = a.meal?.length > 0,
    z = R() < 0.6 && SOFA.find((z) => !used[z]);
  if (z && go()) {
    used[bar] = null;
    used[z] = a;
    S.hold(a, a.meal?.[0] || 'mug');
    yield* S.go(a, 6.3, -3.9);
    yield* S.go(a, 6.3, -1.32);
    yield* S.go(a, 8.72, -1.35);
    const s = { x: 8.02, z, yaw: Math.PI / 2, y: GROUND, soft: true, who: a },
      st = p.startFor('sofaDown', s.x, s.z, s.yaw);
    yield* S.go(a, st.x, st.z);
    yield* S.face(a, st.yaw);
    yield* S.settle(a, st);
    p.move('sofaDown', 1.15);
    while (p.mv) yield;
    a.seat = s;
    yield* eat(S, a, go, food ? 8 : secs);
    yield* S.stand(a);
    yield* S.go(a, 8.72, -1.35);
  } else {
    yield* eat(S, a, go, food ? 8 : secs);
    yield* S.go(a, 6.3, -3.9);
    yield* S.go(a, 6.3, -1.32);
  }
  for (const k in used) if (used[k] === a) used[k] = null;
  for (const q of WAY.slice(0, 3).reverse()) yield* S.go(a, ...q);
  yield* S.up(a);
}
/** With the lift to the hall on the ground floor, like Office.down, but not out of the door. */
function* down(S, a) {
  const { IN, OUT, HALL } = S.gates;
  a.trip = true;
  yield* S.walk(a, ...IN);
  yield* S.go(a, ...OUT);
  yield* S.ride(a);
  yield* S.wait(1.6);
  a.p.pos.y = GROUND;
  S.sound?.fx('lift', { x: HALL[0], y: GROUND, z: -8.0 });
  yield* S.go(a, HALL[0], -6.2);
  yield* S.go(a, ...WAY[0]);
}

const $ = (i) => document.getElementById(i),
  el = (t, c, x) => Object.assign(document.createElement(t), { className: c || '', textContent: x || '' }),
  hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
/** The card to order from. page: { sim(), sel() } */
export class Orders {
  constructor(page) {
    this.page = page;
    $('ordx').onclick = () => this.open(false);
    for (const [box, list, kind] of [['orddrinks', DRINKS, 'drink'], ['ordfood', FOOD, 'food']])
      $(box).replaceChildren(
        ...Object.entries(list).map(([k, [name, color]]) => {
          const b = el('button'),
            dot = el('i');
          b.type = 'button';
          dot.style.background = hex(color);
          b.append(dot, name);
          b.onclick = () => this.add(kind, k);
          return b;
        }),
      );
    $('ordwho').onchange = () => this.draw(true);
    setInterval(() => !$('order').hidden && this.draw(), 700);
  }
  people() {
    return (this.page.sim()?.agents || []).filter((a) => !a.leaving && !a.going && !a.you);
  }
  open(on, who = null) {
    $('order').hidden = !on;
    if (!on) return;
    const L = this.people(),
      me = window.noxdock?.name.toLowerCase(),
      a = who || L.find((x) => me && x.name.toLowerCase().split(' ')[0] === me) || L[0];
    this.names = '';
    this.draw();
    if (a) $('ordwho').value = a.i;
    this.draw(true);
  }
  who() {
    return this.people().find((a) => String(a.i) === $('ordwho').value);
  }
  add(kind, k) {
    const S = this.page.sim(),
      a = this.who();
    let say = '';
    if (!a) say = 'Nobody is here to order for.';
    else if (kind === 'drink') {
      const c = S.coffee,
        why = c ? c.status(a) : { can: false, text: 'The coffee robot is not here' };
      if (why.can) c.order(a, 'you', k);
      else say = `${why.text}.`;
    } else if (closed()) say = `The chef has gone home. You can order food again from ${OPEN}:00.`;
    else if (!S.meal(a, k)) say = (a.meal?.length || 0) >= MOST ? `${a.name} has enough to eat.` : a.state === 'need' ? `${a.name} is waiting for your answer first.` : `${a.name} can’t go down just now.`;
    $('ordn').textContent = say || `${(kind === 'drink' ? DRINKS : FOOD)[k][0]} ordered for ${a.name}.`;
    this.draw(true);
  }
  draw() {
    const S = this.page.sim(),
      L = this.people(),
      names = L.map((a) => a.i + a.name).join('|');
    if (names !== this.names) {
      this.names = names;
      const was = $('ordwho').value;
      $('ordwho').replaceChildren(...L.map((a) => Object.assign(el('option', '', a.name), { value: a.i })));
      if (L.some((a) => String(a.i) === was)) $('ordwho').value = was;
    }
    const rows = [],
      c = S?.coffee;
    if (c?.now) rows.push([DRINKS[c.now.what || 'coffee'][0], c.now.who.name, 'being made']);
    for (const o of c?.queue || []) rows.push([DRINKS[o.what || 'coffee'][0], o.who.name, 'in line']);
    for (const a of L) {
      if (a.eats) rows.push([FOOD[a.eats][0], a.name, 'eating now']);
      for (const k of a.meal || []) rows.push([FOOD[k][0], a.name, a.trip ? 'with the chef' : 'going down']);
    }
    const key = JSON.stringify(rows);
    if (key === this.was) return;
    this.was = key;
    $('ordlist').replaceChildren(
      ...(rows.length ? rows : [['Nothing ordered', '', '']]).map(([what, who, how]) => {
        const li = el('li');
        li.append(el('b', '', what), el('span', '', who ? `${who}, ${how}` : ''));
        return li;
      }),
    );
  }
}
