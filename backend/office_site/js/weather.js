// Noxdock: the big screen next to the robots shows the weather of your own town (noxdock.js gets it from Noxdock).
const F = (c, s, w = 500) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
const WORD = { clear: 'Clear', partly: 'Partly cloudy', cloudy: 'Cloudy', rain: 'Rain', storm: 'Thunderstorm', snow: 'Snow', sleet: 'Sleet', fog: 'Fog' };
const SKY = { clear: ['#2f7fc4', '#8fc3e8'], partly: ['#3f7fb5', '#9dbfd6'], cloudy: ['#566b7c', '#93a4b0'], rain: ['#33475a', '#6b8296'], storm: ['#262d40', '#5b5f7c'], snow: ['#5f7f9b', '#b4c9d8'], sleet: ['#4a6074', '#8fa3b3'], fog: ['#6b7780', '#a9b2b6'] },
  NIGHT = ['#0d1730', '#2c3d63'];
const WORST = ['storm', 'snow', 'sleet', 'rain', 'fog', 'cloudy', 'partly', 'clear'];
const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const MINUTES = (ms) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();
/** Is it dark then? The sun of today is close enough for the days after. */
function dark(ms) {
  const s = window.noxdock?.sun();
  if (!s) return false;
  if (s.polar) return s.polar === 'night';
  const t = MINUTES(ms);
  return t < MINUTES(s.rise) || t > MINUTES(s.set);
}
const fit = (c, s, w) => {
  if (c.measureText(s).width <= w) return s;
  while (s && c.measureText(`${s}…`).width > w) s = s.slice(0, -1);
  return `${s}…`;
};
function cloud(c, x, y, r, col) {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x - r * 0.52, y + r * 0.12, r * 0.38, 0, 7);
  c.arc(x - r * 0.08, y - r * 0.16, r * 0.52, 0, 7);
  c.arc(x + r * 0.5, y + r * 0.06, r * 0.42, 0, 7);
  c.roundRect(x - r * 0.9, y + r * 0.06, r * 1.82, r * 0.44, r * 0.22);
  c.fill('nonzero');
}
/** One kind of weather as a picture, r is half its size. */
function icon(c, kind, x, y, r, night) {
  c.save();
  c.lineCap = 'round';
  const sun = (sx, sy, k) => {
    if (night) {
      c.fillStyle = '#f3ecd2';
      c.beginPath();
      c.arc(sx, sy, k, 0.35, Math.PI + 1.22);
      c.quadraticCurveTo(sx + k * 0.1, sy + k * 0.35, sx + k * Math.cos(0.35), sy + k * Math.sin(0.35));
      c.fill();
      return;
    }
    c.fillStyle = c.strokeStyle = '#ffd35c';
    c.beginPath();
    c.arc(sx, sy, k * 0.62, 0, 7);
    c.fill();
    c.lineWidth = k * 0.13;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      c.beginPath();
      c.moveTo(sx + Math.cos(a) * k * 0.84, sy + Math.sin(a) * k * 0.84);
      c.lineTo(sx + Math.cos(a) * k * 1.08, sy + Math.sin(a) * k * 1.08);
      c.stroke();
    }
  };
  const wet = ['rain', 'storm', 'snow', 'sleet'].includes(kind);
  if (kind === 'clear') sun(x, y, r * 0.8);
  else if (kind === 'fog') {
    c.strokeStyle = '#eef3f5';
    c.lineWidth = r * 0.15;
    [[-0.7, 0.45], [-0.45, 0.8], [-0.8, 0.5], [-0.5, 0.7]].forEach(([a, b], i) => {
      c.beginPath();
      c.moveTo(x + a * r, y + (i - 1.5) * r * 0.36);
      c.lineTo(x + b * r, y + (i - 1.5) * r * 0.36);
      c.stroke();
    });
  } else {
    if (kind === 'partly') sun(x + r * 0.34, y - r * 0.34, r * 0.56);
    if (kind === 'cloudy') cloud(c, x + r * 0.26, y - r * 0.24, r * 0.72, '#c3ced6');
    cloud(c, x - (wet ? 0 : r * 0.06), y + (wet ? -r * 0.18 : r * 0.14), r * 0.94, wet ? '#e3e9ee' : '#f7fafb');
  }
  const spots = [-0.5, 0, 0.5];
  if (wet)
    spots.forEach((q, i) => {
      const px = x + q * r,
        py = y + r * (0.56 + (i % 2) * 0.1);
      if (kind === 'snow' || (kind === 'sleet' && i === 1)) {
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(px, py + r * 0.08, r * 0.105, 0, 7);
        c.fill();
      } else if (kind === 'storm' && i === 1) {
        c.fillStyle = '#ffd35c';
        c.beginPath();
        [[0.1, -0.28], [-0.2, 0.14], [-0.01, 0.14], [-0.1, 0.5], [0.22, 0.02], [0.03, 0.02]].forEach(([a, b], n) => c[n ? 'lineTo' : 'moveTo'](px + a * r, py + b * r));
        c.fill();
      } else {
        c.strokeStyle = '#8fd0ff';
        c.lineWidth = r * 0.11;
        c.beginPath();
        c.moveTo(px + r * 0.06, py - r * 0.1);
        c.lineTo(px - r * 0.06, py + r * 0.2);
        c.stroke();
      }
    });
  c.restore();
}
/** The days after today: lowest and highest temperature, and the weather between 8 and 20 o'clock. */
function days(hours, now) {
  const by = new Map(),
    today = new Date(now).toDateString();
  for (const [t, temp, kind, mm] of hours) {
    const d = new Date(t * 1000),
      k = d.toDateString();
    if (k === today) continue;
    if (!by.has(k)) by.set(k, { d, n: 0, lo: 99, hi: -99, mm: 0, kinds: {} });
    const o = by.get(k);
    o.n++;
    o.lo = Math.min(o.lo, temp);
    o.hi = Math.max(o.hi, temp);
    o.mm += mm;
    if (d.getHours() >= 8 && d.getHours() < 20) o.kinds[kind] = (o.kinds[kind] || 0) + 1;
  }
  return [...by.values()].filter((o) => o.n >= 20).slice(0, 4).map((o) => {
    const wet = WORST.slice(0, 4).find((k) => o.kinds[k] >= 3); // rain for three hours is what you want to know
    return { ...o, kind: wet || Object.keys(o.kinds).sort((a, b) => o.kinds[b] - o.kinds[a])[0] || 'cloudy' };
  });
}
/** Draws the screen. size: 1200 by 690. */
export function drawWeather(c) {
  const W = 1200,
    H = 690,
    now = Date.now(),
    { name, known } = window.noxdock?.town() || { name: '', known: true },
    w = window.noxdock?.weather(),
    night = dark(now),
    [top, low] = !w ? ['#1b2a35', '#34495a'] : night ? NIGHT : SKY[w.kind] || SKY.cloudy,
    g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, low);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#ffffff';
  if (!w) {
    icon(c, 'partly', W / 2, 235, 105, night);
    c.textAlign = 'center';
    F(c, 50, 600);
    c.fillText(fit(c, name || (known ? 'Where do you work?' : 'Weather'), W - 120), W / 2, 445);
    F(c, 30, 500);
    c.fillStyle = 'rgba(255,255,255,.85)';
    if (known) c.fillText(name ? 'The weather isn’t known right now' : 'Click here to choose your location', W / 2, 502);
    c.textAlign = 'left';
    return;
  }
  F(c, 44, 600);
  c.fillText(fit(c, name, 780), 50, 82);
  F(c, 44, 500);
  c.textAlign = 'right';
  c.fillText(clock(now), W - 50, 82);
  c.textAlign = 'left';
  icon(c, w.kind, 160, 236, 112, night);
  F(c, 168, 600);
  const temp = w.temp === null ? '–' : `${w.temp}°`;
  c.fillText(temp, 312, 294);
  const tx = 312 + c.measureText(temp).width + 44;
  F(c, 42, 600);
  c.fillText(WORD[w.kind] || '', tx, 206);
  F(c, 29, 500);
  c.fillStyle = 'rgba(255,255,255,.88)';
  const sun = window.noxdock?.sun(),
    lines = [w.wind !== null && w.wind !== undefined && `Wind ${w.wind} km/h`, sun?.rise && `Sun ${clock(sun.rise)} to ${clock(sun.set)}`].filter(Boolean);
  lines.forEach((l, i) => c.fillText(l, tx, 252 + i * 42));
  const hours = w.hours || [],
    next = hours.filter((h) => h[0] * 1000 > now).slice(0, 8);
  if (next.length) {
    c.fillStyle = 'rgba(10,20,32,.26)';
    c.beginPath();
    c.roundRect(36, 352, 716, 302, 26);
    c.roundRect(776, 352, 388, 302, 26);
    c.fill();
  }
  const cw = 692 / 8;
  next.forEach(([t, temp, kind], i) => {
    const x = 48 + cw * (i + 0.5);
    c.textAlign = 'center';
    F(c, 26, 500);
    c.fillStyle = 'rgba(255,255,255,.88)';
    c.fillText(clock(t * 1000).slice(0, 2), x, 408);
    icon(c, kind, x, 490, 33, dark(t * 1000));
    F(c, 33, 600);
    c.fillStyle = '#ffffff';
    c.fillText(`${temp}°`, x + 4, 598);
  });
  c.textAlign = 'left';
  days(hours, now).forEach((d, i) => {
    const y = 404 + i * 68;
    F(c, 29, 600);
    c.fillStyle = '#ffffff';
    c.fillText(d.d.toLocaleDateString('en-GB', { weekday: 'short' }), 806, y + 10);
    icon(c, d.kind, 926, y, 27, false);
    c.textAlign = 'right';
    c.fillText(`${d.hi}°`, 1136, y + 10);
    F(c, 29, 500);
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.fillText(`${d.lo}°`, 1052, y + 10);
    c.textAlign = 'left';
  });
}
/** What the card of the screen says. */
export function weatherLine() {
  const { name } = window.noxdock?.town() || {},
    w = window.noxdock?.weather();
  if (!name) return 'Choose where you work, and this screen shows the weather there.';
  return w ? `${name}: ${w.temp === null ? '' : `${w.temp}°, `}${(WORD[w.kind] || '').toLowerCase()}.` : `The weather in ${name} isn’t known right now.`;
}
