// Noxdock: the real logo (brand/, the same files as in Noxdock itself), for the walls, the screens and the entrance.
const load = (f, type = 'png') =>
    new Promise((ok) => {
      const im = new Image();
      im.crossOrigin = 'anonymous'; // this page has no origin of its own; a canvas with such a picture can only go to the graphics card this way
      im.onload = () => ok(im);
      im.onerror = () => ok(null);
      im.src = `brand/${f}.${type}`;
    }),
  [n, black, white, site] = await Promise.all([load('noxdock-mark'), load('noxdock'), load('noxdock-white'), load('koodh-site', 'jpg')]);
const tinted = (im, color) => {
  if (!im) return null;
  const c = document.createElement('canvas');
  c.width = im.width;
  c.height = im.height;
  const x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
};
const LOGO = { n, black, white, nwhite: tinted(n, '#fff') };
/** The logo of a radio station, fetched when it is needed. Gives null until it's there. */
const radio = {};
export function station(id) {
  const f = { topradio: 'radio-topradio', grk: 'radio-grk', 538: 'radio-538', 'qmusic-be': 'radio-qmusic', 'qmusic-nl': 'radio-qmusic' }[id];
  if (!f) return null;
  if (!(f in radio)) {
    radio[f] = null;
    load(f).then((im) => (radio[f] = im));
  }
  return radio[f];
}
/** Draws it as high as h, from its top left, or around x with mid. Returns how wide it is. */
export function logo(c, which, x, y, h, mid = false) {
  const im = LOGO[which];
  if (!im) return 0;
  const w = (im.width / im.height) * h;
  c.drawImage(im, mid ? x - w / 2 : x, y, w, h);
  return w;
}
/** koodh.com in a browser, w wide and h high. A picture of the site: this page can't open another one. Every 11 seconds somebody scrolls on. */
export function koodh(c, t, w, h) {
  if (!site) return false;
  const bar = 26,
    see = h - bar,
    far = Math.max(0, site.height * (w / site.width) - see),
    steps = Math.ceil(far / (see * 0.8)) + 1,
    y = Math.min(far, (Math.floor(Math.max(0, t) / 11) % steps) * see * 0.8),
    k = site.width / w;
  c.drawImage(site, 0, y * k, site.width, see * k, 0, bar, w, see);
  c.fillStyle = '#e7e9ee';
  c.fillRect(0, 0, w, bar);
  ['#ec6a5e', '#f4bf4f', '#61c554'].forEach((v, i) => {
    c.fillStyle = v;
    c.beginPath();
    c.arc(15 + i * 15, bar / 2, 4.5, 0, 7);
    c.fill();
  });
  c.fillStyle = '#fff';
  c.beginPath();
  c.roundRect(w * 0.25, 5, w * 0.5, bar - 10, 8);
  c.fill();
  c.fillStyle = '#3f4552';
  c.font = '500 12px system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText('koodh.com', w / 2, 17.5);
  c.textAlign = 'left';
  return true;
}
