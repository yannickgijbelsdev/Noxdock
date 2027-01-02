// Noxdock: the big screen next to the robots also shows the station that plays, with the song of now (noxdock.js gets it from Noxdock).
import { station } from './mark.js';
const F = (c, s, w = 500) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
const TURN = 12; // seconds for the weather, then as long for the station
/** Is it the turn of the station? Only while music plays. */
export const onAir = (t) => !!window.noxdock?.radio() && t % (TURN * 2) >= TURN;
/** In at most n lines that fit; the last one is cut when it has to be. */
const lines = (c, s, w, n) => {
  const L = [''];
  for (const x of s.split(' ')) {
    const was = L[L.length - 1],
      now = was ? `${was} ${x}` : x;
    if (c.measureText(now).width <= w || !was) L[L.length - 1] = now;
    else if (L.length < n) L.push(x);
    else {
      L[L.length - 1] = `${was} …`;
      break;
    }
  }
  return L.map((l) => {
    while (c.measureText(l).width > w && l.length > 2) l = `${l.slice(0, -2)}…`;
    return l;
  });
};
let src = '',
  art = null;
const cover = (s) => {
  if (s !== src) {
    src = s;
    art = null;
    if (/^data:image\/(jpeg|png|webp);base64,/.test(s)) {
      const im = new Image();
      im.onload = () => s === src && (art = im);
      im.src = s;
    }
  }
  return art;
};
/** Draws the screen. size: 1200 by 690. */
export function drawStation(c) {
  const W = 1200,
    H = 690,
    { id, song } = window.noxdock.station(),
    name = window.noxdock.radio(),
    im = station(id),
    pic = cover(song?.cover || '') || im,
    tile = (i, x, y, s, r) => {
      c.save();
      c.beginPath();
      c.roundRect(x, y, s, s, r);
      c.fillStyle = '#fff';
      c.fill();
      c.clip();
      if (i) c.drawImage(i, x, y, s, s);
      c.restore();
    };
  c.fillStyle = '#14171c';
  c.fillRect(0, 0, W, H);
  if (pic && pic !== im) {
    // the colours of the cover, far out of focus
    c.save();
    c.globalAlpha = 0.5;
    c.filter = 'blur(60px)';
    c.drawImage(pic, -120, -400, W + 240, W + 240);
    c.restore();
    c.fillStyle = 'rgba(12,14,18,.5)';
    c.fillRect(0, 0, W, H);
  }
  tile(pic, 60, 105, 480, 30);
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const x = 596,
    w = W - x - 50;
  if (pic !== im) tile(im, x, 105, 104, 22);
  c.fillStyle = '#fff';
  F(c, 42, 600);
  const nx = pic === im ? x : x + 130;
  c.fillText(lines(c, name, W - nx - 50, 1)[0], nx, pic === im ? 150 : 172);
  if (!song) {
    c.fillStyle = 'rgba(255,255,255,.8)';
    F(c, 36, 500);
    c.fillText('Is playing now', x, 206);
    return;
  }
  F(c, 62, 600);
  const L = lines(c, song.title, w, 3);
  L.forEach((l, i) => c.fillText(l, x, 330 + i * 70));
  c.fillStyle = 'rgba(255,255,255,.82)';
  F(c, 40, 500);
  lines(c, song.artist, w, 2).forEach((l, i) => c.fillText(l, x, 330 + L.length * 70 + i * 48));
}
