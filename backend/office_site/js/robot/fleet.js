// What the fleet screen shows, and where that comes from. The screen only knows the shape described here, so a feed from
// real robots can take the place of Simulated without touching the drawing. See docs/ROBOTS.md.
//
//   source.label      a word for the corner of the screen: 'Simulated' here, for example 'Live' for real robots
//   source.read()     { robots: [...], chargers: [{x, y}], orders: ['name', ...] }
//   a robot           { id, name, x, y, yaw, battery, charging, job, fault, path }
//                     x, y in metres on the floor plan, yaw in radians (0 = along x, counted towards y), battery from 0 to 1
//                     or null if it isn't known, fault '' when all is well, path a list of {x, y} still to go (optional)
import { RECT, DISC } from '../nav.js';
import { DOCK, PAD } from './gear.js';
export class Simulated {
  constructor(sim) {
    this.sim = sim;
    this.label = 'Simulated';
  }
  read() {
    const { coffee: c, tray: t } = this.sim,
      plan = (L, k) => (L || []).slice(k).map((q) => ({ x: q.x, y: -q.z })),
      turn = (yaw) => Math.atan2(-Math.cos(yaw), Math.sin(yaw));
    const robots = [];
    if (c) robots.push({ id: 'coffee', name: 'Coffee robot', x: c.g.pos.x, y: -c.g.pos.z, yaw: turn(c.g.yaw), battery: c.battery, charging: c.charging, job: c.job, fault: c.fault, path: plan(c.way, c.wayK) });
    if (t) robots.push({ id: 'tray', name: 'Tray robot', x: t.p.x, y: -t.p.z, yaw: turn(t.yaw), battery: t.battery, charging: t.charging, job: t.job, fault: t.fault, away: t.away, path: plan(t.path, t.k) });
    return { robots, chargers: [{ x: DOCK.sx, y: DOCK.sy }, PAD], orders: c ? c.queue.map((o) => o.who.name) : [] };
  }
}
const F = (c, s, w = 500) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`),
  COL = { coffee: '#ffb45c', tray: '#63d2c2' },
  other = ['#9ab8ff', '#e49ad6', '#b9d977'];
const fit = (c, s, w) => {
  s = String(s ?? '');
  if (c.measureText(s).width <= w) return s;
  while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s + '…';
};
let floor = null;
/** The floor plan, drawn once: x from left to right, the windows at the bottom. */
function plan(W, H, k) {
  if (floor) return floor;
  floor = document.createElement('canvas');
  floor.width = W;
  floor.height = H;
  const c = floor.getContext('2d');
  c.fillStyle = '#16302e';
  c.beginPath();
  c.roundRect(0, 0, W, H, 8);
  c.fill();
  c.strokeStyle = 'rgba(160,200,190,.09)';
  c.lineWidth = 1;
  c.beginPath();
  for (let x = 1; x < 23; x++) c.moveTo(x * k, 0), c.lineTo(x * k, H);
  for (let y = 1; y < 11; y++) c.moveTo(0, y * k), c.lineTo(W, y * k);
  c.stroke();
  c.fillStyle = '#2c4f4b';
  for (const [x0, y0, x1, y1] of RECT) {
    c.beginPath();
    c.roundRect(x0 * k, H - y1 * k, Math.max(3, (x1 - x0) * k), Math.max(3, (y1 - y0) * k), 3);
    c.fill();
  }
  for (const [x, y, r] of DISC) {
    c.beginPath();
    c.arc(x * k, H - y * k, r * k, 0, 7);
    c.fill();
  }
  return floor;
}
/** Draws the screen. size: 1200 by 690. */
export function drawFleet(c, source) {
  const W = 1200,
    H = 690,
    d = source.read(),
    k = 33.2,
    mw = 22.9 * k,
    mh = 11 * k,
    ox = 34,
    oy = 156;
  c.fillStyle = '#10201f';
  c.fillRect(0, 0, W, H);
  F(c, 40, 600);
  c.fillStyle = '#eef4f2';
  c.fillText('Robots', 34, 66);
  const at = 34 + c.measureText('Robots').width + 20;
  F(c, 21, 600);
  const lw = c.measureText(source.label).width + 28;
  c.strokeStyle = '#d9a75b';
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(at, 37, lw, 36, 18);
  c.stroke();
  c.fillStyle = '#f0c585';
  c.fillText(source.label, at + 14, 62);
  c.drawImage(plan(mw, mh, k), ox, oy);
  const X = (x) => ox + x * k,
    Y = (y) => oy + mh - y * k;
  for (const p of d.chargers || []) {
    c.fillStyle = 'rgba(70,214,164,.22)';
    c.beginPath();
    c.roundRect(X(p.x) - 13, Y(p.y) - 13, 26, 26, 6);
    c.fill();
    c.fillStyle = '#7fe6c0';
    c.beginPath();
    c.moveTo(X(p.x) + 2, Y(p.y) - 9);
    c.lineTo(X(p.x) - 6, Y(p.y) + 2);
    c.lineTo(X(p.x) - 1, Y(p.y) + 2);
    c.lineTo(X(p.x) - 2, Y(p.y) + 9);
    c.lineTo(X(p.x) + 6, Y(p.y) - 2);
    c.lineTo(X(p.x) + 1, Y(p.y) - 2);
    c.fill();
  }
  const col = (r, i) => COL[r.id] || other[i % other.length];
  d.robots.forEach((r, i) => {
    if (r.away) return;
    if (r.path?.length) {
      c.strokeStyle = col(r, i);
      c.globalAlpha = 0.55;
      c.lineWidth = 3;
      c.setLineDash([9, 8]);
      c.beginPath();
      c.moveTo(X(r.x), Y(r.y));
      for (const q of r.path) c.lineTo(X(q.x), Y(q.y));
      c.stroke();
      c.setLineDash([]);
      const e = r.path[r.path.length - 1];
      c.beginPath();
      c.arc(X(e.x), Y(e.y), 7, 0, 7);
      c.stroke();
      c.globalAlpha = 1;
    }
    c.save();
    c.translate(X(r.x), Y(r.y));
    c.rotate(-r.yaw);
    c.fillStyle = col(r, i);
    c.beginPath();
    c.moveTo(24, 0);
    c.lineTo(9, 10);
    c.lineTo(9, -10);
    c.fill();
    c.beginPath();
    c.arc(0, 0, 12.5, 0, 7);
    c.fill();
    c.strokeStyle = '#10201f';
    c.lineWidth = 2.5;
    c.stroke();
    c.restore();
  });
  // one card for each robot
  const cx = ox + mw + 26,
    cw = W - cx - 34;
  d.robots.slice(0, 3).forEach((r, i) => {
    const y = oy + i * 178,
      b = r.battery;
    c.fillStyle = '#1b302e';
    c.beginPath();
    c.roundRect(cx, y, cw, 164, 10);
    c.fill();
    c.fillStyle = col(r, i);
    c.beginPath();
    c.arc(cx + 27, y + 32, 9, 0, 7);
    c.fill();
    F(c, 25, 600);
    c.fillStyle = '#f0f5f3';
    c.fillText(fit(c, r.name, cw - 150), cx + 48, y + 41);
    F(c, 22, 600);
    c.textAlign = 'right';
    c.fillStyle = b === null || b === undefined ? '#9fb5b1' : b < 0.22 ? '#ffb45c' : '#bfe9da';
    c.fillText(b === null || b === undefined ? 'unknown' : `${Math.round(b * 100)}%`, cx + cw - 20, y + 40);
    c.textAlign = 'left';
    c.fillStyle = '#2b4542';
    c.fillRect(cx + 20, y + 58, cw - 40, 8);
    if (b) {
      c.fillStyle = b < 0.22 ? '#f09a2e' : '#46c79b';
      c.fillRect(cx + 20, y + 58, (cw - 40) * b, 8);
    }
    F(c, 20, 500);
    c.fillStyle = '#dbe6e3';
    c.fillText(fit(c, r.job, cw - 40), cx + 20, y + 100);
    F(c, 18, r.fault ? 600 : 400);
    c.fillStyle = r.fault ? '#ffb45c' : '#8fa8a4';
    c.fillText(fit(c, r.fault ? `Fault: ${r.fault[0].toLowerCase()}${r.fault.slice(1)}` : 'No faults', cw - 40), cx + 20, y + 136);
  });
  if (d.orders) {
    const y = oy + Math.min(3, d.robots.length) * 178 + 22;
    if (y < H - 60) {
      F(c, 20, 600);
      c.fillStyle = '#dbe6e3';
      c.fillText(d.orders.length ? `Orders waiting (${d.orders.length})` : 'No orders waiting', cx, y);
      F(c, 19, 400);
      c.fillStyle = '#9fb5b1';
      d.orders.slice(0, 3).forEach((n, i) => c.fillText(fit(c, `${i + 1}. ${n}`, cw), cx, y + 30 + i * 27));
    }
  }
  F(c, 17, 400);
  c.fillStyle = '#8fa8a4';
  c.fillText('Windows at the bottom, kitchen at the top. The dashed line is where a robot is heading.', 34, H - 28);
}
