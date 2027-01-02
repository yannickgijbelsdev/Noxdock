// What the screens show off duty: the evening's results on the board and an original little film in the meeting room.
import { TUNES } from './sound.js';
const F = (c, s, w = 500) => {
  c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`;
};
export function funBoard(c, f, W = 1420, H = 800) {
  c.fillStyle = '#14202b';
  c.fillRect(0, 0, W, H);
  F(c, 38, 600);
  c.fillStyle = '#f7efe0';
  c.textAlign = 'left';
  c.fillText('Off duty', 44, 66);
  F(c, 22, 500);
  c.fillStyle = '#a9b7bd';
  c.fillText('No session is running', 210, 64);
  const col = (x, w, t, k) => {
    c.fillStyle = k;
    c.fillRect(x, 100, w, 5);
    F(c, 22, 600);
    c.fillStyle = '#f7efe0';
    c.fillText(t, x, 140);
  };
  const row = (x, y, w, a, b, strong) => {
    c.fillStyle = strong ? '#294050' : '#1c2d3a';
    c.beginPath();
    c.roundRect(x, y, w, 58, 10);
    c.fill();
    F(c, 21, 600);
    c.fillStyle = '#f0f5f3';
    c.textAlign = 'left';
    c.fillText(a, x + 18, y + 37);
    c.textAlign = 'right';
    F(c, 21, 500);
    c.fillStyle = '#f0c27a';
    c.fillText(b, x + w - 18, y + 37);
    c.textAlign = 'left';
  };
  const t = f.tennis;
  col(44, 420, 'Table tennis', '#46c3a6');
  if (t.full) {
    c.fillStyle = '#1c2d3a';
    c.beginPath();
    c.roundRect(44, 162, 420, 150, 12);
    c.fill();
    c.textAlign = 'center';
    F(c, 72, 600);
    c.fillStyle = '#f7efe0';
    c.fillText(`${t.score[0]} : ${t.score[1]}`, 254, 250);
    F(c, 21, 500);
    c.fillStyle = '#a9b7bd';
    c.fillText(`${t.names[0]} and ${t.names[1]}`, 254, 290);
    c.textAlign = 'left';
  }
  const L = Object.entries(f.league).sort((a, b) => b[1].won - a[1].won || a[1].lost - b[1].lost);
  L.slice(0, 6).forEach(([n, r], i) => row(44, 332 + i * 68, 420, n, `${r.won} won, ${r.lost} lost`, i === 0));
  if (!L.length) {
    F(c, 20, 400);
    c.fillStyle = '#a9b7bd';
    c.fillText('The first match is on.', 48, 352);
  }
  col(500, 380, 'Bean Drop', '#f0a63a');
  f.best.slice(0, 6).forEach((x, i) => row(500, 162 + i * 68, 380, x.n, String(x.s), i === 0));
  if (!f.best.length) {
    F(c, 20, 400);
    c.fillStyle = '#a9b7bd';
    c.fillText('No scores yet.', 504, 190);
  }
  col(916, 460, f.album ? 'Photo of the evening' : 'On the record player', '#e2673a');
  if (f.album) c.drawImage(f.album, 916, 162, 460, 330);
  const y = f.album ? 530 : 162;
  c.fillStyle = '#1c2d3a';
  c.beginPath();
  c.roundRect(916, y, 460, 92, 10);
  c.fill();
  F(c, 24, 600);
  c.fillStyle = '#f7efe0';
  c.fillText(f.tune ? TUNES[f.tune].name : 'Nothing', 940, y + 42);
  F(c, 18, 400);
  c.fillStyle = '#a9b7bd';
  c.fillText(f.tune ? 'Now playing' : 'The record player is off', 940, y + 70);
}
// ---- the film: a tray robot goes out at night to fetch a star, in three scenes of about half a minute
const hills = (c, W, y, h, step, off, col) => {
  c.fillStyle = col;
  c.beginPath();
  c.moveTo(0, 720);
  for (let x = 0; x <= W; x += 32)
    c.lineTo(x, y - (Math.sin((x + off) / step) * 0.6 + Math.sin((x + off) / (step * 0.43) + 2) * 0.4) * h);
  c.lineTo(W, 720);
  c.fill();
};
const star = (c, x, y, r, a = 0) => {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const q = i % 2 ? r * 0.46 : r,
      k = (i * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(Math.cos(k) * q, Math.sin(k) * q);
  }
  c.fill();
  c.restore();
};
const hero = (c, x, y, s, t, look = 0, glow = false) => {
  c.save();
  c.translate(x, y - Math.abs(Math.sin(t * 5)) * 3 * s);
  c.scale(s, s);
  c.fillStyle = '#1b2430';
  c.fillRect(-34, -10, 68, 10);
  c.fillStyle = '#efe7d6';
  c.beginPath();
  c.roundRect(-40, -72, 80, 64, [22, 22, 12, 12]);
  c.fill();
  c.fillStyle = '#d9602f';
  c.fillRect(-40, -22, 80, 6);
  c.fillStyle = '#081013';
  c.beginPath();
  c.roundRect(-29, -58, 58, 26, 11);
  c.fill();
  c.fillStyle = '#7ff0dc';
  const b = Math.sin(t * 1.3) > 0.97 ? 1 : 6;
  c.fillRect(-15 + look * 5, -51 + (6 - b), 7, b * 2);
  c.fillRect(8 + look * 5, -51 + (6 - b), 7, b * 2);
  c.fillStyle = '#1b2430';
  c.fillRect(-4, -96, 8, 26);
  c.fillStyle = '#8d5a35';
  c.fillRect(-42, -103, 84, 8);
  if (glow) {
    c.fillStyle = '#ffd879';
    c.shadowColor = '#ffd879';
    c.shadowBlur = 30;
    star(c, 0, -124, 20, Math.sin(t) * 0.2);
  }
  c.restore();
};
export function film(c, t, T, W = 1280, H = 720) {
  const g = c.createLinearGradient(0, 0, 0, H),
    s = Math.min(2, Math.floor((t / T) * 3)),
    u = (t / T) * 3 - s,
    sky = [
      ['#0c1430', '#3a3563'],
      ['#101c3a', '#51406b'],
      ['#25406b', '#f0a878'],
    ][s];
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.fillStyle = s === 2 ? 'rgba(255,240,210,.35)' : '#e9e6ff';
  for (let i = 0; i < 70; i++) {
    const x = (i * 193.7) % W,
      y = (i * 91.3) % 420,
      k = 1 + (Math.sin(t * 2 + i) + 1) * 0.8;
    c.fillRect(x, y, k, k);
  }
  if (s === 0) {
    // over the hills
    c.fillStyle = '#f4ecd0';
    c.beginPath();
    c.arc(1010, 150, 54, 0, 7);
    c.fill();
    hills(c, W, 430, 70, 230, t * 14, '#2a2c56');
    hills(c, W, 520, 60, 170, t * 34, '#1f2347');
    hills(c, W, 610, 26, 210, t * 90, '#141833');
    hero(c, 420 + u * 160, 640, 1.5, t, 1);
    c.fillStyle = '#ffd879';
    star(c, 1120 - u * 260, 150 + u * 170 + Math.sin(t * 2) * 12, 18, t);
  } else if (s === 1) {
    // among the towers, with rain
    for (let i = 0; i < 16; i++) {
      const x = ((i * 113 - t * 26) % (W + 160)) + ((i * 113 - t * 26) % (W + 160) < -120 ? W + 160 : 0),
        h = 190 + ((i * 71) % 260);
      c.fillStyle = i % 2 ? '#1a1f42' : '#22264f';
      c.fillRect(x - 60, 640 - h, 96, h);
      c.fillStyle = '#e8b45d';
      for (let k = 0; k < 12; k++)
        if ((i * 7 + k * 5) % 4 === 0) c.fillRect(x - 48 + (k % 3) * 28, 660 - h + Math.floor(k / 3) * 44, 12, 18);
    }
    c.fillStyle = '#0f1430';
    c.fillRect(0, 634, W, 86);
    c.strokeStyle = 'rgba(190,210,255,.28)';
    c.lineWidth = 2;
    c.beginPath();
    for (let i = 0; i < 90; i++) {
      const x = (i * 71.3 + t * 60) % W,
        y = (i * 53.9 + t * 620) % 650;
      c.moveTo(x, y);
      c.lineTo(x - 5, y + 22);
    }
    c.stroke();
    const j = Math.max(0, Math.sin(Math.min(1, Math.max(0, (u - 0.55) / 0.25)) * Math.PI));
    c.fillStyle = '#ffd879';
    if (u < 0.68) star(c, 860, 330 + Math.sin(t * 2) * 10, 24, t);
    hero(c, 340 + Math.min(u, 0.68) * 760, 655 - j * 190, 1.6, t, u > 0.68 ? 0 : 1, u >= 0.68);
  } else {
    // home by the sea at sunrise
    c.fillStyle = '#ffe2a8';
    c.beginPath();
    c.arc(640, 560 - u * 130, 90, 0, 7);
    c.fill();
    c.fillStyle = '#2d5f7a';
    c.fillRect(0, 520, W, 200);
    c.fillStyle = 'rgba(255,214,150,.5)';
    for (let i = 0; i < 16; i++) c.fillRect(640 - 70 - i * 9 + Math.sin(t * 2 + i) * 14, 530 + i * 11, 140 + i * 18, 3);
    c.fillStyle = '#1c3044';
    c.beginPath();
    c.moveTo(0, 720);
    c.lineTo(0, 610);
    c.quadraticCurveTo(330, 580, 620, 720);
    c.fill();
    hero(c, 230, 640, 1.7, t * 0.4, 1, true);
    if (u > 0.62) {
      c.globalAlpha = Math.min(1, (u - 0.62) * 6);
      F(c, 74, 600);
      c.fillStyle = '#fff6e2';
      c.textAlign = 'center';
      c.fillText('The End', 800, 330);
      c.textAlign = 'left';
      c.globalAlpha = 1;
    }
  }
  if (t < 4.5) {
    c.globalAlpha = Math.min(1, (4.5 - t) * 1.2);
    c.fillStyle = '#0a0f24';
    c.fillRect(0, 0, W, H);
    F(c, 78, 600);
    c.fillStyle = '#f4ecd0';
    c.textAlign = 'center';
    c.fillText('A Star for the Tray', W / 2, 350);
    F(c, 26, 500);
    c.fillText('A short film', W / 2, 404);
    c.textAlign = 'left';
    c.globalAlpha = 1;
  }
  const e = (u % 1) * (T / 3),
    k = s < 2 ? Math.max(0, 1 - (T / 3 - e) / 0.5) : 0;
  if (k > 0) {
    c.fillStyle = `rgba(6,9,20,${k})`;
    c.fillRect(0, 0, W, H);
  }
}
/** The meeting display between films. */
export function funSlide(c, f, W = 1280, H = 720) {
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#16353d');
  g.addColorStop(1, '#2a5a57');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,.05)';
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.arc(1060, 620, 130 + i * 95, 0, 7);
    c.fill();
  }
  const g2 = f.council;
  if (g2.who.filter((a) => a.there).length > 1) {
    // what the people around the table talk about, and how they vote
    F(c, 30, 500);
    c.fillStyle = '#b9d3cc';
    c.fillText(g2.topic.flow ? 'Flow' : 'Off duty', 84, 110);
    F(c, 74, 600);
    c.fillStyle = '#f4ecd9';
    c.fillText(g2.topic.t, 82, 196);
    if (g2.topic.flow) {
      // Noxdock: the steps of the flow
      g2.topic.o.forEach((o, i) => {
        const y = 262 + i * 82;
        c.fillStyle = 'rgba(255,255,255,.12)';
        c.beginPath();
        c.roundRect(84, y, 760, 62, 18);
        c.fill();
        c.fillStyle = '#f0b25a';
        F(c, 32, 600);
        c.fillText(String(i + 1), 112, y + 42);
        c.fillStyle = '#f4ecd9';
        F(c, 32, 500);
        c.fillText(o, 160, y + 42);
      });
      return;
    }
    const most = Math.max(1, ...g2.votes);
    g2.topic.o.forEach((o, i) => {
      const y = 300 + i * 118;
      F(c, 36, 500);
      c.fillStyle = '#f4ecd9';
      c.fillText(o, 84, y);
      c.fillStyle = 'rgba(255,255,255,.13)';
      c.beginPath();
      c.roundRect(84, y + 20, 760, 26, 13);
      c.fill();
      if (g2.votes[i]) {
        c.fillStyle = '#f0b25a';
        c.beginPath();
        c.roundRect(84, y + 20, (760 * g2.votes[i]) / most, 26, 13);
        c.fill();
      }
      c.fillStyle = '#b9d3cc';
      c.fillText(String(g2.votes[i]), 874, y + 45);
    });
    return;
  }
  c.fillStyle = '#f4ecd9';
  F(c, 150, 600);
  c.fillText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 84, 330);
  F(c, 40, 500);
  c.fillStyle = '#b9d3cc';
  c.fillText('Nobody is working right now', 92, 410);
}

// ---- free time at a desk: one 512 by 304 picture for each thing they do. All of it is made up here.
const TW = 512,
  TH = 304;
const PIECES = { w: ['#f4efe2', '#4a4036'], b: ['#2b2f36', '#cfd4d6'] };
export function funDesk(c, pc, t, second, f) {
  const k = pc.n;
  if (second) {
    // the other monitor: what the record player plays
    const g = c.createLinearGradient(0, 0, TW, TH);
    g.addColorStop(0, '#243b53');
    g.addColorStop(1, '#6d4a63');
    c.fillStyle = g;
    c.fillRect(0, 0, TW, TH);
    c.fillStyle = 'rgba(255,255,255,.12)';
    c.beginPath();
    c.roundRect(36, 92, 120, 120, 14);
    c.fill();
    c.fillStyle = '#f0b25a';
    c.beginPath();
    c.arc(96, 152, 38, 0, 7);
    c.fill();
    F(c, 27, 600);
    c.fillStyle = '#fff';
    c.fillText(f.tune ? TUNES[f.tune].name : 'Nothing playing', 184, 146);
    c.fillStyle = 'rgba(255,255,255,.25)';
    c.fillRect(184, 176, 270, 5);
    c.fillStyle = '#fff';
    if (f.tune) c.fillRect(184, 176, 270 * ((t / 180) % 1), 5);
    return;
  }
  if (pc.what === 'video') {
    c.save();
    c.scale(TW / 1280, TH / 720);
    film(c, 6 + ((t + (k % 60)) % 86), 98);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,.45)';
    c.fillRect(0, TH - 14, TW, 14);
    c.fillStyle = '#e5533d';
    c.fillRect(0, TH - 5, TW * (((t + (k % 60)) % 86) / 98), 5);
  } else if (pc.what === 'game') {
    // a little runner over hills
    const v = t * 95 + k * 50,
      gy = (x) => 226 - 22 * Math.sin(x * 0.011) - 12 * Math.sin(x * 0.027 + 1);
    const g = c.createLinearGradient(0, 0, 0, TH);
    g.addColorStop(0, '#8fd0e8');
    g.addColorStop(1, '#f7ecc8');
    c.fillStyle = g;
    c.fillRect(0, 0, TW, TH);
    c.fillStyle = '#a9c9a0';
    c.beginPath();
    c.moveTo(0, TH);
    for (let x = 0; x <= TW; x += 16) c.lineTo(x, 180 - 34 * Math.sin((x + v * 0.3) * 0.012));
    c.lineTo(TW, TH);
    c.fill();
    c.fillStyle = '#4e8a5a';
    c.beginPath();
    c.moveTo(0, TH);
    for (let x = 0; x <= TW; x += 8) c.lineTo(x, gy(x + v));
    c.lineTo(TW, TH);
    c.fill();
    let hop = 0;
    for (let i = Math.floor(v / 210) - 1; i < v / 210 + 4; i++) {
      const x = i * 210 + ((i * 37) % 60) - v;
      if (x > TW + 20) break;
      c.fillStyle = '#7b4a35';
      c.fillRect(x - 10, gy(x + v) - 22, 20, 24);
      hop = Math.max(hop, 1 - ((x - 130) / 70) ** 2);
      if (x > 105) {
        c.fillStyle = '#f2b431';
        c.beginPath();
        c.arc(x + 90, gy(x + 90 + v) - 46, 8, 0, 7);
        c.fill();
      }
    }
    const y = gy(130 + v) - 58 * Math.max(0, hop);
    c.fillStyle = '#d9502f';
    c.beginPath();
    c.roundRect(116, y - 34, 28, 30, 8);
    c.fill();
    c.fillStyle = '#fff';
    c.fillRect(132, y - 27, 7, 8);
    F(c, 22, 600);
    c.fillStyle = '#21414b';
    c.fillText(String(Math.floor(t * 3) * 10), 18, 34);
  } else if (pc.what === 'chess') {
    c.fillStyle = '#26302f';
    c.fillRect(0, 0, TW, TH);
    const s = 33,
      ox = 20,
      oy = 20,
      n = Math.floor(t / 9);
    for (let i = 0; i < 64; i++) {
      c.fillStyle = (i + (i >> 3)) % 2 ? '#6f8f7d' : '#e6e0cc';
      c.fillRect(ox + (i % 8) * s, oy + (i >> 3) * s, s, s);
    }
    const put = (x, y, w, big) => {
      const [a, b] = PIECES[w];
      c.fillStyle = a;
      c.strokeStyle = b;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(ox + (x + 0.5) * s, oy + (y + 0.36) * s, big ? 7.5 : 5.5, 0, 7);
      c.roundRect(ox + (x + 0.24) * s, oy + (y + 0.56) * s, s * 0.52, s * 0.26, 4);
      c.fill();
      c.stroke();
    };
    for (let i = 0; i < 8; i++) {
      const q = (r) => ((i * 7 + k + r) % 8) / 8;
      put(i, 1 + (n > q(0) * 14 ? 1 + ((i + k) % 2) : 0), 'b');
      put(i, 6 - (n > q(3) * 14 ? 1 + ((i + k + 1) % 2) : 0), 'w');
      if (i % 7 && (i + k) % 5) put(i, 0, 'b', true), put(i, 7, 'w', true);
    }
    F(c, 20, 600);
    c.fillStyle = '#eef4f2';
    c.fillText('Your move', 312, 60);
    F(c, 17, 500);
    c.fillStyle = '#a9bab5';
    c.fillText(`Move ${n + 4}`, 312, 92);
    c.fillText(`${Math.max(0, 9 - Math.floor(t / 60))}:${String(59 - (Math.floor(t) % 60)).padStart(2, '0')} left`, 312, 118);
  } else if (pc.what === 'draw') {
    // a landscape that grows stroke by stroke
    c.fillStyle = '#3a3d42';
    c.fillRect(0, 0, TW, TH);
    c.fillStyle = '#f8f4ea';
    c.fillRect(54, 14, 442, 276);
    ['#d9502f', '#f0b25a', '#4e8a5a', '#3c7fa8', '#6d4a63', '#26302f'].forEach((q, i) => {
      c.fillStyle = q;
      c.beginPath();
      c.arc(27, 38 + i * 34, 11, 0, 7);
      c.fill();
    });
    c.save();
    c.beginPath();
    c.rect(54, 14, 442, 276);
    c.clip();
    c.lineCap = 'round';
    const N = Math.min(150, 20 + t * 1.6);
    for (let i = 0; i < N; i++) {
      const r = (q) => (Math.abs(Math.sin(i * 12.9 + q * 78.2 + k)) * 437.5) % 1,
        z = i / 150,
        [col, y, w] = z < 0.3 ? ['#9cc7d8', 40 + r(1) * 90, 20] : z < 0.55 ? ['#7f9fb0', 140 + r(1) * 34, 15] : z < 0.8 ? ['#5d9468', 186 + r(1) * 74, 14] : ['#d9774a', 200 + r(1) * 60, 6];
      c.strokeStyle = col;
      c.globalAlpha = 0.72;
      c.lineWidth = w * (0.6 + r(2) * 0.6);
      const x = 60 + r(3) * 400;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 30, y - 10 + r(4) * 16, x + 40 + r(5) * 60, y);
      c.stroke();
    }
    c.restore();
    c.globalAlpha = 1;
  } else {
    // a trip: a map with a route, and three places
    c.fillStyle = '#eef2f0';
    c.fillRect(0, 0, TW, TH);
    c.fillStyle = '#b9dbe6';
    c.fillRect(0, 0, 310, TH);
    c.fillStyle = '#dfe7cf';
    c.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * 6.283,
        r = 118 + 22 * Math.sin(a * 3 + k) + 10 * Math.sin(a * 5);
      c.lineTo(155 + Math.cos(a) * r, 152 + Math.sin(a) * r * 0.86);
    }
    c.fill();
    const P = [[88, 210], [130, 140], [196, 166], [218, 88]];
    c.strokeStyle = '#d9502f';
    c.lineWidth = 4;
    c.setLineDash([9, 7]);
    c.beginPath();
    P.slice(0, 2 + (Math.floor(t / 14) % 3)).forEach((p) => c.lineTo(...p));
    c.stroke();
    c.setLineDash([]);
    P.forEach((p) => {
      c.fillStyle = '#26302f';
      c.beginPath();
      c.arc(...p, 6, 0, 7);
      c.fill();
    });
    ['Harbour walk', 'Old town', 'Lighthouse'].forEach((n, i) => {
      const y = 18 + i * 92;
      c.fillStyle = '#fff';
      c.beginPath();
      c.roundRect(324, y, 174, 82, 9);
      c.fill();
      c.fillStyle = ['#8fb7c9', '#d8a77a', '#9db98c'][i];
      c.fillRect(324, y, 174, 44);
      F(c, 16, 600);
      c.fillStyle = '#26302f';
      c.fillText(n, 334, y + 66);
    });
  }
}
