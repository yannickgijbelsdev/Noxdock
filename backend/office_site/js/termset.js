// Settings, Terminal: letters, colours, cursor and what is kept, with a sample. It's kept in this browser. What the file terminal.conf
// says counts first (server/termconf.mjs), and those rows are grey here.
import { SIZES, cleanLook, coloursOf } from './termlook.js';
const $ = (i) => document.getElementById(i),
  ROWS = { tsfont: 'font', ysize: 'size', tsline: 'line', tsspace: 'spacing', ytheme: 'theme', tscursor: 'cursor', tsblink: 'blink', tshist: 'history', tscopy: 'copy' },
  MAIN = { background: 'Background', foreground: 'Text', cursor: 'Cursor', selectionBackground: 'Marked text' },
  PALETTE = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];
const names = (l) => (l.length > 6 ? `${l.slice(0, 6).join(', ')} and ${l.length - 6} more` : l.join(', '));
/** What the browser makes of a font: '' when it's fine, otherwise what is wrong with it. */
export function fontNote(own) {
  if (!own.length) return '';
  const c = document.createElement('canvas').getContext('2d'),
    wide = (f, t) => ((c.font = `40px ${f}`), c.measureText(t).width),
    there = own.find((f) => ['monospace', 'serif'].some((x) => wide(`${f},${x}`, 'mmmiiiWQ@g') !== wide(x, 'mmmiiiWQ@g')));
  if (!there) return 'I can’t find this font on your computer, so the usual one shows.';
  return Math.abs(wide(there, 'iiiiiiii') - wide(there, 'WWWWWWWW')) > 1 ? 'The letters of this font have different widths, so columns won’t line up.' : '';
}
export class TermSettings {
  /** terminal: the one whose looks these are, see terminal.js */
  constructor(terminal) {
    this.t = terminal;
    $('termsetb').onclick = () => this.show();
    $('termsetx').onclick = () => $('termset').close();
    $('termset').addEventListener('close', () => clearInterval(this.timer));
    $('ysize').replaceChildren(...SIZES.map((n) => new Option(n === 13 ? '13, as usual' : n, n)));
    const value = (e) => (e.type === 'checkbox' ? e.checked : typeof cleanLook()[ROWS[e.id]] === 'number' ? Number(e.value) : e.value);
    for (const id of Object.keys(ROWS))
      $(id).onchange = (e) => {
        const k = ROWS[id],
          v = value(e.target);
        if (k === 'font' && v.trim() && !cleanLook({ font: v }).font) return ($('tsfontn').textContent = 'A font’s name has only letters, numbers, spaces and - . _ +');
        this.t.choose({ [k]: v });
      };
    const pick = (k, name) => {
      const l = document.createElement('label'),
        i = document.createElement('input');
      i.type = 'color';
      i.id = `tsc-${k}`;
      i.onchange = () => this.t.choose({ colours: { ...this.t.look_.colours, [k]: i.value } });
      l.append(i, name);
      return l;
    };
    $('tscol').replaceChildren(...Object.entries(MAIN).map(([k, n]) => pick(k, n)));
    $('tspal').replaceChildren(...PALETTE.flatMap((n) => [pick(n.toLowerCase(), n)]), ...PALETTE.map((n) => pick(`bright${n}`, `Bright ${n.toLowerCase()}`)));
    $('tsback').onclick = () => this.t.choose({ colours: {} });
    $('tsghost').onclick = async () => {
      const r = await this.t.ask('/ghostty', {});
      if (r.error) return this.said(r.error);
      this.t.choose({ ...r.look, colours: r.look.colours || {} });
      this.said(`Taken over from Ghostty.${r.left.length ? ` Left out: ${names(r.left)}.` : ''}`);
    };
    $('tsmake').onclick = async () => {
      const r = await this.t.ask('/settings', { look: this.t.look_ });
      if (r.error) return this.said(r.error);
      this.t.heard(r);
      this.said('Made. From now on the file decides.');
    };
    this.t.dressed = () => $('termset').open && this.draw();
  }
  said(t) {
    $('tssaid').textContent = t;
  }
  async show() {
    this.said('');
    this.draw();
    if (!$('termset').open) $('termset').showModal();
    await this.t.page.opening();
    const look = async () => {
      const r = this.t.page.key() ? await this.t.ask('/settings') : null;
      this.can = !!r && !r.error;
      if (this.can) this.t.heard(r);
      this.draw();
    };
    clearInterval(this.timer);
    this.timer = setInterval(() => ($('termset').open && !document.hidden ? look() : 0), 2000); // so that you see at once what you write in the file
    await look();
  }
  draw() {
    const l = this.t.looks(),
      c = this.t.conf,
      set = c?.look || {},
      { colours } = coloursOf(l),
      v = $('tsview');
    for (const [id, k] of Object.entries(ROWS)) {
      const e = $(id);
      if (e === document.activeElement && e.type === 'text') continue; // you're writing in it
      if (e.tagName === 'SELECT' && ![...e.options].some((o) => o.value === String(l[k]))) e.add(new Option(k === 'line' ? `${l[k]} times` : k === 'history' ? `${l[k].toLocaleString('en')} lines` : l[k], l[k]));
      e.type === 'checkbox' ? (e.checked = l[k]) : (e.value = l[k]);
      e.disabled = k in set || (k === 'theme' && !!set.colours?.background && !!set.colours.black); // a theme of Ghostty brings all colours
    }
    $('tsfontn').textContent = fontNote(this.t.letters(l).own);
    for (const i of document.querySelectorAll('#termset input[type=color]')) {
      const k = i.id.slice(4);
      if (i !== document.activeElement) i.value = colours[k].slice(0, 7);
      i.disabled = !!set.colours?.[k];
    }
    $('tsback').hidden = !Object.keys(this.t.look_.colours).length;
    const n = !c?.look ? '' : `${c.path} decides what is grey here. Change it there, or delete the file to choose here again.${c.left.length ? ` I can’t use these lines: ${names(c.left)}.` : ''}`;
    $('tsfile').textContent = c?.bad ? `${c.path} can’t be read, so what you chose here counts.` : n;
    $('tsfile').hidden = !$('tsfile').textContent;
    $('tsown').hidden = !this.can || !!c?.look || !!c?.bad;
    $('tsghost').hidden = !c?.ghostty;
    $('tspath').textContent = c?.path || '';
    // the sample
    const f = this.t.letters(l);
    Object.assign(v.style, { background: colours.background, color: colours.foreground, fontFamily: f.family, fontWeight: f.weight, fontSize: `${l.size}px`, lineHeight: 1.2 * l.line, letterSpacing: `${l.spacing}px` });
    v.replaceChildren(
      ...[['green', '~/shop-api'], ['blue', ' main'], ['', ' $ npm test\n'], ['green', '✓'], ['', ' cart  '], ['yellow', '! '], ['', 'one is slow  '], ['red', '✗'], ['', ' login\n'], ['magenta', 'const'], ['', ' name = '], ['cyan', '"Ada"'], ['brightBlack', ' // 0O 1lI\n'], ['mark', 'marked text'], ['', ' $ '], ['cursor', ' ']].map(([k, t]) => {
        const s = document.createElement('span');
        s.textContent = t;
        if (k === 'mark') s.style.cssText = `background:${colours.selectionBackground};color:${colours.selectionForeground || 'inherit'}`;
        else if (k === 'cursor') s.style.cssText = { bar: `box-shadow:inset 2px 0 ${colours.cursor}`, block: `background:${colours.cursor}`, underline: `box-shadow:inset 0 -2px ${colours.cursor}` }[l.cursor];
        else if (k) s.style.color = colours[k];
        return s;
      }),
    );
  }
}
