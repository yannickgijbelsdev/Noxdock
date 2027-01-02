// Walking routes: a 10 cm grid of free floor, A* over it, then the path is pulled tight.
// The terrace in front of the building and the pavement are on the same grid, at negative y (z above 0). No way leads there: it's one storey
// down, and people take the lift (Office.down in sim.js).
import { BLOCKS, outsideFloor } from './street.js';
import { MORE_DESKS, TABLES } from './plan.js';
const S = 0.1,
  X0 = -3,
  Y0 = -11,
  NX = 292,
  NY = 220;
// blocked rectangles in floor-plan metres (x0,y0,x1,y1); y runs north, so three.js z = -y
export const RECT = [
  [6.9, 2.5, 10.1, 4.1],
  [11.7, 2.5, 14.9, 4.1], // desks
  [7.0, 5.76, 10.0, 6.14],
  [11.8, 5.76, 14.8, 6.14], // planters
  [2.0, 7.05, 3.2, 9.95], // meeting table
  [0, 5.94, 4.2, 6.06],
  [5.34, 6, 5.46, 11],
  [5.2, 5.94, 5.46, 6.06],
  [5.0, 6, 5.2, 6.95], // glass walls, open door
  [6.1, 10.3, 11.7, 11],
  [7.45, 8.18, 10.15, 9.14],
  [7.75, 7.84, 9.85, 8.2], // kitchen, island, stools
  [12.1, 10.6, 15.5, 11],
  [12.5, 8.95, 13.4, 9.85],
  [14.3, 8.95, 15.2, 9.85],
  [13.6, 8.95, 14.1, 9.45], // shelves, reading chairs
  [15.32, 6.65, 16.08, 8.45],
  [0.3, 1.6, 1.4, 3.85], // high table, sofa
  [2.25, 2.25, 3.65, 3.25],
  [4.1, 3.0, 5.0, 3.95],
  [4.1, 1.55, 5.0, 2.45],
  [0.5, 0.9, 1, 1.4], // lounge
  [0, 0, 18, 0.33],
  [11.85, 7.12, 13.75, 8.18],
  [15.87, 10.15, 16.55, 11],
  [1.28, 5.48, 3.02, 5.94], // table tennis, arcade machine, record player
  [5.46, 7.42, 5.96, 8.88],
  [5.46, 9.28, 5.68, 9.82],
  [17.32, 9.02, 18.0, 9.78],
  [0.0, 4.02, 0.68, 4.68],
  // fleet screen, charger of the coffee robot, server rack, printer station (robot/gear.js)
  [17.95, 0, 18.05, 1.9],
  [17.95, 2.94, 18.1, 11],
  [18, 4.72, 22.9, 11], // the server room: glass with the door, north wall
  [18.14, 4.0, 22.9, 4.75],
  [21.55, 3.9, 22.9, 4.75],
  [22.17, 0.65, 22.9, 3.8],
  [19.45, 1.34, 21.15, 2.15], // racks along two walls and in the middle (robot/lab.js)
];
export const DISC = [
  [5.42, 6.02, 0.2],
  [11, 6.35, 0.2],
  [5.55, 0.85, 0.32],
  [16.6, 1, 0.32],
  [0.7, 5.2, 0.35],
  [17.35, 10.35, 0.4],
  [0.55, 10.4, 0.3],
  [11.75, 6.6, 0.32],
  [6.45, 5.2, 0.16],
  [15.4, 5.2, 0.16],
  [17.74, 4.42, 0.17],
];
/** Noxdock: the storeys above have the same walls. These stand on the office floor only; the numbers are places in RECT and DISC. */
const ONLY1 = new Set([[0.3, 1.6], [2.25, 2.25], [4.1, 3.0], [4.1, 1.55], [0.5, 0.9], [11.85, 7.12], [15.87, 10.15], [1.28, 5.48], [5.46, 7.42], [17.32, 9.02], [0.0, 4.02], [18.14, 4.0], [21.55, 3.9], [22.17, 0.65], [19.45, 1.34]].map(String)),
  DESKS = new Set([[6.9, 2.5], [11.7, 2.5]].map(String)),
  plan = (f) => RECT.filter((r) => f === 1 || (!ONLY1.has(`${r[0]},${r[1]}`) && (f === 2 || !DESKS.has(`${r[0]},${r[1]}`)))).concat(f === 2 ? MORE_DESKS : f === 3 ? TABLES : []);
const R = 0.25,
  MAPS = [1, 2, 3].map(() => new Uint8Array(NX * NY));
let G = MAPS[0];
/** Which storey the next questions are about: 1 the office, 2 the office above it, 3 the restaurant. */
export const on = (f) => void (G = MAPS[(f || 1) - 1]);
for (const f of [1, 2, 3]) {
 const RECTS = plan(f);
 on(f);
 for (let j = 0; j < NY; j++)
  for (let i = 0; i < NX; i++) {
    const x = X0 + (i + 0.5) * S,
      y = Y0 + (j + 0.5) * S,
      out = y < 0;
    let b = out
      ? !outsideFloor(x, -y)
      : x < R || y < R || x > 22.9 - R || y > 11 - R;
    for (const r of out ? BLOCKS : RECTS) {
      const dx = Math.max(r[0] - x, 0, x - r[2]),
        dy = Math.max(r[1] - y, 0, y - r[3]);
      if (dx * dx + dy * dy < R * R) {
        b = true;
        break;
      }
    }
    if (!b && !out)
      for (const d of DISC)
        if (Math.hypot(x - d[0], y - d[1]) < d[2] + R) {
          b = true;
          break;
        }
    G[j * NX + i] = b ? 1 : 0;
  }
}
on(1);
// chairs are added once their places are known
export function blockDisc(x, z, r, f = 1) {
  const R2 = r + R,
    G = MAPS[f - 1];
  for (let j = 0; j < NY; j++)
    for (let i = 0; i < NX; i++) if (Math.hypot(X0 + (i + 0.5) * S - x, Y0 + (j + 0.5) * S + z) < R2) G[j * NX + i] = 1;
}
const at = (i, j) => (i < 0 || j < 0 || i >= NX || j >= NY ? 1 : G[j * NX + i]);
const cell = (x, z) => [Math.min(NX - 1, Math.max(0, Math.floor((x - X0) / S))), Math.min(NY - 1, Math.max(0, Math.floor((-z - Y0) / S)))];
export const free = (x, z) => {
  const [i, j] = cell(x, z);
  return !at(i, j);
};
/** The terrace is on the same map as the office, but a floor below. Nothing goes from one to the other here: see across() in sim.js. */
const down = (j) => j < -Y0 / S;
export const indoors = (z) => z < 0;
function near(i, j) {
  if (!at(i, j)) return [i, j];
  for (let r = 1; r < 14; r++) {
    let best = null,
      bd = 1e9;
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++)
        if (Math.max(Math.abs(a), Math.abs(b)) === r && !at(i + a, j + b) && down(j + b) === down(j)) {
          const d = a * a + b * b;
          if (d < bd) {
            bd = d;
            best = [i + a, j + b];
          }
        }
    if (best) return best;
  }
  return [i, j];
}
/** The free floor next to a place, or the place itself when there's none within 1.4 m. */
export const nearest = (x, z) => {
  if (free(x, z)) return [x, z];
  const [i, j] = near(...cell(x, z));
  return [X0 + (i + 0.5) * S, -(Y0 + (j + 0.5) * S)];
};
function clear(a, b) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2) || 1;
  for (let k = 0; k <= n; k++)
    if (at(Math.round(a[0] + ((b[0] - a[0]) * k) / n), Math.round(a[1] + ((b[1] - a[1]) * k) / n))) return false;
  return true;
}
const crowd = (a, b, pc) => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1;
  for (let k = 1; k <= n; k++) {
    const x = a[0] + ((b[0] - a[0]) * k) / n,
      y = a[1] + ((b[1] - a[1]) * k) / n;
    for (const q of pc) if (Math.hypot(x - q[0], y - q[1]) < 5.5) return true;
  }
  return false;
};
export function route(x0, z0, x1, z1, people = []) {
  if (indoors(z0) !== indoors(z1)) return [{ x: x0, z: z0 }, { x: x0, z: z0 }];
  // people standing still make their surroundings costly, so routes bend around them
  const pc = people.map((p) => [(p.x - X0) / S, (-p.z - Y0) / S]),
    extra = (i, j) => {
      let c = 0;
      for (const q of pc) {
        const d = Math.hypot(i + 0.5 - q[0], j + 0.5 - q[1]);
        if (d < 7) c += (7 - d) * 2.2;
      }
      return c;
    };
  const s = near(...cell(x0, z0)),
    e = near(...cell(x1, z1)),
    id = (i, j) => j * NX + i,
    g = new Float32Array(NX * NY).fill(1e9),
    par = new Int32Array(NX * NY).fill(-1),
    heap = [[0, id(...s)]];
  g[id(...s)] = 0;
  const E = id(...e),
    h = (i, j) => {
      const a = Math.abs(i - e[0]),
        b = Math.abs(j - e[1]);
      return Math.max(a, b) + 0.414 * Math.min(a, b);
    };
  const push = (n) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const t = heap[0],
      l = heap.pop();
    if (heap.length) {
      heap[0] = l;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[c], heap[i]] = [heap[i], heap[c]];
        i = c;
      }
    }
    return t;
  };
  while (heap.length) {
    const [, c] = pop();
    if (c === E) break;
    const i = c % NX,
      j = (c / NX) | 0;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        if ((!a && !b) || at(i + a, j + b) || (a && b && (at(i + a, j) || at(i, j + b)))) continue;
        const n = id(i + a, j + b),
          w = g[c] + (a && b ? 1.414 : 1) * (1 + (pc.length ? extra(i + a, j + b) : 0));
        if (w < g[n] - 1e-4) {
          g[n] = w;
          par[n] = c;
          push([w + h(i + a, j + b), n]);
        }
      }
  }
  const p = [];
  for (let c = E; c >= 0; c = par[c]) p.push([c % NX, (c / NX) | 0]);
  p.reverse();
  const q = [p[0]];
  let k = 0;
  while (k < p.length - 1) {
    let m = p.length - 1;
    while (m > k + 1 && (!clear(p[k], p[m]) || (pc.length && crowd(p[k], p[m], pc)))) m--;
    q.push(p[m]);
    k = m;
  }
  const out = q.map((c) => ({ x: X0 + (c[0] + 0.5) * S, z: -(Y0 + (c[1] + 0.5) * S) }));
  out[0] = { x: x0, z: z0 };
  out.push({ x: x1, z: z1 });
  return out;
}
