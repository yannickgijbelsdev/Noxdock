// How the terminal looks: colours, size of the letters, height. Kept in this browser.
const KEY = 'agent-office.term';
const theme = (background, foreground, cursor, selection, colours, light) => {
  const n = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'],
    l = colours.split(' '),
    c = Object.fromEntries(l.map((x, i) => [i < 8 ? n[i] : `bright${n[i - 8][0].toUpperCase()}${n[i - 8].slice(1)}`, `#${x}`])),
    slide = light ? '#0000002e' : '#ffffff2e';
  return { light: !!light, colours: { background, foreground, cursor, cursorAccent: background, selectionBackground: selection, scrollbarSliderBackground: slide, scrollbarSliderHoverBackground: `${slide.slice(0, 7)}50`, scrollbarSliderActiveBackground: `${slide.slice(0, 7)}66`, ...c } };
};
export const THEMES = {
  office: theme('#15191b', '#e4e9ea', '#ffb050', '#3b5561', '2b3235 f2777a 8fd18a f0c674 7fb4e6 c9a0e0 74cbc4 cfd6d8 6f7c81 ff9a9c aee5a8 ffdc94 a5cdf5 dfbdf0 9be4dd ffffff'),
  midnight: theme('#0f1424', '#dbe2f5', '#8ab4ff', '#2c3c68', '232b45 ff7b8f 7fdca4 ffd080 82aaff c8a1ff 7bd9f0 c8d1ea 6b779c ffa0af a5edc0 ffe0a8 aac5ff dcc2ff a8e9f8 ffffff'),
  forest: theme('#161d18', '#dfe8dc', '#b8dc8c', '#3a5240', '2a352d e88074 9ccf7f e0c46c 86b8c9 c7a3cf 80c9aa cbd6c9 74857a f5a397 bfe6a5 f2dc93 abd3e0 dfc3e5 a8e2c8 ffffff'),
  paper: theme('#fbfaf6', '#23292c', '#a84d00', '#cfe0ea', '23292c b3261e 2f6f2c 805600 1d5fa6 82399e 0b6b6b 5b666b 5f6b70 c9352b 387d34 916200 2a6dbb 9646b3 137878 3a4448', true),
};
export const SIZES = [11, 12, 13, 14, 15, 16, 18, 20];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].flatMap((x, i, l) => [[i, x], [i + l.length, `bright${x[0].toUpperCase()}${x.slice(1)}`]]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
/** Colours by the names that xterm.js has for them, and the names in a settings file. The 16 of the palette have a number there. */
const NAMED = { background: 'background', foreground: 'foreground', cursor: 'cursor-color', cursorAccent: 'cursor-text', selectionBackground: 'selection-background', selectionForeground: 'selection-foreground' };
export const COLOURS = [...Object.keys(NAMED), ...ANSI];
const hex = (x) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typeof x === 'string' ? x.trim() : '')?.[1].toLowerCase();
  return m && `#${m.length === 3 ? [...m].map((c) => c + c).join('') : m}`;
};
const between = (x, a, b, step = 1) => (Number.isFinite(x) && x >= a && x <= b ? Math.round(x / step) * step : undefined),
  yes = (x) => (typeof x === 'boolean' ? x : undefined);
/** What there is to choose: as usual, and what is allowed. Only looks. Nothing here can start a program or type a text, because agents can write files. */
const KNOWN = {
  theme: ['office', (x) => (Object.hasOwn(THEMES, String(x)) ? x : undefined)],
  size: [13, (x) => between(x, 8, 32)],
  font: ['', (x) => (typeof x === 'string' && /^[\p{L}\p{N} ._+-]{0,80}$/u.test(x.trim()) ? x.trim() : undefined)], // '': the one that comes along
  line: [1, (x) => { const n = between(x, 1, 2, 0.05); return n && Number(n.toFixed(2)); }],
  spacing: [0, (x) => between(x, 0, 10, 0.5)],
  cursor: ['bar', (x) => (['bar', 'block', 'underline'].includes(x) ? x : undefined)],
  blink: [true, yes],
  history: [5000, (x) => between(x, 0, 50000)],
  copy: [false, yes],
  colours: [{}, (x) => (x && typeof x === 'object' ? Object.fromEntries(COLOURS.flatMap((k) => (Object.hasOwn(x, k) && hex(x[k]) ? [[k, hex(x[k])]] : []))) : undefined)], // your own, over those of the theme
  saver: [true, yes], // whether the room stops while a large terminal covers it. Only on the page, not in the file
  height: [0, (x) => (Number.isFinite(x) ? Math.min(3000, Math.max(180, Math.round(x))) : undefined)], // 0: as usual
};
/** Only what the terminal knows. */
export function cleanLook(x) {
  const j = x && typeof x === 'object' ? x : {};
  return Object.fromEntries(Object.entries(KNOWN).map(([k, [usual, ok]]) => [k, j[k] === 0 && k === 'height' ? 0 : (ok(j[k]) ?? usual)]));
}
const quote = (v) => v.replace(/^"(.*)"$/, '$1'),
  bool = (v) => ({ true: true, false: false })[v];
/** The lines of a settings file: Ghostty's names where they fit. Each gives the part of a look, or undefined when the value isn't one we can use. */
const LINES = {
  theme: (v) => ({ theme: v }),
  'font-family': (v) => ({ font: v }),
  'font-size': (v) => ({ size: v ? Number(v) : NaN }),
  'adjust-cell-height': (v) => ({ line: /^\d+(\.\d+)?%$/.test(v) ? 1 + parseFloat(v) / 100 : NaN }),
  'adjust-cell-width': (v) => ({ spacing: /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN }),
  'cursor-style': (v) => ({ cursor: v }),
  'cursor-style-blink': (v) => ({ blink: bool(v) }),
  'copy-on-select': (v) => ({ copy: { none: false, primary: true, clipboard: true, both: true }[v] ?? bool(v) }),
  'scrollback-limit-lines': (v) => ({ history: /^\d+$/.test(v) ? Math.min(50000, Number(v)) : NaN }),
};
/**
 * Reads the text of a settings file. Returns { look: only what it says, left: the names of the lines it can't use, theme: a name we don't have }.
 * points: how many of our pixels its sizes stand for.
 */
export function parseLook(text, { points = 1 } = {}) {
  const look = {},
    colours = {},
    left = new Set();
  let theme = '';
  for (const l of String(text).replace(/^\ufeff/, '').split(/\r?\n/)) {
    if (!l.trim() || l.trim().startsWith('#')) continue;
    const at = l.indexOf('='),
      k = (at < 0 ? l : l.slice(0, at)).trim(),
      v = at < 0 ? '' : quote(l.slice(at + 1).trim()),
      no = () => left.add(/^[a-z][a-z0-9-]{0,40}$/.test(k) ? k : 'a line that isn’t a setting');
    if (k === 'palette') {
      const m = /^(\d{1,3})\s*=\s*(.+)$/.exec(v),
        c = m && Number(m[1]) < 16 && hex(m[2]);
      c ? (colours[ANSI[Number(m[1])]] = c) : no();
      continue;
    }
    const named = Object.keys(NAMED).find((x) => NAMED[x] === k);
    if (named) {
      if (!v) delete colours[named];
      else hex(v) ? (colours[named] = hex(v)) : no();
      continue;
    }
    if (!Object.hasOwn(LINES, k)) {
      no();
      continue;
    }
    const [[to, raw]] = Object.entries(LINES[k](v));
    if (!v) {
      delete look[to]; // an empty value: as usual
      if (to === 'theme') theme = '';
      continue;
    }
    if (to === 'theme' && !Object.hasOwn(THEMES, v)) {
      delete look.theme;
      theme = v;
      continue;
    }
    if (to === 'font' && look.font) continue; // the first counts, the others are for signs it doesn't have
    const x = KNOWN[to][1](to === 'size' ? raw * points : raw);
    if (x === undefined) no();
    else look[to] = x;
    if (to === 'theme') theme = '';
  }
  if (Object.keys(colours).length) look.colours = colours;
  return { look, left: [...left].slice(0, 60), theme };
}
/** The same look as a settings file. */
export function writeLook(x) {
  const l = cleanLook(x),
    named = Object.entries(NAMED).filter(([k]) => l.colours[k]).map(([k, n]) => `${n} = ${l.colours[k]}`),
    palette = ANSI.flatMap((k, i) => (l.colours[k] ? [`palette = ${i}=${l.colours[k]}`] : []));
  return [
    '# How the terminals in the Agent office look. What is in here counts before Settings, Terminal, and shows within a few seconds.',
    '# Take out a line, or the whole file, to choose it in Settings again. The names are those of Ghostty. Sizes are in pixels.',
    '',
    `theme = ${l.theme}`,
    l.font ? `font-family = "${l.font}"` : '# font-family = "JetBrains Mono"',
    `font-size = ${l.size}`,
    `adjust-cell-height = ${Math.round((l.line - 1) * 100)}%`,
    `adjust-cell-width = ${l.spacing}`,
    `cursor-style = ${l.cursor}`,
    `cursor-style-blink = ${l.blink}`,
    `copy-on-select = ${l.copy}`,
    `scrollback-limit-lines = ${l.history}`,
    ...named,
    ...palette,
    '',
  ].join('\n');
}
/** The colours that show, with your own over those of the theme, and whether the background is light. */
export function coloursOf(l) {
  const own = l.colours,
    all = { ...THEMES[l.theme].colours, ...own };
  if (own.background && !own.cursorAccent) all.cursorAccent = own.background;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(all.background.slice(i, i + 2), 16)),
    light = 0.299 * r + 0.587 * g + 0.114 * b > 140;
  if (own.background) for (const k of ['scrollbarSliderBackground', 'scrollbarSliderHoverBackground', 'scrollbarSliderActiveBackground']) all[k] = THEMES[light ? 'paper' : 'office'].colours[k];
  return { colours: all, light };
}
export function readLook() {
  try {
    return cleanLook(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return cleanLook();
  }
}
export function keepLook(l) {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // it lasts until the page closes
  }
}
