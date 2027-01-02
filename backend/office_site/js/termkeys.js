// The keys of the terminal: what goes to the program in it, and what is a shortcut of the office, as in Ghostty.
/**
 * The keyboard protocol that programs such as Claude Code ask for (sw.kovidgoyal.net/kitty/keyboard-protocol). Only its first step: keys that
 * look alike otherwise, such as Enter and Shift+Enter, become different. A program that asks for more is told that it gets this.
 */
export class Keys {
  constructor() {
    this.reset();
  }
  reset() {
    this.on = { normal: [0], alternate: [0] }; // a full screen program has its own
  }
  now(screen) {
    return this.on[screen].at(-1);
  }
  push(screen, n) {
    const l = this.on[screen];
    l.push(n & 1);
    if (l.length > 32) l.splice(1, 1);
  }
  pop(screen, n) {
    const l = this.on[screen];
    l.splice(Math.max(1, l.length - Math.max(1, n)));
    if (l.length === 1) l[0] = 0;
  }
  set(screen, n, how) {
    const l = this.on[screen],
      was = l.at(-1);
    l[l.length - 1] = how === 2 ? was | (n & 1) : how === 3 ? was & ~n : n & 1;
  }
}
const PLAIN = { Escape: 27, Enter: 13, Tab: 9, Backspace: 127 },
  SIGNS = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/', Space: ' ' };
/** What a key sends under that protocol, or '' when it sends the same as always. */
export function coded(e) {
  if (e.isComposing || e.keyCode === 229 || e.metaKey || e.getModifierState?.('AltGraph')) return '';
  const mods = 1 + (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0) + (e.ctrlKey ? 4 : 0),
    own = PLAIN[e.key];
  if (own) return mods > 1 ? `\x1b[${own};${mods}u` : own === 27 ? '\x1b[27u' : '';
  if (!e.ctrlKey && !e.altKey) return '';
  // the key without Shift. The letter as your keyboard has it, a sign as it's on most of them
  const c = /^\p{L}$/u.test(e.key) && !(e.altKey && /[^a-z]/i.test(e.key)) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : /^Digit\d$/.test(e.code) ? e.code[5] : SIGNS[e.code] || ([...e.key].length === 1 ? e.key : '');
  return c ? `\x1b[${c.codePointAt(0)};${mods}u` : '';
}
/** The office's own shortcut for a key: [what, which], or null. tabs: how many there are. two: whether two show. marked: whether something is marked. */
export function shortcut(e, { tabs = 1, two = false, marked = false } = {}) {
  const k = e.key.toLowerCase(),
    m = `${e.ctrlKey ? 'c' : ''}${e.altKey ? 'a' : ''}${e.shiftKey ? 's' : ''}${e.metaKey ? 'm' : ''}`,
    side = { arrowleft: -1, arrowright: 1, arrowup: -1, arrowdown: 1, pageup: -1, pagedown: 1 }[k];
  if (m === 'cs')
    return { t: ['new'], w: ['end'], a: ['all'], o: ['split'], e: ['split'], enter: ['large'] }[k] || (k === 'tab' ? ['tab', -1] : k === 'arrowleft' || k === 'arrowright' ? ['tab', side] : null);
  if (m === 'c') return k === 'tab' ? ['tab', 1] : k === 'pageup' || k === 'pagedown' ? ['tab', side] : k === 'insert' ? ['copy'] : null;
  if (m === 'as' && (k === 'arrowleft' || k === 'arrowright')) return ['tab', side];
  if (m === 'ca' && two && k.startsWith('arrow')) return ['half', side];
  if (m === 's') return k === 'home' ? ['top'] : k === 'end' ? ['bottom'] : marked && k.startsWith('arrow') ? ['mark', k.slice(5)] : null;
  if (m === 'a' && tabs > 1 && /^[1-9]$/.test(k)) return Number(k) <= tabs || k === '9' ? ['go', k === '9' ? tabs : Number(k)] : null;
  return null;
}
/** The words of a line that could be a file, with where they begin: { at, text }. */
export const maybeFiles = (line) =>
  [...line.matchAll(/[^\s'"`()<>[\]{},;|│:*?=]+/gu)]
    .map((m) => ({ at: m.index, text: m[0].replace(/[.…]+$/, '') }))
    .filter(({ text }) => text.length > 2 && text.length < 500 && /[/.]/.test(text) && /[\p{L}\p{N}]/u.test(text) && !text.startsWith('//') && !/^[\d.]+$/.test(text))
    .slice(0, 12);
