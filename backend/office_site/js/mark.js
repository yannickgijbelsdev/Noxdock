// Noxdock: the real logo (brand/, the same files as in Noxdock itself), for the walls, the screens and the entrance.
const load = (f) =>
    new Promise((ok) => {
      const im = new Image();
      im.crossOrigin = 'anonymous'; // this page has no origin of its own; a canvas with such a picture can only go to the graphics card this way
      im.onload = () => ok(im);
      im.onerror = () => ok(null);
      im.src = `brand/${f}.png`;
    }),
  [n, black, white] = await Promise.all(['noxdock-mark', 'noxdock', 'noxdock-white'].map(load));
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
/** Draws it as high as h, from its top left, or around x with mid. Returns how wide it is. */
export function logo(c, which, x, y, h, mid = false) {
  const im = LOGO[which];
  if (!im) return 0;
  const w = (im.width / im.height) * h;
  c.drawImage(im, mid ? x - w / 2 : x, y, w, h);
  return w;
}
