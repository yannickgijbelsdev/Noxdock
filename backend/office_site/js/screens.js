// Live pictures: monitors, the task board, the meeting display, the whiteboard and the prints.
import { moreDesks, shown } from './plan.js';
import { logo, koodh } from './mark.js';
import { nearest, tokensOf, short } from './usage.js';
import { drawCosts } from './costs.js';
import { drawPulls } from './pulls.js';
const WALL = { costs: drawCosts, pulls: drawPulls };
import * as THREE from 'three';
import { patch, cube6 } from './core.js';
import { STATE } from './sim.js';
import { face } from './cast.js';
import { funBoard, film, funSlide, funDesk } from './fun/screens.js';

const TW = 512,
  TH = 304,
  R = Math.random;
const F = (c, s, w = 500) => {
  c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`;
};
const mono = (c, s) => {
  c.font = `${s}px ui-monospace, Menlo, Consolas, monospace`;
};
const rnd = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function code(c, t, k, dark = true) {
  c.fillStyle = dark ? '#14191f' : '#fbfbf9';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = dark ? '#1b2229' : '#eceeed';
  c.fillRect(0, 0, 96, TH);
  c.fillRect(0, 0, TW, 20);
  const r = rnd(k * 99 + 7);
  for (let i = 0; i < 12; i++) {
    c.fillStyle = i === 3 ? '#2c6e63' : dark ? '#4a5661' : '#b9c0c2';
    c.fillRect(10 + (r() > 0.5 ? 8 : 0), 32 + i * 17, 34 + r() * 36, 5);
  }
  const pal = dark
      ? ['#7fb6d9', '#c9d2d8', '#e0a872', '#8fc79a', '#c79ad0', '#65727d']
      : ['#2466a5', '#333', '#a85a18', '#2d7a45', '#7a4a9a', '#99a'],
    off = Math.floor(t * 0.9),
    typed = (t * 9) % 40;
  for (let i = 0; i < 17; i++) {
    const q = rnd((i + off) * 31 + k * 7 + 3);
    let x = 122 + Math.floor(q() * 4) * 12;
    const y = 32 + i * 15.6,
      n = q() < 0.12 ? 0 : 2 + q() * 5;
    c.fillStyle = dark ? '#3a4650' : '#c4cacc';
    c.fillRect(104, y, 8, 5);
    for (let j = 0; j < n; j++) {
      const w = 14 + q() * 58;
      if (i === 16 && x > 130 + typed * 6) break;
      c.fillStyle = pal[Math.floor(q() * 6)];
      c.fillRect(x, y, w, 6);
      x += w + 7;
    }
    if (i === 16 && t % 1 < 0.55) {
      c.fillStyle = '#fff';
      c.fillRect(x, y - 3, 2, 12);
    }
  }
}
function term(c, t, k) {
  c.fillStyle = '#0d1113';
  c.fillRect(0, 0, TW, TH);
  mono(c, 12);
  const off = Math.floor(t * 2.6),
    names = [
      'invoice.total',
      'invoice.refund',
      'auth.login',
      'auth.expired',
      'queue.retry',
      'queue.order',
      'search.rank',
      'search.empty',
      'export.csv',
      'webhook.sign',
    ];
  for (let i = 0; i < 18; i++) {
    const n = i + off,
      bad = n % 37 === 11;
    c.fillStyle = bad ? '#e0705f' : '#5fbf8b';
    c.fillText(bad ? 'FAIL' : 'PASS', 14, 22 + i * 16);
    c.fillStyle = '#aab6b8';
    c.fillText(`${names[n % 10]}  ${((n * 7) % 90) + 4} ms`, 58, 22 + i * 16);
  }
  c.fillStyle = '#1c2426';
  c.fillRect(300, 14, 196, 70);
  F(c, 26, 600);
  c.fillStyle = '#e8efee';
  c.fillText(`${(off * 3) % 214}/214`, 314, 50);
  c.fillStyle = '#2f8f6b';
  c.fillRect(314, 62, (168 * ((off * 3) % 214)) / 214, 6);
}
function dash(c, t, k) {
  c.fillStyle = '#fafaf8';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#12433e';
  c.fillRect(0, 0, TW, 26);
  const r = rnd(k * 17 + 5);
  for (let i = 0; i < 3; i++) {
    const x = 16 + i * 164;
    c.fillStyle = '#eceeea';
    c.fillRect(x, 40, 152, 62);
    F(c, 24, 600);
    c.fillStyle = '#17211f';
    c.fillText(
      [
        `${(41.2 + Math.sin(t * 0.3 + i) * 0.6).toFixed(1)}k`,
        `${(98.9 + Math.sin(t * 0.2) * 0.2).toFixed(1)}%`,
        `${Math.round(212 + Math.sin(t * 0.4) * 9)} ms`,
      ][i],
      x + 12,
      78,
    );
    c.fillStyle = '#9aa7a4';
    c.fillRect(x + 12, 52, 60, 5);
  }
  c.strokeStyle = '#1b7f72';
  c.lineWidth = 3;
  c.beginPath();
  for (let i = 0; i <= 60; i++) {
    const y = 210 - Math.sin((i + t * 1.5) * 0.22) * 22 - Math.sin((i + t) * 0.09 + k) * 26;
    i ? c.lineTo(16 + i * 5, y) : c.moveTo(16, y);
  }
  c.stroke();
  for (let i = 0; i < 9; i++) {
    const h = 30 + r() * 90 + Math.sin(t * 0.5 + i) * 6;
    c.fillStyle = i === 6 ? '#e07b00' : '#b9cfca';
    c.fillRect(338 + i * 18, 286 - h, 12, h);
  }
}
function doc(c, t, k) {
  c.fillStyle = '#e9ebea';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#fff';
  c.fillRect(76, 14, 360, TH);
  const r = rnd(k * 41 + 9);
  c.fillStyle = '#1b2422';
  c.fillRect(106, 38, 190, 13);
  const n = Math.floor(t * 1.4) % 60;
  for (let i = 0; i < 14; i++) {
    if (i === 5) {
      c.fillStyle = '#34413e';
      c.fillRect(106, 72 + i * 15, 120, 8);
      continue;
    }
    c.fillStyle = '#b4bcba';
    const w = i === 13 ? 40 + n * 3.5 : 300 - r() * 70;
    c.fillRect(106, 72 + i * 15, w, 5);
  }
}
function design(c, t, k) {
  c.fillStyle = '#d8dad8';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 70, TH);
  c.fillRect(TW - 84, 0, 84, TH);
  const cols = ['#1b7f72', '#e2b04a', '#d8694a', '#27474b'];
  for (let i = 0; i < 3; i++) {
    const x = 92 + i * 108;
    c.fillStyle = '#fff';
    c.fillRect(x, 48, 94, 200);
    c.fillStyle = cols[(i + k) % 4];
    c.fillRect(x, 48, 94, 70);
    c.beginPath();
    c.fillStyle = cols[(i + k + 1) % 4];
    c.arc(x + 47, 83, 20 + Math.sin(t + i) * 2, 0, 7);
    c.fill();
    c.fillStyle = '#c3cac8';
    c.fillRect(x + 10, 134, 60, 6);
    c.fillRect(x + 10, 148, 74, 4);
    c.fillRect(x + 10, 158, 50, 4);
    c.fillStyle = '#17211f';
    c.fillRect(x + 10, 220, 74, 16);
  }
  const i = Math.floor(t / 4) % 3;
  c.strokeStyle = '#2f7de0';
  c.lineWidth = 2;
  c.strokeRect(90 + i * 108, 46, 98, 204);
}
const KIND = [
  [doc, dash],
  [code, term],
  [design, code],
  [term, code],
  [design, design],
  [dash, term],
  [(c, t, k) => code(c, t, k, false), doc],
  [dash, code],
];

// ---- pictures for three of the roles: made up in the demo, and only a picture in the live office
function firmware(c, t, k) {
  code(c, t, k);
  // below the code: what the board says over its cable
  c.fillStyle = '#0b1012';
  c.fillRect(96, 206, TW - 96, TH - 206);
  c.fillStyle = '#26313a';
  c.fillRect(96, 206, TW - 96, 2);
  mono(c, 12);
  const S = ['boot: clock 170 MHz', 'can0: up, 1 Mbit', 'motor: loop 20 kHz ok', 'imu: 1.0 g, offset saved', 'adc: 4 channels ready', 'motor: current limit 12 A', 'watchdog: fed', 'log: 0 lost frames'],
    n = Math.floor(t * 0.8);
  for (let i = 0; i < 6; i++) {
    const j = n + i;
    c.fillStyle = '#5b7078';
    c.fillText(`${(j * 1.25).toFixed(2).padStart(8, ' ')}`, 106, 224 + i * 14.5);
    c.fillStyle = j % 5 === 1 ? '#8fd6a6' : '#b9c7cc';
    c.fillText(S[(j * 3) % S.length], 178, 224 + i * 14.5);
  }
}
function debug(c, t) {
  // registers, a signal and where the program has stopped
  c.fillStyle = '#12171b';
  c.fillRect(0, 0, TW, TH);
  mono(c, 13);
  const n = Math.floor(t / 2.5);
  for (let i = 0; i < 12; i++) {
    const r = rnd(i * 31 + (i % 4 === n % 4 ? n : 0));
    c.fillStyle = '#6d7f89';
    c.fillText(['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'sp', 'lr', 'pc', 'psr'][i], 18, 36 + i * 21);
    c.fillStyle = i % 4 === n % 4 ? '#f0c445' : '#c9d5da';
    c.fillText('0x' + Math.floor(r() * 2 ** 32).toString(16).padStart(8, '0'), 54, 36 + i * 21);
  }
  c.strokeStyle = '#26313a';
  c.strokeRect(176.5, 18.5, 318, 262);
  ['#7fd1f0', '#f0c445', '#8fd6a6', '#e58f8f'].forEach((col, j) => {
    c.strokeStyle = col;
    c.lineWidth = 1.6;
    c.beginPath();
    let on = 0;
    for (let x = 0; x < 316; x += 4) {
      const v = (Math.sin((Math.floor((x + t * 26) / (9 + j * 7)) * (j + 3) * 12.9898) % 628) * 43758.5) % 1 > 0 ? 1 : 0,
        y = 74 + j * 60 - v * 32;
      if (!x) c.moveTo(178, y);
      else {
        if (v !== on) c.lineTo(178 + x, 74 + j * 60 - on * 32);
        c.lineTo(178 + x, y);
      }
      on = v;
    }
    c.stroke();
  });
  c.lineWidth = 1;
}
function schematic(c, t, k) {
  c.fillStyle = '#f4f3ec';
  c.fillRect(0, 0, TW, TH);
  c.strokeStyle = '#e2e0d4';
  c.beginPath();
  for (let x = 0; x < TW; x += 16) c.moveTo(x + 0.5, 0), c.lineTo(x + 0.5, TH);
  for (let y = 0; y < TH; y += 16) c.moveTo(0, y + 0.5), c.lineTo(TW, y + 0.5);
  c.stroke();
  const wire = (...p) => {
    c.strokeStyle = '#2f7a4e';
    c.lineWidth = 2;
    c.beginPath();
    p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  };
  const chip = (x, y, w, h, name, pins) => {
    c.fillStyle = '#fdf6d8';
    c.strokeStyle = '#8e3a2e';
    c.lineWidth = 2;
    c.fillRect(x, y, w, h);
    c.strokeRect(x, y, w, h);
    c.fillStyle = '#4a3a30';
    F(c, 13, 600);
    c.fillText(name, x + 10, y + h / 2 + 4);
    c.strokeStyle = '#8e3a2e';
    c.beginPath();
    for (let i = 0; i < pins; i++) {
      const q = y + 16 + i * 16;
      c.moveTo(x, q), c.lineTo(x - 14, q);
      c.moveTo(x + w, q), c.lineTo(x + w + 14, q);
    }
    c.stroke();
  };
  chip(208, 80, 112, 144, 'MCU', 8);
  chip(48, 96, 80, 64, 'SENSOR', 3);
  chip(400, 112, 72, 80, 'DRIVER', 4);
  wire([142, 112], [194, 112]);
  wire([142, 128], [168, 128], [168, 144], [194, 144]);
  wire([334, 128], [386, 128]);
  wire([334, 144], [360, 144], [360, 160], [386, 160]);
  wire([80, 272], [272, 272], [272, 240]);
  c.strokeStyle = '#8e3a2e';
  c.lineWidth = 2;
  for (const [x, y] of [[80, 208], [112, 208], [352, 240], [448, 240]]) {
    c.strokeRect(x - 5, y, 10, 26);
    c.beginPath();
    c.moveTo(x, y - 12), c.lineTo(x, y), c.moveTo(x, y + 26), c.lineTo(x, y + 40);
    c.moveTo(x - 9, y + 40), c.lineTo(x + 9, y + 40);
    c.stroke();
  }
  // the wire that is being drawn
  const e = Math.min(1, (t % 9) / 5);
  wire([486, 128], [486 + 12 * Math.min(1, e * 3), 128], [498, 128 + 130 * Math.max(0, e - 0.33) * 1.5]);
}
function pcb(c, t) {
  c.fillStyle = '#0c1210';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#123527';
  c.beginPath();
  c.roundRect(56, 28, 400, 248, 12);
  c.fill();
  const r = rnd(41),
    done = Math.floor(t * 0.9) % 34;
  for (let i = 0; i < 26 + done * 0.5; i++) {
    c.strokeStyle = i % 3 ? '#c8553d' : '#4c79c9';
    c.lineWidth = i % 5 ? 2.4 : 5;
    let x = 80 + r() * 350,
      y = 46 + r() * 210;
    c.beginPath();
    c.moveTo(x, y);
    for (let j = 0; j < 3; j++) {
      const d = 14 + r() * 46,
        a = (Math.floor(r() * 8) * Math.PI) / 4;
      x = Math.min(446, Math.max(66, x + Math.cos(a) * d));
      y = Math.min(266, Math.max(38, y + Math.sin(a) * d));
      c.lineTo(x, y);
    }
    c.stroke();
    c.fillStyle = '#d8b45a';
    c.beginPath();
    c.arc(x, y, 4, 0, 7);
    c.fill();
  }
  c.fillStyle = '#d8b45a';
  for (let i = 0; i < 10; i++) for (const s of [0, 1]) c.fillRect(204 + i * 10, 106 + s * 84, 5, 14), c.fillRect(196 + s * 104, 120 + i * 7, 12, 3.5);
  c.strokeStyle = '#e9efe9';
  c.lineWidth = 1.5;
  c.strokeRect(210, 122, 84, 66);
  for (const [x, y] of [[72, 44], [440, 44], [72, 260], [440, 260]]) {
    c.fillStyle = '#d8b45a';
    c.beginPath();
    c.arc(x, y, 9, 0, 7);
    c.fill();
    c.fillStyle = '#0c1210';
    c.beginPath();
    c.arc(x, y, 5, 0, 7);
    c.fill();
  }
}
function fleetLog(c, t) {
  // batteries over the day, and what the robots did
  c.fillStyle = '#10201f';
  c.fillRect(0, 0, TW, TH);
  F(c, 18, 600);
  c.fillStyle = '#e6efec';
  c.fillText('Battery today', 24, 34);
  F(c, 13, 500);
  c.fillStyle = '#d9a75b';
  c.fillText('Simulated', TW - 88, 33);
  c.strokeStyle = 'rgba(160,200,190,.16)';
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 0; i < 4; i++) c.moveTo(24, 56 + i * 32), c.lineTo(TW - 24, 56 + i * 32);
  c.stroke();
  [['#ffb45c', 150, 40], ['#63d2c2', 205, 90]].forEach(([col, T, o]) => {
    c.strokeStyle = col;
    c.lineWidth = 2.5;
    c.beginPath();
    for (let x = 0; x <= TW - 48; x += 4) {
      const p = ((x + o + t * 1.5) % T) / T,
        v = p < 0.76 ? 0.92 - p * 0.92 : 0.22 + (p - 0.76) * 2.9;
      x ? c.lineTo(24 + x, 154 - v * 98) : c.moveTo(24, 154 - v * 98);
    }
    c.stroke();
  });
  F(c, 14, 500);
  const L = ['Coffee robot: cup delivered', 'Tray robot: round finished', 'Coffee robot: cup collected', 'Coffee robot: way blocked, new route', 'Tray robot: charging', 'Coffee robot: back at the charger'],
    n = Math.floor(t / 6);
  for (let i = 0; i < 5; i++) {
    const s = L[(n + 5 - i) % L.length];
    c.fillStyle = s[0] === 'C' ? '#ffb45c' : '#63d2c2';
    c.beginPath();
    c.arc(31, 188 + i * 24, 4.5, 0, 7);
    c.fill();
    c.fillStyle = i ? '#a9bfba' : '#e6efec';
    c.fillText(s, 46, 193 + i * 24);
  }
}
const FOR = { embedded: [firmware, debug], electronics: [schematic, pcb] };
/** The picture for somebody with one of these roles, or nothing. */
const ofJob = (job, m, fleet) => (job === 'fleet' ? (m ? fleetLog : fleet) : Object.hasOwn(FOR, job) ? FOR[job][m] : null);

// ---- live office: a picture of the kind of work, never its content
function shell(c, t, k) {
  c.fillStyle = '#0d1113';
  c.fillRect(0, 0, TW, TH);
  const off = Math.floor(t * 2.2);
  for (let i = 0; i < 17; i++) {
    const q = rnd((i + off) * 53 + k * 11 + 3),
      top = 44 + i * 15;
    if (top > TH - 8) break;
    c.fillStyle = q() < 0.16 ? '#4fb58a' : '#5d6b6e';
    let x = 16;
    const n = 1 + Math.floor(q() * 4);
    for (let j = 0; j < n; j++) {
      const w = 20 + q() * 90;
      c.fillRect(x, top, w, 6);
      x += w + 8;
    }
  }
}
function page(c, t, k) {
  c.fillStyle = '#e4e7e6';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#fff';
  c.fillRect(26, 40, TW - 52, TH);
  const y0 = -((t * 9) % 300);
  for (let i = 0; i < 44; i++) {
    const y = y0 + 60 + i * 16;
    if (y < 42 || y > TH) continue;
    const q = rnd((i % 19) * 37 + k * 5 + 1),
      v = q();
    if (i % 19 === 4) {
      c.fillStyle = '#c9d6d2';
      c.fillRect(50, y - 4, 180, 14);
      continue;
    }
    c.fillStyle = i % 9 === 0 ? '#34413e' : '#b6bfbc';
    c.fillRect(50, y, i % 9 === 0 ? 150 : 250 + v * 150, 6);
  }
}
function calm(c, t, k, name, sub) {
  const g = c.createLinearGradient(0, 0, TW, TH);
  g.addColorStop(0, '#173c3a');
  g.addColorStop(1, '#0f2524');
  c.fillStyle = g;
  c.fillRect(0, 0, TW, TH);
  if (!name) return void logo(c, 'nwhite', TW / 2, TH / 2 - 62, 124, true);
  logo(c, 'nwhite', TW - 74, 30, 46);
  F(c, 34, 600);
  c.fillStyle = '#eef4f2';
  c.fillText(fit(c, name, TW - 60), 30, 150);
  F(c, 20, 500);
  c.fillStyle = '#9fbab5';
  c.fillText(fit(c, sub, TW - 60), 30, 184);
}
const fit = (c, s, w) => {
  s = String(s || '');
  if (c.measureText(s).width <= w) return s;
  while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1);
  return s + '…';
};
const clockStr = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
function bar(c, text, col, right = '') {
  c.fillStyle = '#11191d';
  c.fillRect(0, 0, TW, 30);
  c.fillStyle = '#1e2c31';
  c.fillRect(0, 29, TW, 1);
  c.fillStyle = col;
  c.beginPath();
  c.arc(16, 15, 5.5, 0, 7);
  c.fill();
  const rw = right ? Math.min(160, c.measureText(right).width + 18) : 0;
  F(c, 15, 600);
  c.fillStyle = '#eef4f2';
  c.fillText(fit(c, text, TW - 44 - rw), 30, 20);
  if (right) {
    mono(c, 11);
    c.fillStyle = '#8aa3a0';
    c.textAlign = 'right';
    c.fillText(fit(c, right, 150), TW - 12, 19);
    c.textAlign = 'left';
  }
}
function foot(c, left, mid = '', right = '', err = false) {
  c.fillStyle = '#0e1619';
  c.fillRect(0, TH - 24, TW, 24);
  c.fillStyle = '#1e2c31';
  c.fillRect(0, TH - 24, TW, 1);
  mono(c, 11);
  c.fillStyle = '#89a39f';
  c.fillText(fit(c, left, 210), 12, TH - 8);
  if (mid) {
    c.fillStyle = err ? '#e57b68' : '#7ac9a6';
    c.fillText(fit(c, mid, 160), 232, TH - 8);
  }
  if (right) {
    c.fillStyle = '#9bb0ad';
    c.textAlign = 'right';
    c.fillText(fit(c, right, 130), TW - 12, TH - 8);
    c.textAlign = 'left';
  }
}
function telemetry(c, a) {
  const d = a.d,
    used = tokensOf(d.id),
    col = STATE[a.state][1];
  c.fillStyle = '#0f1619';
  c.fillRect(0, 0, TW, TH);
  bar(c, d.project || d.name, col, d.model || '');
  // KPI strip from real feed numbers
  const cards = [
    ['STEPS', String(d.tools || 0), '#eef4f2'],
    ['ERRORS', String(d.errors || 0), d.errors ? '#e57b68' : '#85cba8'],
    ['TOKENS', used ? `${short(used.in + used.write + used.out)}` : '—', '#8ec5e8'],
  ];
  cards.forEach(([lbl, val, vc], i) => {
    const x = 14 + i * 164;
    c.fillStyle = '#162126';
    c.beginPath();
    c.roundRect(x, 40, 154, 52, 6);
    c.fill();
    mono(c, 10);
    c.fillStyle = '#758b8e';
    c.fillText(lbl, x + 10, 56);
    F(c, 20, 600);
    c.fillStyle = vc;
    c.fillText(val, x + 10, 81);
  });
  // recent real activity log
  mono(c, 10);
  c.fillStyle = '#6f8588';
  c.fillText('ACTIVITY LOG', 16, 112);
  c.fillStyle = '#1d2b30';
  c.fillRect(14, 118, TW - 28, 1);
  const logs = (d.log || []).slice(0, 7);
  mono(c, 11.5);
  logs.forEach((l, i) => {
    const y = 136 + i * 21;
    c.fillStyle = i ? '#51676a' : col;
    c.beginPath();
    c.arc(20, y - 4, 3, 0, 7);
    c.fill();
    c.fillStyle = i ? '#a5b7b9' : '#eef4f2';
    c.fillText(fit(c, l.text, TW - 46), 30, y);
  });
  foot(c, d.name, d.tasks ? `${d.done}/${d.tasks} tasks` : STATE[a.state][0], clockStr(), !!d.errors);
}
function nocDash(c, t, k, title = 'CLUSTER TELEMETRY') {
  c.fillStyle = '#080e13';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#0f1922';
  c.fillRect(0, 0, TW, 30);
  mono(c, 11);
  c.fillStyle = '#56c7e8';
  c.fillText(fit(c, title, 280), 14, 19);
  c.fillStyle = '#38c98e';
  c.textAlign = 'right';
  c.fillText('NOMINAL · 99.98%', TW - 14, 19);
  c.textAlign = 'left';
  // live metric grid
  c.strokeStyle = 'rgba(72,140,175,.16)';
  c.beginPath();
  for (let y = 52; y <= 172; y += 30) (c.moveTo(14, y), c.lineTo(TW - 14, y));
  for (let x = 14; x < TW - 14; x += 48) (c.moveTo(x, 44), c.lineTo(x, 180));
  c.stroke();
  [['#38d49a', 1.4, 0], ['#55b8f0', 0.9, 2.2]].forEach(([col, spd, ph]) => {
    c.strokeStyle = col;
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i <= 60; i++) {
      const x = 14 + (i * (TW - 28)) / 60,
        y = 120 - Math.sin(i * 0.24 + t * spd + k + ph) * 26 - Math.cos(i * 0.11 + t * 0.7 + ph) * 16;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  });
  c.lineWidth = 1;
  // service status tiles
  const svcs = ['API-GW', 'QUEUE', 'AUTH', 'RUNNER'];
  svcs.forEach((s, i) => {
    const x = 14 + i * 122;
    c.fillStyle = '#0f1a22';
    c.fillRect(x, 194, 114, 72);
    c.fillStyle = i === 1 && Math.floor(t + k) % 9 === 0 ? '#f0a63a' : '#2fd48c';
    c.fillRect(x, 194, 114, 3);
    mono(c, 11);
    c.fillStyle = '#7e99a8';
    c.fillText(s, x + 10, 214);
    F(c, 18, 600);
    c.fillStyle = '#e6f0f5';
    c.fillText(`${Math.round(18 + ((i * 19 + k * 7) % 65) + Math.sin(t + i) * 4)} ms`, x + 10, 248);
  });
}
function labDash(c, t, k) {
  c.fillStyle = '#0b1518';
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = '#122227';
  c.fillRect(0, 0, TW, 30);
  mono(c, 11);
  c.fillStyle = '#63d2c2';
  c.fillText('BENCH TELEMETRY · 20 kHz', 14, 19);
  c.fillStyle = '#9db7ba';
  c.textAlign = 'right';
  c.fillText('24.1 V · 1.8 A', TW - 14, 19);
  c.textAlign = 'left';
  c.strokeStyle = 'rgba(99,210,194,.14)';
  c.beginPath();
  for (let y = 50; y <= 210; y += 40) (c.moveTo(14, y), c.lineTo(TW - 14, y));
  c.stroke();
  [['#63d2c2', 1.9, 0], ['#f0c445', 3.1, 1.4]].forEach(([col, f, ph]) => {
    c.strokeStyle = col;
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i <= 80; i++) {
      const x = 14 + (i * (TW - 28)) / 80,
        y = 130 - Math.sin(i * 0.32 * f + t * 2.5 + k + ph) * 44 * (0.6 + 0.4 * Math.sin(i * 0.08 + ph));
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  });
  c.lineWidth = 1;
  mono(c, 12);
  c.fillStyle = '#8eb0b3';
  c.fillText(`TEMP ${(38.2 + Math.sin(t * 0.4 + k) * 0.8).toFixed(1)} °C   PWM 64%   CAN0 OK`, 16, 252);
}
/** Noxdock: the sign-in screen of the computer, drawn. Nobody can type here; it's the picture on a desk in the office. */
const faces = new Map();
function signIn(c, a, second) {
  const t = a.login,
    g = c.createLinearGradient(0, 0, TW, TH);
  g.addColorStop(0, '#0a2a5e');
  g.addColorStop(0.55, '#1668c7');
  g.addColorStop(1, '#5fb2f2');
  c.fillStyle = g;
  c.fillRect(0, 0, TW, TH);
  c.fillStyle = 'rgba(255,255,255,.07)';
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.ellipse(TW * 0.62, TH * 1.1, 90 + i * 62, 60 + i * 52, -0.5, 0, 7);
    c.fill();
  }
  const mark = (x, y, s, col) => {
      c.fillStyle = col;
      const q = s * 0.474;
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) c.fillRect(x + i * (s - q), y + j * (s - q), q, q);
    },
    x = TW / 2;
  c.textAlign = 'center';
  c.fillStyle = '#fff';
  if (t > 2.45) {
    // signed in: the desktop
    c.fillStyle = 'rgba(238,243,250,.93)';
    c.fillRect(0, TH - 26, TW, 26);
    mark(x - 8, TH - 21, 16, '#0078d6');
    mark(x - 46, 84, 92, '#fff');
    c.textAlign = 'left';
    return;
  }
  if (second) {
    mark(x - 30, TH / 2 - 30, 60, '#fff');
    c.textAlign = 'left';
    return;
  }
  const im = faces.get(a.av) || faces.set(a.av, Object.assign(new Image(), { crossOrigin: 'anonymous', src: face(a.av) })).get(a.av);
  c.save();
  c.beginPath();
  c.arc(x, 88, 46, 0, 7);
  c.fillStyle = '#dfe7f1';
  c.fill();
  c.clip();
  if (im.complete && im.naturalWidth) c.drawImage(im, x - 46, 42, 92, 92);
  c.restore();
  c.fillStyle = '#fff';
  F(c, 26, 600);
  c.fillText(a.name.slice(0, 26), x, 166);
  if (t < 1.75) {
    c.fillStyle = 'rgba(255,255,255,.94)';
    c.fillRect(x - 92, 184, 184, 32);
    c.fillStyle = '#0078d6';
    c.fillRect(x - 92, 214, 184, 2);
    c.fillStyle = '#16202c';
    for (let i = 0; i < Math.min(8, Math.floor((t - 0.5) * 7)); i++) {
      c.beginPath();
      c.arc(x - 76 + i * 15, 200, 4, 0, 7);
      c.fill();
    }
  } else {
    F(c, 18);
    c.fillText('Welcome', x + 14, 207);
    for (let i = 0; i < 6; i++) {
      const w = t * 5 - i * 0.42;
      c.beginPath();
      c.arc(x - 44 + Math.sin(w) * 9, 201 - Math.cos(w) * 9, 2, 0, 7);
      c.fill();
    }
  }
  mark(16, TH - 36, 20, '#fff');
  c.textAlign = 'left';
}
function real(c, t, k, a, second, own, th = 'hq') {
  if (!a) {
    if (th === 'noc') {
      nocDash(c, t * 0.5, k, 'STANDBY NODE');
      return;
    }
    c.fillStyle = '#050606';
    c.fillRect(0, 0, TW, TH);
    return;
  }
  const d = a.d,
    on = d.state === 'work';
  if (second) {
    if (on && own) {
      own(c, t * 0.4, k);
      bar(c, d.project || d.name, STATE[a.state][1], d.model || '');
      return;
    }
    if (th === 'noc' && on) return nocDash(c, t, k, d.project || d.name);
    if (th === 'lab' && on) return labDash(c, t, k);
    if (on || d.state === 'think' || d.state === 'need' || d.state === 'failed') return telemetry(c, a);
    return calm(c, t, k);
  }
  if (d.state === 'need') {
    c.fillStyle = '#1f1508';
    c.fillRect(0, 0, TW, TH);
    c.strokeStyle = '#f09a2e';
    c.lineWidth = 4;
    c.strokeRect(8, 8, TW - 16, TH - 16);
    c.lineWidth = 1;
    bar(c, d.project || d.name, '#ffb45c', d.model || '');
    F(c, 38, 600);
    c.fillStyle = '#ffb45c';
    c.fillText('Needs your input', 28, 128);
    F(c, 19, 500);
    c.fillStyle = '#f5e1c8';
    c.fillText(fit(c, d.text, TW - 56), 28, 166);
    if (d.log?.length) {
      mono(c, 12);
      c.fillStyle = '#b99974';
      c.fillText(fit(c, `Last: ${d.log[0].text}`, TW - 56), 28, 214);
    }
    foot(c, d.name, `${d.tools || 0} steps`, clockStr(), !!d.errors);
    return;
  }
  if (!on && d.state !== 'think') return calm(c, t, k, d.name, d.text);
  const drawFn =
    th === 'noc'
      ? d.kind === 'run'
        ? shell
        : d.kind === 'edit'
          ? code
          : (cc, tt, kk) => nocDash(cc, tt, kk, d.project || d.name)
      : th === 'lab' && !own
        ? d.kind === 'run'
          ? shell
          : d.kind === 'edit'
            ? firmware
            : labDash
        : ({ edit: own, run: shell, read: page, web: page, plan: page, delegate: page, other: shell })[d.kind] || own || code;
  drawFn(c, on ? t : t * 0.05, k);
  bar(c, d.text || d.name, STATE[a.state][1], d.model || d.project || '');
  foot(
    c,
    d.project || d.name,
    d.errors ? `${d.tools || 0} steps · ${d.errors} err` : `${d.tools || 0} steps`,
    d.tasks ? `${d.done}/${d.tasks} done` : clockStr(),
    !!d.errors,
  );
}

// radius, x, height (z is the wall); and radius, x, height, z, height of the ceiling
const ROWS = 8;
const WALL_CLOCK = [0.62, 9.9, 2.72];
export class Screens {
  constructor(room, scene) {
    this.t = 0;
    this.n = 0;
    const more = moreDesks(room.layout), // Noxdock: the extra desks of the second floor have screens of their own, on the lower half of the picture
      L = { ...room.layout, seats: [...room.layout.seats, ...more.seats], screens: [...room.layout.screens, ...more.screens] };
    this.tiles = [];
    this.evidenceLayer = new THREE.Group();
    this.evidenceLayer.name = 'shared-desk-evidence';
    this.evidenceSurfaces = new Map();
    room.floors.office.add(this.evidenceLayer);
    this.walls = { board: 'usual', meet: 'usual' }; // what you chose under Yours
    const cv = (this.cv = document.createElement('canvas'));
    cv.width = TW * 4;
    cv.height = TH * ROWS;
    this.c = cv.getContext('2d');
    this.map = new THREE.CanvasTexture(cv);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 4;
    const glass = (map, e) =>
        new THREE.MeshStandardMaterial({
          color: 0x050607,
          roughness: 0.22,
          emissive: 0xffffff,
          emissiveMap: map,
          emissiveIntensity: e,
          envMapIntensity: 0.55,
        }),
      dm = (this.dm = glass(this.map, 1.15));
    let k = 0;
    let pos = [],
      nor = [],
      uv = [],
      idx = [];
    const ready = (to) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      to.add(new THREE.Mesh(g, dm));
      [pos, nor, uv, idx] = [[], [], [], []];
    };
    const monitor = (s) => {
        const seat = L.seats[s.desk],
          c = Math.cos(seat.rz),
          n = Math.sin(seat.rz),
          tile = k++,
          col = tile % 4,
          row = Math.floor(tile / 4);
        this.tiles.push([s.desk, +s.id.split('_')[1], col, row]);
        const a = s.rz,
          P = (u, v) => {
            const lx = s.loc[0] + u * Math.cos(a),
              ly = s.loc[1] + u * Math.sin(a);
            return [seat.origin[0] + lx * c - ly * n, s.loc[2] + v, -(seat.origin[1] + lx * n + ly * c)];
          },
          w = s.s[0] / 2,
          h = s.s[1] / 2,
          b = pos.length / 3,
          nx = Math.sin(a),
          ny = -Math.cos(a);
        for (const [u, v, uu, vv] of [
          [-w, -h, 0, 0],
          [w, -h, 1, 0],
          [w, h, 1, 1],
          [-w, h, 0, 1],
        ]) {
          pos.push(...P(u, v));
          nor.push(nx * c - ny * n, 0, -(nx * n + ny * c));
          uv.push((col + 0.004 + uu * 0.992) / 4, 1 - (row + 1 - (0.005 + vv * 0.99)) / ROWS);
        }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        if (s.desk > 13) return;
        // A separate surface, preferring the second monitor if a desk has two; never reuse the atlas (laptops share its tiles).
        // A desk with only one monitor still keeps its request for input, when there is one.
        const secondary = +s.id.split('_')[1] === 1;
        if (secondary || !this.evidenceSurfaces.has(s.desk)) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(b * 3, (b + 4) * 3), 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
          g.setIndex([0, 1, 2, 0, 2, 3]);
          this.evidenceSurfaces.get(s.desk)?.geometry.dispose();
          this.evidenceSurfaces.set(s.desk, { geometry: g, secondary });
        }
      };
    for (const s of room.layout.screens) if (s.desk !== undefined) monitor(s);
    // open laptops
    const lap = (m, tile, ry) => {
      const b = pos.length / 3,
        v = new THREE.Vector3(),
        n = new THREE.Vector3(0, 0, 1).transformDirection(m),
        c = tile % 4,
        r = Math.floor(tile / 4);
      for (const [u, w, a, q] of [
        [-0.147, -0.097, 0, 0],
        [0.147, -0.097, 1, 0],
        [0.147, 0.097, 1, 1],
        [-0.147, 0.097, 0, 1],
      ]) {
        v.set(u, w, 0.0042).applyMatrix4(m);
        pos.push(v.x, v.z, -v.y);
        nor.push(n.x, n.z, -n.y);
        uv.push((c + 0.004 + a * 0.992) / 4, 1 - (r + 1 - (0.005 + q * 0.99)) / ROWS);
      }
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const Mx = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z),
      Rz = (a) => new THREE.Matrix4().makeRotationZ(a),
      Rx = (a) => new THREE.Matrix4().makeRotationX(a);
    const laptop = (d) => {
      const q = L.seats[d];
      lap(
        Mx(q.origin[0], q.origin[1], 0)
          .multiply(Rz(q.rz))
          .multiply(Mx(-0.61, 0.53, 0.87))
          .multiply(Rz(0.35))
          .multiply(Rx((74 * Math.PI) / 180)),
        this.tiles.findIndex((x) => x[0] === d && x[1] === 0),
      );
    };
    [2, 5, 7].forEach(laptop);
    lap(
      Mx(2.79, 9.38, 0.85)
        .multiply(Rz(Math.PI / 2))
        .multiply(Rx(((90 - 16) * Math.PI) / 180)),
      1,
    );
    ready(scene);
    for (const s of L.screens) if (s.desk > 13) monitor(s);
    for (const s of more.seats) if ([2, 5, 7].includes(s.like)) laptop(s.n);
    ready(room.floors.second);
    this.base = this.tiles.filter((t) => t[0] < 14).length;
    this.tiles.forEach((_, i) => this.tile(i));
    const wall = (id, w, h, e) => {
      const s = L.screens.find((x) => x.id === id),
        q = document.createElement('canvas');
      q.width = w;
      q.height = h;
      const t = new THREE.CanvasTexture(q);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(...s.s), e ? glass(t, e) : null);
      m.position.set(s.p[0], s.p[2], -s.p[1]);
      m.rotation.y = Math.atan2(s.n[0], -s.n[1]);
      scene.add(m);
      return { c: q.getContext('2d'), t, m, s };
    };
    this.board = wall('board', 1420, 800, 1.0);
    this.meet = wall('meet', 1280, 720, 1.0);
    this.white = wall('white', 1170, 595, 0);
    this.lit = [...room.lit];
    const print = (o, map, rough, p) => {
      const ac = cube6();
      o.material = patch(new THREE.MeshStandardMaterial({ map, roughness: rough }), 'p', { ac });
      o.receiveShadow = true;
      this.lit.push([o, ac]);
    };
    this.sketch(this.white.c);
    print(this.white.m, this.white.t, 0.25);
    this.prints = [];
    L.art.forEach((a, i) => {
      const q = document.createElement('canvas');
      q.width = 520;
      q.height = 720;
      this.art(q.getContext('2d'), i);
      const t = new THREE.CanvasTexture(q);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(...a.s));
      m.position.set(a.p[0], a.p[2], -a.p[1]);
      m.rotation.y = Math.PI / 2;
      (room.floors?.scene || scene).add(m); // on every storey
      print(m, t, 0.6);
      this.prints.push({ c: q.getContext('2d'), t, own: null });
    });
    // Noxdock: a big clock on the back wall
    this.hands = [];
    const face = (() => {
        const q = document.createElement('canvas'),
          x = q.getContext('2d');
        q.width = q.height = 1024;
        x.fillStyle = '#f7f6f2';
        x.fillRect(0, 0, 1024, 1024);
        x.translate(512, 512);
        for (let i = 0; i < 60; i++) {
          const big = i % 5 === 0;
          x.save();
          x.rotate((i * Math.PI) / 30);
          x.fillStyle = '#15181a';
          x.fillRect(big ? -9 : -3.5, -486, big ? 18 : 7, big ? 62 : 30);
          x.restore();
        }
        F(x, 104, 600);
        x.fillStyle = '#15181a';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        for (let i = 1; i <= 12; i++) x.fillText(String(i), Math.sin((i * Math.PI) / 6) * 352, -Math.cos((i * Math.PI) / 6) * 352 + 6);
        logo(x, 'n', 0, 120, 92, true);
        const t = new THREE.CanvasTexture(q);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
      })(),
      dark = new THREE.MeshStandardMaterial({ color: 0x15181a, roughness: 0.45, metalness: 0.4 }),
      ink = new THREE.MeshBasicMaterial({ color: 0x15181a }),
      red = new THREE.MeshBasicMaterial({ color: 0xc8402f }),
      clock = (r, x, y, z, yaw) => {
        const g = new THREE.Group(),
          f = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 64)),
          bar = (w, a, b, d, m) => {
            const o = new THREE.Mesh(new THREE.PlaneGeometry(w * r, (b - a) * r).translate(0, ((a + b) / 2) * r, 0), m);
            o.position.z = d;
            g.add(o);
            return o;
          };
        g.position.set(x, y, z);
        g.rotation.y = yaw;
        g.add(f);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, r * 0.045, 12, 72), dark);
        g.add(rim);
        this.hands.push({ h: bar(0.075, -0.14, 0.52, 0.006, ink), m: bar(0.05, -0.16, 0.82, 0.009, ink), s: bar(0.016, -0.2, 0.84, 0.012, red) });
        const pin = new THREE.Mesh(new THREE.CircleGeometry(r * 0.05, 24), red);
        pin.position.z = 0.014;
        g.add(pin);
        (room.floors?.scene || scene).add(g);
        // it gets the light of the place it hangs in, and is a little lit itself so that it can be read in the evening
        const ac = cube6();
        f.material = patch(new THREE.MeshStandardMaterial({ map: face, roughness: 0.5, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: 0.14 }), 'p', { ac });
        this.lit.push([g, ac]);
      };
    clock(WALL_CLOCK[0], WALL_CLOCK[1], WALL_CLOCK[2], -10.93, 0);
  }
  light(pr) {
    for (const [o, ac] of this.lit) pr.sample(o.position.x + (o.position.x < 9 ? 0.3 : -0.3), o.position.y, o.position.z, ac);
  }
  tile(i) {
    const [d, m, col, row] = this.tiles[i],
      c = this.c,
      job = this.sim?.agents.find((a) => this.live && a.home === this.live.at(d))?.job,
      own = ofJob(job, m, (x) => this.gear && x.drawImage(this.gear.map.c.canvas, 0, this.live ? 32 : 5, TW, this.live ? TH - 32 : 294));
    c.save();
    c.translate(col * TW, row * TH);
    c.beginPath();
    c.rect(0, 0, TW, TH);
    c.clip();
    const s = this.live?.at(d).who,
      th = this.theme || 'hq';
    const self = this.live?.agents.find((a) => a.home === this.live.at(d) && a.seat === a.home);
    if (self && self.login !== null && self.login !== undefined) return signIn(c, self, m > 0), void c.restore();
    // Noxdock: koodh.com is open on the second screen of every other desk
    if (m > 0 && d % 2 === 0 && koodh(c, this.t + d * 7, TW, TH)) return void c.restore();
    if (s?.pc && s.off && s.seat === this.live.at(d)) funDesk(c, s.pc, this.live.fun.clock - s.pc.t0, m > 0, this.live.fun);
    else if (this.live)
      real(
        c,
        this.t + d * 13,
        d * 2 + m + 1,
        this.live.agents.find((a) => a.home === this.live.at(d) && (a.seat === a.home || a.state !== 'rest')),
        m > 0,
        own,
        th,
      );
    else (own || KIND[d % 8][m])(c, this.t + d * 13, d * 2 + m + 1);
    c.restore();
  }
  /** Keep a shared image at a reserved desk while its session takes a break, never under another occupant. */
  shared(store, sim) {
    let erased = false;
    for (const [d, surface] of this.evidenceSurfaces) {
      const seat = sim?.seats[d], a = seat && sim.real.find((candidate) => candidate.home === seat);
      const r = a && (!seat.who || seat.who === a) && (surface.secondary || a.state !== 'need') && store.get(a);
      if ((r || null) === (surface.item || null)) continue;
      if (surface.mesh) {
        erased = true;
        this.evidenceLayer.remove(surface.mesh);
        const m = surface.mesh.material;
        m.map.image.width = m.map.image.height = 0;
        m.map.dispose();
        m.dispose();
        surface.mesh = null;
      }
      surface.item = r || null;
      if (!r) continue;
      const cv = document.createElement('canvas');
      cv.width = TW;
      cv.height = TH;
      const c = cv.getContext('2d');
      c.fillStyle = '#151b1e';
      c.fillRect(0, 0, TW, TH);
      const scale = Math.min((TW - 20) / r.image.width, (TH - 68) / r.image.height);
      c.drawImage(r.image, (TW - r.image.width * scale) / 2, 34 + (TH - 68 - r.image.height * scale) / 2, r.image.width * scale, r.image.height * scale);
      c.fillStyle = '#e8efee';
      F(c, 16, 600);
      c.fillText('Shared image · not live', 10, 22);
      F(c, 16);
      c.fillText(r.label, 10, TH - 12, TW - 20);
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      surface.mesh = new THREE.Mesh(surface.geometry, new THREE.MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }));
      this.evidenceLayer.add(surface.mesh);
    }
    return erased;
  }
  // every number and name on these two comes from the feed
  liveBoard(sim) {
    if (!sim.stats.agents.length && sim.fun && sim.fun.mode !== 'off') {
      funBoard(this.board.c, sim.fun);
      this.board.t.needsUpdate = true;
      return;
    }
    const c = this.board.c,
      W = 1420,
      H = 800,
      all = sim.stats.agents,
      steps = all.reduce((n, a) => n + (a.tools || 0), 0),
      errs = all.reduce((n, a) => n + (a.errors || 0), 0),
      need = all.filter((a) => a.state === 'need').length,
      th = this.theme || 'hq';
    c.fillStyle = th === 'noc' ? '#080d11' : th === 'lab' ? '#0d171a' : '#0e1a1c';
    c.fillRect(0, 0, W, H);
    c.fillStyle = th === 'noc' ? '#101920' : th === 'lab' ? '#142328' : '#152528';
    c.fillRect(0, 0, W, 86);
    c.fillStyle = th === 'noc' && (need || errs) ? '#d98218' : '#22383c';
    c.fillRect(0, 86, W, 2);
    if (th === 'noc' && need) {
      c.strokeStyle = 'rgba(240,154,46,.55)';
      c.lineWidth = 6;
      c.strokeRect(3, 3, W - 6, H - 6);
      c.lineWidth = 1;
    }
    F(c, 34, 600);
    c.fillStyle = '#eef4f2';
    const own = this.brand && !/^noxdock( office)?$/i.test(this.brand) ? fit(c, this.brand, 170) : '',
      bx = 44 + (own ? (c.fillText(own, 44, 54), c.measureText(own).width) : logo(c, 'white', 44, 28, 32)) + 18;
    F(c, 24, 500);
    c.fillText(th === 'noc' ? 'NOC' : th === 'lab' ? 'R&D' : 'Board', bx, 53);
    mono(c, 19);
    c.fillStyle = '#89a5a2';
    const utc = new Date().toISOString().slice(11, 16);
    c.fillText(
      th === 'noc'
        ? `${all.length} active · ${need} waiting · ${steps} steps · ${errs} err`
        : `${all.length} active  ·  ${steps} steps  ·  ${errs} errors`,
      360,
      52,
    );
    c.fillStyle = '#dbe6e3';
    c.textAlign = 'right';
    c.fillText(th === 'noc' ? `LOCAL ${clockStr()}  ·  UTC ${utc}` : clockStr(), W - 44, 52);
    c.textAlign = 'left';
    [
      ['Needs you', (a) => a.state === 'need', '#e07b00'],
      ['Working', (a) => ['work', 'think', 'quiet'].includes(a.state), '#2fa37d'],
      ['Idle', (a) => ['idle', 'failed'].includes(a.state), '#8a78c9'],
    ].forEach(([t, f, col], i) => {
      const x = 44 + i * 450,
        l = all.filter(f),
        max = l.length > 7 ? 6 : 7;
      F(c, 22, 600);
      c.fillStyle = col;
      c.fillRect(x, 108, 420, 4);
      c.fillStyle = '#dbe6e3';
      c.fillText(l.length ? `${t} (${l.length})` : t, x, 146);
      l.slice(0, max).forEach((a, j) => {
        const y = 166 + j * 86;
        c.fillStyle = '#162629';
        c.beginPath();
        c.roundRect(x, y, 420, 74, 8);
        c.fill();
        c.fillStyle = col;
        c.fillRect(x, y + (a.parent ? 14 : 0), 4, a.parent ? 46 : 74);
        F(c, 20, 600);
        c.fillStyle = '#f0f5f3';
        c.fillText(fit(c, a.name, 260), x + 18, y + 30);
        if (a.model || a.tools) {
          mono(c, 13);
          c.fillStyle = '#7f9996';
          c.textAlign = 'right';
          c.fillText(fit(c, a.model || `${a.tools} steps`, 125), x + 404, y + 29);
          c.textAlign = 'left';
        }
        F(c, 16, 400);
        c.fillStyle = '#9fb5b1';
        c.fillText(fit(c, a.text, 384), x + 18, y + 56);
      });
      if (l.length > max) {
        F(c, 19, 500);
        c.fillStyle = '#9fb5b1';
        c.fillText(`and ${l.length - max} more`, x + 4, 166 + max * 86 + 34);
      }
    });
    // company-wide live event ticker along the bottom edge
    c.fillStyle = th === 'noc' ? '#0c151c' : '#122124';
    c.fillRect(0, H - 44, W, 44);
    c.fillStyle = '#22383c';
    c.fillRect(0, H - 44, W, 1);
    const evs = all
      .filter((a) => a.text)
      .slice(0, 5)
      .map((a) => `${a.name}: ${a.text}`)
      .join('   ·   ');
    mono(c, 15);
    c.fillStyle = '#89a9a8';
    c.fillText(fit(c, sim.replay ? `REPLAY, NOT LIVE  |  ${evs}` : evs ? `LIVE FEED  |  ${evs}` : 'LIVE FEED  |  Standing by for sessions', W - 88), 44, H - 17);
    this.board.t.needsUpdate = true;
  }
  liveMeet(sim) {
    const c = this.meet.c,
      W = 1280,
      H = 720,
      all = sim.stats.agents,
      off = sim.fun && sim.fun.mode !== 'off',
      sum = (k) => all.reduce((n, a) => n + a[k], 0);
    if (off && sim.fun.film) return; // the film draws itself, see update()
    if (off && (!all.length || (sim.fun.council.topic.flow && sim.fun.council.who.filter((a) => a.there).length > 1))) {
      funSlide(c, sim.fun);
      this.meet.t.needsUpdate = true;
      return;
    }
    const th = this.theme || 'hq',
      dark = th !== 'hq';
    c.fillStyle = th === 'noc' ? '#080e13' : th === 'lab' ? '#0e191c' : '#f7f7f4';
    c.fillRect(0, 0, W, H);
    c.fillStyle = th === 'noc' ? '#2c7fb8' : th === 'lab' ? '#2c9e8d' : '#12433e';
    c.fillRect(0, 0, 26, H);
    logo(c, dark ? 'white' : 'black', W - 284, 66, 42);
    F(c, 52, 600);
    c.fillStyle = dark ? '#eef4f6' : '#16211f';
    c.fillText(
      all.length ? (th === 'noc' ? 'Live NOC Overview' : th === 'lab' ? 'R&D Floor Status' : 'Everyone in the office') : 'Nobody is here yet',
      80,
      110,
    );
    if (!all.length) {
      this.meet.t.needsUpdate = true;
      return;
    }
    F(c, 25, 500);
    c.fillStyle = dark ? '#8ba5b0' : '#5c6a67';
    c.fillText(
      `${sum('tools')} steps taken, ${sum('errors')} failed, by ${all.filter((a) => !a.parent).length} sessions and ${all.filter((a) => a.parent).length} helpers`,
      82,
      156,
    );
    const by = {},
      near = nearest();
    near?.windows.slice(0, 2).forEach((w, i) => {
      const y = 566 + i * 62;
      F(c, 24, 500);
      c.fillStyle = dark ? '#8ba5b0' : '#5c6a67';
      c.fillText(`${w.name === 'Week' ? 'Weekly' : w.name === '5 hours' ? '5-hour' : 'Spend'} limit`, 82, y);
      c.fillStyle = dark ? '#1a2a32' : '#dfe4e1';
      c.fillRect(260, y - 17, 760, 18);
      c.fillStyle = w.used >= 90 ? '#e08a1d' : th === 'noc' ? '#45b2e6' : '#25a38e';
      c.fillRect(260, y - 17, 7.6 * w.used, 18);
      c.fillStyle = dark ? '#dce8ec' : '#2b3836';
      c.fillText(`${Math.round(w.used)}% used`, 1044, y);
    });
    for (const a of all) by[a.project || 'No folder'] = (by[a.project || 'No folder'] || 0) + a.tools;
    const rows = Object.entries(by)
        .sort((a, b) => b[1] - a[1])
        .slice(0, near ? 3 : 5),
      mx = Math.max(1, rows[0][1]);
    rows.forEach(([n, v], i) => {
      const y = 238 + i * 92;
      F(c, 28, 500);
      c.fillStyle = dark ? '#e4eff2' : '#2b3836';
      c.fillText(fit(c, n, 860), 82, y);
      c.fillText(String(v), 1090, y + 32);
      c.fillStyle = dark ? '#1a2a32' : '#dfe4e1';
      c.fillRect(82, y + 14, 980, 20);
      c.fillStyle = th === 'noc' ? '#38b5e6' : '#1b9986';
      c.fillRect(82, y + 14, (980 * v) / mx, 20);
    });
    this.meet.t.needsUpdate = true;
  }
  drawBoard(sim) {
    if (WALL[this.walls.board]) {
      WALL[this.walls.board](this.board.c, 1420, 800, this.theme || 'hq');
      this.board.t.needsUpdate = true;
      return;
    }
    this.liveBoard(sim);
  }
  drawMeet(sim) {
    if (WALL[this.walls.meet] && !sim.fun?.film) {
      WALL[this.walls.meet](this.meet.c, 1280, 720, this.theme || 'hq');
      this.meet.t.needsUpdate = true;
      return;
    }
    this.liveMeet(sim);
  }
  drawWhite(sim) {
    const items = (sim.stats?.agents || []).slice(0, 6).map((a) => ({ id: a.id, parent: a.parent, title: a.project || a.name, sub: a.text || a.state, state: a.state })),
      key = items.map((x) => `${x.id}:${x.title}:${x.sub}:${x.state}`).join('|');
    if (key === this.whiteKey) return;
    this.whiteKey = key;
    if (!items.length) {
      this.sketch(this.white.c);
      this.white.t.needsUpdate = true;
      return;
    }
    const c = this.white.c,
      r = rnd(key.length * 17 + 13);
    c.fillStyle = '#f2f2ef';
    c.fillRect(0, 0, 1170, 595);
    // subtle dry-erase ghost smudges for lived-in realism
    c.fillStyle = 'rgba(40,60,72,.035)';
    c.fillRect(62, 56, 360, 120);
    c.fillRect(680, 340, 320, 130);
    c.lineCap = 'round';
    const j = () => (r() - 0.5) * 2.4,
      line = (p, col, w = 3.5) => {
        c.strokeStyle = col;
        c.lineWidth = w;
        c.beginPath();
        p.forEach(([x, y], i) => (i ? c.lineTo(x + j(), y + j()) : c.moveTo(x, y)));
        c.stroke();
      },
      box = (x, y, w, h, col) =>
        line(
          [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
            [x, y - 2],
          ],
          col,
        );
    F(c, 30, 600);
    c.fillStyle = '#20282c';
    c.fillText('Active architecture & sessions', 58, 66);
    line([[56, 80], [490, 82]], '#1d4f9e', 3);
    const slots = [
        [64, 118],
        [436, 112],
        [808, 122],
        [68, 348],
        [442, 342],
        [812, 352],
      ],
      pos = new Map();
    items.forEach((it, i) => {
      const [x, y] = slots[i];
      pos.set(it.id, [x + 150, y + 72]);
      const col = it.state === 'need' ? '#b85a14' : it.parent ? '#1d4f9e' : '#22282c';
      box(x, y, 306, 146, col);
      F(c, 22, 600);
      c.fillStyle = col;
      c.fillText(fit(c, it.title, 272), x + 18, y + 40);
      line([[x + 18, y + 52], [x + 250, y + 53]], 'rgba(34,40,44,.22)', 2);
      F(c, 18, 400);
      c.fillStyle = '#334044';
      c.fillText(fit(c, it.sub, 272), x + 18, y + 88);
      mono(c, 15);
      c.fillStyle = it.state === 'need' ? '#b85a14' : '#1b7248';
      c.fillText(`• ${it.state}`, x + 18, y + 122);
    });
    // hand-drawn dependency arrows (helper -> parent, or sequential pipeline flow)
    let drew = false;
    items.forEach((it, i) => {
      const to = it.parent && pos.get(it.parent);
      if (to) {
        const from = pos.get(it.id);
        line([from, to], '#b8372c', 3.5);
        drew = true;
      }
    });
    if (!drew && items.length > 1) {
      for (let i = 0; i < Math.min(2, items.length - 1); i++) {
        const a = slots[i],
          b = slots[i + 1];
        line([[a[0] + 308, a[1] + 72], [b[0] - 8, b[1] + 72]], '#b8372c', 3.2);
      }
      if (items.length > 3) line([[slots[1][0] + 150, slots[1][1] + 148], [slots[4][0] + 150, slots[4][1] - 8]], '#1c7a4a', 3.2);
    }
    this.white.t.needsUpdate = true;
  }
  sketch(c) {
    c.fillStyle = '#f1f1ee';
    c.fillRect(0, 0, 1170, 595);
    c.lineCap = 'round';
    const j = () => (R() - 0.5) * 3,
      line = (p, col, w = 4) => {
        c.strokeStyle = col;
        c.lineWidth = w;
        c.beginPath();
        p.forEach(([x, y], i) => (i ? c.lineTo(x + j(), y + j()) : c.moveTo(x, y)));
        c.stroke();
      },
      box = (x, y, w, h, col) =>
        line(
          [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
            [x, y - 2],
          ],
          col,
        ),
      note = (x, y, n, col) => {
        for (let i = 0; i < n; i++) {
          const p = [];
          for (let k = 0; k < 14; k++) p.push([x + k * 9, y + i * 26 + Math.sin(k * 2.1 + i) * 5]);
          line(p.slice(0, 8 + R() * 6), col, 3);
        }
      };
    box(80, 90, 210, 110, '#22282c');
    box(430, 70, 230, 120, '#22282c');
    box(430, 330, 230, 120, '#22282c');
    box(820, 200, 240, 130, '#1d4f9e');
    note(105, 125, 3, '#22282c');
    note(460, 105, 3, '#22282c');
    note(460, 365, 3, '#22282c');
    note(850, 240, 3, '#1d4f9e');
    for (const p of [
      [
        [292, 145],
        [425, 132],
      ],
      [
        [545, 192],
        [545, 326],
      ],
      [
        [662, 130],
        [815, 240],
      ],
      [
        [662, 390],
        [815, 300],
      ],
    ])
      line(p, '#b8372c', 4);
    c.fillStyle = 'rgba(60,70,80,.05)';
    c.fillRect(150, 420, 220, 90);
    note(110, 430, 4, '#1c7a4a');
  }
  /** Your own pictures on the wall. list: one address or null for each frame. */
  hang(list) {
    this.prints.forEach((p, i) => {
      const u = list[i] || null;
      if (p.own === u) return;
      p.own = u;
      if (!u) {
        this.art(p.c, i);
        p.t.needsUpdate = true;
        return;
      }
      const im = new Image();
      im.onload = () => {
        if (p.own !== u) return;
        p.c.drawImage(im, 0, 0, 520, 720);
        p.t.needsUpdate = true;
      };
      im.src = u;
    });
  }
  art(c, i) {
    c.fillStyle = '#ece8df';
    c.fillRect(0, 0, 520, 720);
    // Noxdock: three prints with the real logo
    if (i === 0) {
      c.fillStyle = '#7380b6';
      c.fillRect(0, 0, 520, 720);
      logo(c, 'nwhite', 260, 210, 300, true);
    } else if (i === 1) logo(c, 'n', 260, 170, 380, true);
    else {
      c.fillStyle = '#14181c';
      c.fillRect(0, 0, 520, 720);
      logo(c, 'white', 260, 322, 76, true);
    }
    const im = c.getImageData(0, 0, 520, 720);
    for (let k = 0; k < im.data.length; k += 4) {
      const n = (R() - 0.5) * 12;
      im.data[k] += n;
      im.data[k + 1] += n;
      im.data[k + 2] += n;
    }
    c.putImageData(im, 0, 0);
  }
  /** Redraws every workstation display, wall board and meeting screen right away (e.g. after switching floor style). */
  redrawAll(sim) {
    if (shown() === 3) return;
    this.sim = sim;
    this.tiles.forEach((_, i) => this.tile(i));
    this.map.needsUpdate = true;
    this.drawBoard(sim);
    this.drawMeet(sim);
  }
  update(dt, sim) {
    this.gear = sim.gear;
    if (this.sim !== sim) {
      this.sim = sim;
      this.tiles.forEach((_, i) => this.tile(i));
      this.map.needsUpdate = true;
    }
    if (this.live !== sim) {
      this.live = sim;
      this.tiles.forEach((_, i) => this.tile(i));
      this.map.needsUpdate = true;
      for (const s of sim.seats)
        if (s.laptop) {
          const m = s.laptop.userData.screen.material,
            q = (this.lap ??= {});
          q.c ??= document.createElement('canvas');
          q.c.width = TW;
          q.c.height = TH;
          q.x ??= q.c.getContext('2d');
          q.t ??= new THREE.CanvasTexture(q.c);
          q.t.colorSpace = THREE.SRGBColorSpace;
          m.emissiveMap = q.t;
        }
      if (this.lap) {
        koodh(this.lap.x, 0, TW, TH) || code(this.lap.x, 3, 5); // and on the laptop of who sits elsewhere
        this.lap.t.needsUpdate = true;
      }
    }
    this.t += dt;
    this.acc = (this.acc || 0) + dt;
    const show = sim.fun?.film;
    if (show && (this.reel = (this.reel || 0) + dt) > 0.1 && sim.fun.seen(2.7, -10.9, 14)) {
      this.reel = 0;
      film(this.meet.c, show.t, show.T);
      this.meet.t.needsUpdate = true;
    }
    if (this.acc < 0.11) return;
    this.acc = 0;
    this.n++;
    const many = shown() === 2 ? this.tiles.length : this.base;
    this.tile(this.n % many);
    this.tile((this.n + 7) % many);
    // a game or a video near the camera moves properly
    const near = sim.fun && this.tiles.findIndex(([d, m]) => !m && sim.at(d).who?.pc && sim.fun.seen(sim.at(d).x, sim.at(d).z, 3.6));
    if (near >= 0) this.tile(near), (this.map.needsUpdate = true);
    let fresh = false; // somebody signs in: that screen has to move
    this.tiles.forEach(([d], i) => {
      const a = sim.at(d).who;
      if (a && a.home === sim.at(d) && typeof a.login === 'number') this.tile(i), (fresh = true);
    });
    if (fresh || this.n % 5 === 0) this.map.needsUpdate = true;
    if (this.n % 24 === 1) this.drawBoard(sim);
    if (this.n % 42 === 2) this.drawMeet(sim);
    if (this.n % 45 === 3) this.drawWhite(sim);
    const d = new Date(),
      sec = d.getSeconds(),
      m = d.getMinutes() + sec / 60,
      turn = (k) => -k * 2 * Math.PI;
    for (const o of this.hands) {
      o.h.rotation.z = turn(((d.getHours() % 12) + m / 60) / 12);
      o.m.rotation.z = turn(m / 60);
      o.s.rotation.z = turn(sec / 60);
    }
  }
}
